//! Installing and uninstalling, on a thread of their own while the window
//! shows how it's going. Both run Tauri's own NSIS installer or uninstaller
//! silently, so everything Rig's installer does (its hooks, the registry,
//! shortcuts) stays exactly as it is.
//!
//! Every wait here ends: when the work does, when the person closes the
//! window, or when it has gone on for longer than it ever should.

use std::ffi::OsString;
use std::os::windows::process::CommandExt;
use std::path::{Path, PathBuf};
use std::process::{Child, Command};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc;
use std::time::{Duration, Instant};

use crate::log::Log;
use crate::payload::{self, Payload};
use crate::progress::{Look, Step, Tracker};
use crate::sys::{self, Installed};

/// How long the installer may take to close the Rig that's open and copy the new one. Windows alone may give an app that
/// doesn't answer 40 seconds.
const COPY: u64 = 150;
/// How long the part with admin rights may take, not counting the time Windows' prompt is up. The helper gives up by itself
/// sooner (helper/RigHelper/SetupLimit.cs), and says in its log what it was doing.
const RIGHTS: u64 = 210;
/// The uninstaller does both, one after the other.
const REMOVE: u64 = 240;
/// A step that has gone on this long says so.
const SLOW: f64 = 30.0;
const EVERY: Duration = Duration::from_millis(200);

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Recorder {
    On,
    /// The person said No to Windows' prompt.
    Off,
    /// Its setup didn't finish.
    Unfinished,
}

pub enum Failed {
    /// The person closed the window.
    Stopped,
    Why(String),
}

impl From<String> for Failed {
    fn from(why: String) -> Self { Failed::Why(why) }
}

/// What the window gives the work: where to say how it's going, whether to stop, and the log.
pub struct Talk<'a> {
    /// The step, where the bar is, and whether the step is slow.
    pub say: &'a dyn Fn(Step, f64, bool),
    pub stop: &'a AtomicBool,
    pub log: &'a Log,
}

enum End {
    Code(i32),
    Stopped,
    TooLong,
}

/// CI shortens the waits, to see them end.
fn limit(seconds: u64) -> f64 {
    let short = std::env::var_os("RIG_SETUP_AUTO").and(std::env::var("RIG_SETUP_LIMIT").ok()).and_then(|s| s.parse().ok());
    short.unwrap_or(seconds) as f64
}

/// The programs of Rig's setup that are running, for the log.
fn whats_running() -> String {
    let ours = |n: &String| n.starts_with("rig") || n.starts_with("pawnio") || n == "consent.exe";
    let names: Vec<String> = sys::running().into_iter().filter(ours).collect();
    if names.is_empty() { "nothing of Rig's".into() } else { names.join(", ") }
}

/// Follows a piece of work until `ended` says how it went, telling the window where the bar is.
fn follow(tracker: &mut Tracker, most: u64, talk: &Talk, open: bool, files: impl Fn(f64) -> f64, mut ended: impl FnMut() -> Option<i32>) -> End {
    let start = Instant::now();
    let (mut changed, mut worked, mut last) = (start, 0.0, None);
    loop {
        if let Some(code) = ended() {
            return End::Code(code);
        }
        if talk.stop.load(Ordering::SeqCst) {
            talk.log.line("closed by the person");
            return End::Stopped;
        }
        let running = sys::running();
        let is = |name: &str| running.iter().any(|n| n == name);
        let prompt = is("consent.exe");
        let since = changed.elapsed().as_secs_f64();
        let (step, p) = tracker.look(Look { files: files(start.elapsed().as_secs_f64()), prompt, open: open && is("rig.exe"), since });
        if last != Some(step) {
            talk.log.line(&format!("{step:?}"));
            changed = Instant::now();
            last = Some(step);
        }
        (talk.say)(step, p, since > SLOW && step != Step::Permission);
        // The person may take as long as they like over Windows' question.
        if !prompt {
            worked += EVERY.as_secs_f64();
        }
        if worked > limit(most) {
            talk.log.line(&format!("gave up after {:.0} s at {step:?}; running: {}", start.elapsed().as_secs_f64(), whats_running()));
            return End::TooLong;
        }
        std::thread::sleep(EVERY);
    }
}

/// Follows an installer or uninstaller of ours, and ends it if it doesn't end by itself.
fn follow_child(mut child: Child, tracker: &mut Tracker, most: u64, talk: &Talk, open: bool, files: impl Fn(f64) -> f64) -> End {
    let end = follow(tracker, most, talk, open, files, || match child.try_wait() {
        Ok(status) => status.map(|s| s.code().unwrap_or(-1)),
        Err(_) => Some(-1),
    });
    if !matches!(end, End::Code(_)) {
        let _ = child.kill();
        let _ = child.wait();
    }
    end
}

fn failed(code: i32, installing: bool) -> String {
    if installing {
        format!("Setup stopped before Rig finished installing (code {code}). Quit Rig if it's open or by the clock, and try again. If it happens again, restart the PC, then try once more.")
    } else {
        format!("Setup stopped before Rig was removed (code {code}). Quit Rig if it's open or by the clock, and try again. If it happens again, restart the PC, then try once more.")
    }
}

/// Installs or updates Rig from the installer inside `exe`. `window` is setup's own, for Windows' prompt to come up over.
/// `placed` is called once Rig itself is in place, when closing the window no longer leaves it half installed.
pub fn install(exe: &Path, p: &Payload, tmp: &Path, before: Option<&Installed>, desktop: bool, window: isize, placed: impl Fn(), talk: &Talk) -> Result<Recorder, Failed> {
    talk.log.line(&format!("installing {} over {}", p.meta.version, before.map_or("nothing", |b| &b.version)));
    let installer = tmp.join(format!("Rig_{}_x64-setup.exe", p.meta.version));
    payload::extract(exe, p, &installer).map_err(|e| format!("Setup couldn't unpack Rig: {e}"))?;
    let dir = before.map_or_else(sys::default_dir, |b| b.dir.clone());
    let shortcut = sys::desktop().map(|d| d.join("Rig.lnk"));
    let had_shortcut = shortcut.as_ref().is_some_and(|s| s.exists());

    // A first install fills an empty folder, so its size says how far along it is.
    // An update rewrites files that are already there, so it goes by time instead.
    let fresh = before.is_none() && sys::folder_size(&dir) == 0;

    let mut cmd = Command::new(&installer);
    // The hook leaves the part with admin rights to this window (windows/hooks.nsh). NSIS reads any flag that starts with
    // one of its own as that one: a /R... opens Rig as the installer ends.
    cmd.args(["/S", "/HELPERLATER"]);
    // An update keeps the person's shortcuts as they left them.
    if before.is_some() {
        cmd.arg("/UPDATE");
    }
    let child = cmd.spawn().map_err(|e| format!("Setup couldn't start Rig's installer: {e}"))?;

    let size = p.meta.size.max(1) as f64;
    let expected = (p.len as f64 / 25e6).max(3.0);
    let files = |secs: f64| if fresh { sys::folder_size(&dir) as f64 / size } else { secs / expected };
    let mut tracker = Tracker::install();
    let end = follow_child(child, &mut tracker, COPY, talk, before.is_some(), files);
    let _ = std::fs::remove_file(&installer);
    match end {
        End::Code(0) => {}
        End::Code(code) => {
            talk.log.line(&format!("the installer ended with {code}"));
            return Err(failed(code, true).into());
        }
        End::Stopped => return Err(Failed::Stopped),
        End::TooLong => return Err(Failed::Why("Setup couldn't replace the Rig that's on this PC, so it stopped. Restart the PC, then run this setup again. Your readings and settings are safe.".into())),
    }
    if before.is_none() && !desktop && !had_shortcut {
        if let Some(s) = shortcut {
            let _ = std::fs::remove_file(s);
        }
    }
    talk.log.line("Rig is in place");
    placed();
    let recorder = rights(&dir, tracker.rights(), window, talk);
    talk.log.line(&format!("the recorder: {recorder:?}"));
    Ok(recorder)
}

/// The part that needs admin rights: the recorder, PawnIO and the helper's task, as the plain installer's hook sets them up.
fn rights(dir: &Path, mut tracker: Tracker, window: isize, talk: &Talk) -> Recorder {
    let helper = dir.join("RigHelper.exe");
    let at = dir.display();
    let args = format!("--install-recorder --helper-task --app-dir \"{at}\" --pawnio \"{at}\\pawnio\\PawnIO_setup.exe\"");
    // Windows answers only once the person has, so it's asked from another thread, which is left behind if it never does.
    let (tell, told) = mpsc::channel();
    std::thread::spawn(move || {
        let _ = tell.send(sys::run_as_admin(&helper, &args, window));
    });
    let mut running: Option<sys::Elevated> = None;
    const REFUSED: i32 = 1223;
    const NOT_STARTED: i32 = -2;
    let end = follow(&mut tracker, RIGHTS, talk, false, |_| 1.0, || {
        if let Some(r) = &running {
            return r.ended();
        }
        match told.try_recv() {
            Ok(Ok(r)) => {
                talk.log.line("the helper started");
                running = Some(r);
                None
            }
            Ok(Err(code)) => {
                talk.log.line(&format!("the helper didn't start: Windows answered {code}"));
                Some(if code == REFUSED as u32 { REFUSED } else { NOT_STARTED })
            }
            Err(_) => None,
        }
    });
    match end {
        End::Code(0) => Recorder::On,
        End::Code(REFUSED) => if sys::recorder_installed() { Recorder::Unfinished } else { Recorder::Off },
        End::Code(code) => {
            talk.log.line(&format!("the helper ended with {code}"));
            Recorder::Unfinished
        }
        End::Stopped | End::TooLong => Recorder::Unfinished,
    }
}

/// Uninstalls the Rig in `dir`, and this PC's readings and settings too when `wipe`.
pub fn uninstall(dir: &Path, wipe: bool, talk: &Talk) -> Result<(), Failed> {
    talk.log.line("uninstalling");
    let un = dir.join("uninstall.exe");
    if !un.exists() {
        return Err(format!("Rig's uninstaller isn't in {}, so Rig may already be gone. If it's still in Installed apps, install Rig again from rigpc.app, then uninstall it.", dir.display()).into());
    }
    // `_?=` keeps NSIS from copying itself elsewhere first, so setup can wait for it. It must come last, unquoted.
    let mut at = OsString::from("_?=");
    at.push(dir.as_os_str());
    let child = Command::new(&un).arg("/S").raw_arg(&at).spawn().map_err(|e| format!("Setup couldn't start Rig's uninstaller: {e}"))?;
    match follow_child(child, &mut Tracker::uninstall(), REMOVE, talk, false, |secs| secs / 4.0) {
        End::Code(0) => {}
        End::Code(code) => {
            talk.log.line(&format!("the uninstaller ended with {code}"));
            return Err(failed(code, false).into());
        }
        End::Stopped => return Err(Failed::Stopped),
        End::TooLong => return Err(Failed::Why("Removing Rig took too long, so setup stopped. Restart the PC, then uninstall Rig again.".into())),
    }
    // Run in place, the uninstaller can't delete itself. The hook deletes
    // rig-setup.exe, unless the copy Windows started hadn't quite exited yet.
    let _ = std::fs::remove_file(&un);
    let setup = dir.join("rig-setup.exe");
    for _ in 0..20 {
        if !setup.exists() || std::fs::remove_file(&setup).is_ok() {
            break;
        }
        std::thread::sleep(Duration::from_millis(250));
    }
    let _ = std::fs::remove_dir(dir);
    talk.log.line("Rig is gone");
    if wipe {
        talk.log.stop();
        // What the stock uninstaller's "Delete the application data" box removes.
        for d in [sys::app_data(), sys::local_app_data()] {
            let _ = std::fs::remove_dir_all(d.join("app.rig.desktop"));
        }
    }
    Ok(())
}

/// Runs Tauri's installer with NSIS flags the caller gave (`/S`, `/P /UPDATE`, ...), with no window of setup's own.
pub fn quiet_install(exe: &Path, p: &Payload, tmp: &Path, flags: &str) -> i32 {
    let installer = tmp.join(format!("Rig_{}_x64-setup.exe", p.meta.version));
    if payload::extract(exe, p, &installer).is_err() {
        return 2;
    }
    let code = Command::new(&installer).raw_arg(flags).status().map_or(2, |s| s.code().unwrap_or(2));
    let _ = std::fs::remove_file(&installer);
    code
}

/// Runs uninstall.exe with NSIS flags, as Tauri's reinstall page does (`/P _?=<folder>`).
pub fn quiet_uninstall(here: &Path, flags: &str) -> i32 {
    let dir = flags
        .find("_?=")
        .map(|i| PathBuf::from(flags[i + 3..].trim()))
        .unwrap_or_else(|| here.to_path_buf());
    Command::new(dir.join("uninstall.exe")).raw_arg(flags).status().map_or(2, |s| s.code().unwrap_or(2))
}

/// Runs a program and waits, for when this PC can't show setup's window.
pub fn plain(program: &Path) -> i32 {
    Command::new(program).status().map_or(2, |s| s.code().unwrap_or(2))
}
