//! Runs the Claude Code the person installed and signed in to, for Rig's AI in its "claude-code" mode. Rig only starts
//! the `claude` program: Claude Code does its own sign-in, in a terminal Rig opens when asked, and Rig reads nothing from
//! it. Installing is Anthropic's own installer, run in a terminal the person sees, after they press Enter there. The page
//! asks for a run in a typed request and this side builds the command line, so the page can't pass flags.

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::HashMap;
use std::ffi::OsString;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};
use tokio::io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader};
use tokio::sync::oneshot;

/// `claude --version` and `claude auth status` answer at once; this covers a busy PC and a Node install's first start.
const INFO_TIMEOUT: Duration = Duration::from_secs(20);
/// How long a run may say nothing at all. Claude Code writes its first line before it asks Claude anything, once it has
/// started Rig's tools, so a longer silence is a start that hangs.
const QUIET_LIMIT: Duration = Duration::from_secs(90);
/// How much of a run's stderr comes back, from its end.
const STDERR_TAIL: usize = 4096;

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

/// What Claude Code says about itself (ClaudeCodeInfo in packages/core/src/ai.ts).
#[derive(Debug, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Info {
    pub installed: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub version: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub logged_in: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub auth_method: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub path: Option<String>,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub chosen: bool,
}

/// One headless run (ClaudeCodeRun in packages/core/src/ai.ts).
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RunRequest {
    pub prompt: String,
    pub system: String,
    pub built_in: Vec<String>,
    pub rig_tools: Option<RigTools>,
    pub schema: Option<Value>,
    #[serde(default)]
    pub images: Vec<Image>,
}

#[derive(Debug, Deserialize)]
pub struct RigTools {
    pub session: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Image {
    pub data: String,
    pub media_type: MediaType,
}

#[derive(Debug, Deserialize, Serialize)]
pub enum MediaType {
    #[serde(rename = "image/png")]
    Png,
    #[serde(rename = "image/jpeg")]
    Jpeg,
}

#[derive(Debug, Serialize)]
pub struct Done {
    pub code: i32,
    pub stderr: String,
    /// Lines sent to the page, so it can wait for any still on their way when the run's answer comes first.
    pub sent: u64,
}

impl RunRequest {
    /// Tool names and the session go on Claude Code's command line, so only plain names get there.
    fn check(&self) -> Result<(), String> {
        let plain = |s: &str| !s.is_empty() && s.len() <= 64 && s.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-') && !s.starts_with('-');
        if let Some(bad) = self.built_in.iter().find(|t| !plain(t)) {
            return Err(format!("\"{bad}\" isn't one of Claude Code's tools."));
        }
        if let Some(t) = &self.rig_tools {
            if !plain(&t.session) {
                return Err("That isn't a session Rig made.".into());
            }
        }
        Ok(())
    }
}

/// Claude Code's arguments for a run. The prompt goes in on stdin (`input_line`), the system prompt and Rig's MCP server
/// in files beside the run, so nothing the page wrote is parsed as a flag.
fn run_args(req: &RunRequest, system_file: &Path, mcp_file: Option<&Path>) -> Vec<String> {
    let mut args: Vec<String> = [
        "-p", "--verbose", "--output-format", "stream-json", "--include-partial-messages", "--input-format", "stream-json",
        "--no-session-persistence", "--permission-mode", "dontAsk", "--tools",
    ]
    .iter()
    .map(|s| s.to_string())
    .collect();
    args.push(req.built_in.join(","));
    args.push("--system-prompt-file".into());
    args.push(system_file.to_string_lossy().into());
    // None of the person's own MCP servers: Rig's, when asked for, is the only one.
    args.push("--strict-mcp-config".into());
    let mut allowed = req.built_in.clone();
    if let Some(mcp) = mcp_file {
        args.extend(["--mcp-config".into(), mcp.to_string_lossy().into()]);
        allowed.insert(0, "mcp__rig__*".into());
    }
    if !allowed.is_empty() {
        args.push("--allowedTools".into());
        args.push(allowed.join(","));
    }
    if let Some(schema) = &req.schema {
        args.push("--json-schema".into());
        args.push(schema.to_string());
    }
    args
}

/// Claude Code's MCP config for a run: Rig itself, as `Rig.exe --mcp --session <id>`.
fn mcp_config(exe: &Path, session: &str) -> Value {
    json!({ "mcpServers": { "rig": { "command": exe, "args": ["--mcp", "--session", session] } } })
}

/// The person's message as one stream-json line: the pictures, then the text.
fn input_line(req: &RunRequest) -> String {
    let mut content: Vec<Value> = req
        .images
        .iter()
        .map(|i| json!({ "type": "image", "source": { "type": "base64", "media_type": i.media_type, "data": i.data } }))
        .collect();
    content.push(json!({ "type": "text", "text": req.prompt }));
    let mut line = json!({ "type": "user", "message": { "role": "user", "content": content } }).to_string();
    line.push('\n');
    line
}

/// "2.1.334 (Claude Code)" → "2.1.334".
fn parse_version(out: &str) -> Option<String> {
    out.split_whitespace().next().filter(|v| v.chars().next().is_some_and(|c| c.is_ascii_digit())).map(str::to_string)
}

/// `claude auth status --json`: {"loggedIn": true, "authMethod": "claude.ai", ...}.
fn parse_auth(out: &str) -> (Option<bool>, Option<String>) {
    let Ok(v) = serde_json::from_str::<Value>(out.trim()) else { return (None, None) };
    (v.get("loggedIn").and_then(Value::as_bool), v.get("authMethod").and_then(Value::as_str).map(str::to_string))
}

/// The first of `names` in a folder on one of `paths`, then the first of `extra` that exists.
fn search(paths: &[OsString], names: &[&str], extra: &[PathBuf], exists: impl Fn(&Path) -> bool) -> Option<PathBuf> {
    let on_path = paths.iter().flat_map(std::env::split_paths).flat_map(|dir| names.iter().map(move |n| dir.join(n)));
    on_path.chain(extra.iter().cloned()).find(|p| exists(p))
}

/// Fills in each %NAME% that `lookup` knows, as Windows does for a PATH kept in the registry. Any other % stays.
fn expand(s: &str, lookup: impl Fn(&str) -> Option<String>) -> String {
    let mut out = String::new();
    let mut rest = s;
    while let Some(start) = rest.find('%') {
        out.push_str(&rest[..start]);
        let after = &rest[start + 1..];
        match after.find('%').map(|end| (end, lookup(&after[..end]))) {
            Some((end, Some(value))) if end > 0 => {
                out.push_str(&value);
                rest = &after[end + 1..];
            }
            _ => {
                out.push('%');
                rest = after;
            }
        }
    }
    out.push_str(rest);
    out
}

/// Claude Desktop from the Microsoft Store can leave a claude.exe among Windows' app aliases, which opens that app. Claude
/// Code is never installed there.
fn opens_claude_desktop(p: &Path) -> bool {
    p.to_string_lossy().replace('/', "\\").to_ascii_lowercase().contains(r"\microsoft\windowsapps\")
}

/// Where Claude Code's installers and the usual package managers put it.
fn install_places() -> Vec<PathBuf> {
    let env = |k: &str| std::env::var_os(k).map(PathBuf::from);
    if cfg!(windows) {
        let home = env("USERPROFILE");
        let local = env("LOCALAPPDATA");
        [
            home.as_ref().map(|h| h.join(".local").join("bin").join("claude.exe")),
            env("APPDATA").map(|a| a.join("npm").join("claude.cmd")),
            local.as_ref().map(|l| l.join("Microsoft").join("WinGet").join("Links").join("claude.exe")),
            home.as_ref().map(|h| h.join("scoop").join("shims").join("claude.exe")),
            home.as_ref().map(|h| h.join(".bun").join("bin").join("claude.exe")),
            local.as_ref().map(|l| l.join("pnpm").join("claude.cmd")),
            local.as_ref().map(|l| l.join("Volta").join("bin").join("claude.exe")),
        ]
        .into_iter()
        .flatten()
        .collect()
    } else {
        env("HOME").map(|h| vec![h.join(".local/bin/claude"), h.join(".claude/local/claude")]).unwrap_or_default()
    }
}

/// PATH as Windows keeps it now, for the person and then the machine. Rig's own PATH is a copy taken when it started,
/// usually when the person signed in, so it misses whatever an installer added since.
#[cfg(windows)]
fn saved_paths() -> Vec<OsString> {
    use windows_sys::Win32::System::Registry::{HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE};
    const USER: &str = "Environment";
    const MACHINE: &str = "SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Environment";
    // A name like NVM_SYMLINK may be saved but not yet in Rig's own environment.
    let lookup = |name: &str| {
        std::env::var(name).ok().or_else(|| registry::get(HKEY_CURRENT_USER, USER, name)).or_else(|| registry::get(HKEY_LOCAL_MACHINE, MACHINE, name))
    };
    [registry::get(HKEY_CURRENT_USER, USER, "Path"), registry::get(HKEY_LOCAL_MACHINE, MACHINE, "Path")]
        .into_iter()
        .flatten()
        .map(|p| OsString::from(expand(&p, lookup)))
        .collect()
}

#[cfg(not(windows))]
fn saved_paths() -> Vec<OsString> {
    Vec::new()
}

#[cfg(windows)]
mod registry {
    use std::ffi::OsStr;
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::Win32::System::Registry::{RegGetValueW, HKEY, RRF_NOEXPAND, RRF_RT_REG_EXPAND_SZ, RRF_RT_REG_SZ};

    /// A text value, as saved: %NAME%s are left for `expand`.
    pub fn get(root: HKEY, key: &str, name: &str) -> Option<String> {
        let wide = |s: &str| OsStr::new(s).encode_wide().chain(Some(0)).collect::<Vec<u16>>();
        let (key, name) = (wide(key), wide(name));
        let flags = RRF_RT_REG_SZ | RRF_RT_REG_EXPAND_SZ | RRF_NOEXPAND;
        let mut bytes: u32 = 0;
        let sized = unsafe { RegGetValueW(root, key.as_ptr(), name.as_ptr(), flags, std::ptr::null_mut(), std::ptr::null_mut(), &mut bytes) };
        if sized != 0 || bytes == 0 {
            return None;
        }
        let mut buf = vec![0u16; (bytes as usize).div_ceil(2)];
        let read = unsafe { RegGetValueW(root, key.as_ptr(), name.as_ptr(), flags, std::ptr::null_mut(), buf.as_mut_ptr().cast(), &mut bytes) };
        if read != 0 {
            return None;
        }
        let end = buf.iter().position(|&c| c == 0).unwrap_or(buf.len());
        Some(String::from_utf16_lossy(&buf[..end]))
    }
}

/// The claude.exe the person pointed Rig at, kept in a file beside Rig's data.
static CHOICE: Mutex<Option<PathBuf>> = Mutex::new(None);
static CHOICE_FILE: OnceLock<PathBuf> = OnceLock::new();

/// Reads the person's choice, once, when Rig starts.
pub fn load_choice(dir: &Path) {
    let file = dir.join("claude-path.txt");
    let saved = std::fs::read_to_string(&file).ok().map(|s| s.trim().to_string()).filter(|s| !s.is_empty()).map(PathBuf::from);
    if let Some(p) = &saved {
        log::info!("claude: the person chose {}", p.display());
    }
    *CHOICE.lock().unwrap() = saved;
    let _ = CHOICE_FILE.set(file);
}

fn chosen() -> Option<PathBuf> {
    CHOICE.lock().unwrap().clone()
}

/// Why a path the person typed can't be Claude Code, before Rig runs anything. Quotes from "Copy as path" are dropped.
fn choice_problem(raw: &str) -> Result<PathBuf, String> {
    let t = raw.trim().trim_matches('"').trim();
    if t.is_empty() {
        return Err("Paste the path to claude.exe first.".into());
    }
    let lower = t.to_ascii_lowercase().replace('/', "\\");
    if lower.starts_with(r"\\wsl$") || lower.starts_with(r"\\wsl.localhost\") {
        return Err("That's Claude Code inside WSL, and Rig can't run it from there. Install Claude Code in Windows instead.".into());
    }
    let p = PathBuf::from(t);
    let name = p.file_name().and_then(|n| n.to_str()).unwrap_or("").to_ascii_lowercase();
    let names: &[&str] = if cfg!(windows) { &["claude.exe", "claude.cmd"] } else { &["claude"] };
    if !names.contains(&name.as_str()) {
        return Err(format!("That isn't Claude Code. Pick the file called {}.", names[0]));
    }
    Ok(p)
}

/// Runs this claude.exe from now on, once it answers like Claude Code; or, with None, finds Claude Code again.
pub async fn choose(path: Option<String>) -> Result<(), String> {
    let file = CHOICE_FILE.get().ok_or("Rig isn't ready yet. Try again.")?;
    let Some(raw) = path else {
        let _ = std::fs::remove_file(file);
        *CHOICE.lock().unwrap() = None;
        log::info!("claude: back to finding Claude Code");
        return Ok(());
    };
    let p = choice_problem(&raw)?;
    if !p.is_file() {
        return Err("There's no file there. Check the path and try again.".into());
    }
    let out = output(&p, &["--version"], INFO_TIMEOUT).await.map_err(|e| format!("That file didn't start. {e}"))?;
    if parse_version(&out).is_none() || !out.contains("Claude Code") {
        return Err("That file didn't answer like Claude Code does. Pick the claude.exe that Claude Code installed.".into());
    }
    std::fs::write(file, p.to_string_lossy().as_bytes()).map_err(|e| format!("Rig couldn't save it. {e}"))?;
    log::info!("claude: the person chose {}", p.display());
    *CHOICE.lock().unwrap() = Some(p);
    Ok(())
}

fn find() -> Option<PathBuf> {
    if let Some(p) = chosen() {
        if p.is_file() {
            return Some(p);
        }
        log::info!("claude: {} is gone, so Rig looks for Claude Code itself", p.display());
    }
    let names: &[&str] = if cfg!(windows) { &["claude.exe", "claude.cmd"] } else { &["claude"] };
    let paths: Vec<OsString> = std::env::var_os("PATH").into_iter().chain(saved_paths()).collect();
    let places = install_places();
    let found = search(&paths, names, &places, |p| p.is_file() && !opens_claude_desktop(p));
    match &found {
        Some(exe) => log::info!("claude: found {}", exe.display()),
        None => log::info!("claude: not found in {} PATH folders or {} install places", paths.iter().flat_map(std::env::split_paths).count(), places.len()),
    }
    found
}

/// A command for Claude Code that shows no console window.
fn command(exe: &Path) -> tokio::process::Command {
    let mut c = tokio::process::Command::new(exe);
    c.stdin(Stdio::null()).kill_on_drop(true);
    #[cfg(windows)]
    c.creation_flags(CREATE_NO_WINDOW);
    c
}

async fn output(exe: &Path, args: &[&str], limit: Duration) -> Result<String, String> {
    let asked = Instant::now();
    let child = command(exe).args(args).stdout(Stdio::piped()).stderr(Stdio::piped()).spawn().map_err(|e| e.to_string())?;
    // After each update Windows scans the new claude.exe before it lets it start. The limit is for Claude Code's own time.
    let spawned = asked.elapsed();
    let out = tokio::time::timeout(limit, child.wait_with_output()).await;
    log::info!("claude: {} took {} ms, {} of them for Windows to start it", args.join(" "), asked.elapsed().as_millis(), spawned.as_millis());
    let out = out
        .map_err(|_| format!("It didn't answer within {} seconds, which can happen while the PC is busy. Check again in a minute.", limit.as_secs()))?
        .map_err(|e| e.to_string())?;
    Ok(String::from_utf8_lossy(&out.stdout).into_owned())
}

pub async fn info() -> Result<Info, String> {
    let Some(exe) = find() else { return Ok(Info::default()) };
    ask_info(&exe, INFO_TIMEOUT).await.inspect_err(|e| log::warn!("claude: couldn't check {}: {e}", exe.display()))
}

async fn ask_info(exe: &Path, limit: Duration) -> Result<Info, String> {
    let version = output(exe, &["--version"], limit).await?;
    // Signed out, `auth status` still prints its JSON (and exits 1).
    let (logged_in, auth_method) = parse_auth(&output(exe, &["auth", "status", "--json"], limit).await?);
    let chosen = chosen().as_deref() == Some(exe);
    Ok(Info { installed: true, version: parse_version(&version), logged_in, auth_method, path: Some(exe.display().to_string()), chosen })
}

/// Opens a terminal window running Claude Code's own sign-in.
#[cfg(windows)]
pub fn open_sign_in() -> Result<(), String> {
    use std::os::windows::process::CommandExt;
    const CREATE_NEW_CONSOLE: u32 = 0x0000_0010;
    let exe = find().ok_or("Claude Code isn't installed.")?;
    // cmd /k keeps the window open, so the person sees how the sign-in ended.
    std::process::Command::new("cmd.exe")
        .raw_arg(format!("/k \"\"{}\" auth login\"", exe.display()))
        .creation_flags(CREATE_NEW_CONSOLE)
        .spawn()
        .map(|_| log::info!("claude: opened its sign-in"))
        .map_err(|e| format!("Rig couldn't open a window for Claude Code's sign-in. {e}"))
}

#[cfg(not(windows))]
pub fn open_sign_in() -> Result<(), String> {
    Err("unsupported: Rig opens Claude Code's sign-in on Windows. Run `claude auth login` in a terminal.".into())
}

/// Anthropic's own installer for Windows, from code.claude.com/docs/en/setup.
#[cfg_attr(not(windows), allow(dead_code))]
const INSTALL: &str = "irm https://claude.ai/install.ps1 | iex";

/// What the install window runs: it shows the command, waits for Enter, then runs it and stays open.
#[cfg_attr(not(windows), allow(dead_code))]
fn install_script() -> String {
    [
        "Write-Host 'Rig will install Claude Code with this command from Anthropic:'".to_string(),
        "Write-Host ''".into(),
        format!("Write-Host '  {INSTALL}' -ForegroundColor Cyan"),
        "Write-Host ''".into(),
        "Read-Host 'Press Enter to install it, or close this window to stop' | Out-Null".into(),
        INSTALL.into(),
        "Write-Host ''".into(),
        "Write-Host 'Once it says Claude Code is installed, go back to Rig. Rig notices on its own.'".into(),
    ]
    .join("; ")
}

/// Opens a PowerShell window that runs Anthropic's installer once the person presses Enter in it.
#[cfg(windows)]
pub fn open_install() -> Result<(), String> {
    use std::os::windows::process::CommandExt;
    const CREATE_NEW_CONSOLE: u32 = 0x0000_0010;
    std::process::Command::new("powershell.exe")
        .args(["-NoProfile", "-NoExit", "-Command", &install_script()])
        .creation_flags(CREATE_NEW_CONSOLE)
        .spawn()
        .map(|_| log::info!("claude: opened its installer"))
        .map_err(|e| format!("Rig couldn't open a window for the installer. {e}"))
}

#[cfg(not(windows))]
pub fn open_install() -> Result<(), String> {
    Err("unsupported: Rig installs Claude Code on Windows. Follow Anthropic's steps at code.claude.com/docs/en/setup.".into())
}

/// Runs in progress, so one can be stopped.
#[derive(Default)]
pub struct Runs(std::sync::Mutex<HashMap<String, oneshot::Sender<()>>>);

impl Runs {
    pub fn cancel(&self, id: &str) -> bool {
        self.0.lock().unwrap().remove(id).is_some_and(|stop| stop.send(()).is_ok())
    }
}

/// A folder for one run's files, removed when the run ends however it ends.
struct RunDir(PathBuf);

impl RunDir {
    fn new() -> std::io::Result<Self> {
        let token: String = (0..16).map(|_| format!("{:x}", rand::random::<u8>() & 0xf)).collect();
        let dir = std::env::temp_dir().join(format!("rig-claude-{token}"));
        std::fs::create_dir_all(&dir)?;
        Ok(Self(dir))
    }
}

impl Drop for RunDir {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

/// Runs Claude Code headless, passing each line of its stream-json output to `on_line` as it comes. An error means it
/// never started, in words for the person.
pub async fn run(runs: &Runs, id: String, req: RunRequest, on_line: impl Fn(String)) -> Result<Done, String> {
    req.check()?;
    let exe = find().ok_or("Claude Code isn't installed on this PC. Install it, or pick another way for Rig's AI in Settings.")?;
    run_exe(&exe, runs, id, req, QUIET_LIMIT, on_line).await
}

async fn run_exe(exe: &Path, runs: &Runs, id: String, req: RunRequest, quiet_limit: Duration, on_line: impl Fn(String)) -> Result<Done, String> {
    let not_ready = |e: std::io::Error| format!("Rig couldn't get Claude Code's question ready. {e} Try again.");
    let dir = RunDir::new().map_err(not_ready)?;
    let system_file = dir.0.join("system.txt");
    std::fs::write(&system_file, &req.system).map_err(not_ready)?;
    let mcp_file = match &req.rig_tools {
        Some(t) => {
            let rig = std::env::current_exe().map_err(not_ready)?;
            let file = dir.0.join("mcp.json");
            std::fs::write(&file, mcp_config(&rig, &t.session).to_string()).map_err(not_ready)?;
            Some(file)
        }
        None => None,
    };

    let started = Instant::now();
    // In the run's own empty folder, so Claude Code picks up no project's files or settings.
    let mut child = command(exe)
        .args(run_args(&req, &system_file, mcp_file.as_deref()))
        .current_dir(&dir.0)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| format!("Windows couldn't start Claude Code. {e} Install Claude Code again, or point Rig at another claude.exe in Settings."))?;
    log::info!("claude: run {id} started, after {} ms for Windows to start it", started.elapsed().as_millis());

    let mut stdin = child.stdin.take().expect("piped");
    let line = input_line(&req);
    tokio::spawn(async move {
        let _ = stdin.write_all(line.as_bytes()).await;
        let _ = stdin.shutdown().await;
    });
    let mut stderr = child.stderr.take().expect("piped");
    let stderr = tokio::spawn(async move {
        let mut buf = Vec::new();
        let _ = stderr.read_to_end(&mut buf).await;
        tail(&String::from_utf8_lossy(&buf), STDERR_TAIL).to_string()
    });

    let (stop, mut stopped) = oneshot::channel();
    runs.0.lock().unwrap().insert(id.clone(), stop);
    let mut lines = BufReader::new(child.stdout.take().expect("piped")).lines();
    let (mut cancelled, mut hung, mut sent) = (false, false, 0);
    let quiet = tokio::time::sleep(quiet_limit);
    tokio::pin!(quiet);
    loop {
        tokio::select! {
            l = lines.next_line() => match l {
                Ok(Some(l)) => {
                    if sent == 0 {
                        log::info!("claude: run {id} wrote its first line after {} ms", started.elapsed().as_millis());
                    }
                    sent += 1;
                    on_line(l);
                }
                _ => break,
            },
            _ = &mut stopped => {
                cancelled = true;
                kill_tree(&mut child).await;
                break;
            }
            _ = &mut quiet, if sent == 0 => {
                hung = true;
                kill_tree(&mut child).await;
                break;
            }
        }
    }
    runs.0.lock().unwrap().remove(&id);
    if hung {
        log::warn!("claude: run {id} said nothing for {} ms, so Rig stopped it", started.elapsed().as_millis());
        return Err("Claude Code started but said nothing for a minute and a half, so Rig stopped it. Try again. If it keeps happening, restart your PC, or open a terminal and run claude to see what it's waiting for.".into());
    }
    let code = child.wait().await.map(|s| s.code().unwrap_or(-1)).unwrap_or(-1);
    let stderr = stderr.await.unwrap_or_default();
    let ms = started.elapsed().as_millis();
    if cancelled {
        log::info!("claude: run {id} stopped after {ms} ms");
    } else {
        log::info!("claude: run {id} ended with {code} after {ms} ms");
    }
    Ok(Done { code, stderr, sent })
}

/// Stops a run and what it started: an npm install runs Claude Code under cmd.exe and Node.
async fn kill_tree(child: &mut tokio::process::Child) {
    #[cfg(windows)]
    if let Some(pid) = child.id() {
        let mut c = tokio::process::Command::new("taskkill");
        c.args(["/PID", &pid.to_string(), "/T", "/F"]).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null());
        c.creation_flags(CREATE_NO_WINDOW);
        let _ = c.status().await;
    }
    let _ = child.kill().await;
}

/// The last `max` bytes of `s`, cut at a character boundary.
fn tail(s: &str, max: usize) -> &str {
    let mut start = s.len().saturating_sub(max);
    while !s.is_char_boundary(start) {
        start += 1;
    }
    &s[start..]
}

#[cfg(test)]
mod tests {
    use super::*;

    fn req(v: Value) -> RunRequest {
        serde_json::from_value(v).unwrap()
    }

    #[test]
    fn a_run_with_rigs_tools_and_a_schema() {
        let r = req(json!({
            "prompt": "Why is it hot?", "system": "You are Rig.", "builtIn": ["WebSearch", "WebFetch"],
            "rigTools": { "session": "s-1" }, "schema": { "type": "object" }
        }));
        r.check().unwrap();
        let args = run_args(&r, Path::new("/t/system.txt"), Some(Path::new("/t/mcp.json")));
        assert_eq!(
            args.join(" "),
            "-p --verbose --output-format stream-json --include-partial-messages --input-format stream-json \
             --no-session-persistence --permission-mode dontAsk --tools WebSearch,WebFetch --system-prompt-file /t/system.txt \
             --strict-mcp-config --mcp-config /t/mcp.json --allowedTools mcp__rig__*,WebSearch,WebFetch --json-schema {\"type\":\"object\"}"
        );
    }

    #[test]
    fn a_run_with_no_tools_turns_every_tool_off() {
        let r = req(json!({ "prompt": "Read this.", "system": "s", "builtIn": [] }));
        let args = run_args(&r, Path::new("/t/system.txt"), None);
        let at = args.iter().position(|a| a == "--tools").unwrap();
        assert_eq!(args[at + 1], "");
        assert!(!args.iter().any(|a| a == "--allowedTools" || a == "--mcp-config" || a == "--json-schema"));
    }

    #[test]
    fn only_plain_tool_names_and_sessions_reach_the_command_line() {
        assert!(req(json!({ "prompt": "", "system": "", "builtIn": ["--dangerously-skip-permissions"] })).check().is_err());
        assert!(req(json!({ "prompt": "", "system": "", "builtIn": ["Bash(rm *)"] })).check().is_err());
        assert!(req(json!({ "prompt": "", "system": "", "builtIn": [], "rigTools": { "session": "a b" } })).check().is_err());
        assert!(req(json!({ "prompt": "", "system": "", "builtIn": ["WebFetch"], "rigTools": { "session": "abc_1-2" } })).check().is_ok());
    }

    #[test]
    fn rigs_own_mcp_server_carries_the_session() {
        let c = mcp_config(Path::new("/opt/Rig"), "s-1");
        assert_eq!(c, json!({ "mcpServers": { "rig": { "command": "/opt/Rig", "args": ["--mcp", "--session", "s-1"] } } }));
    }

    #[test]
    fn the_message_goes_in_as_one_line_with_its_pictures_first() {
        let r = req(json!({
            "prompt": "Where's the M.2 slot?\nThe second one.", "system": "s", "builtIn": [],
            "images": [{ "data": "iVBOR", "mediaType": "image/png" }]
        }));
        let line = input_line(&r);
        assert!(line.ends_with('\n') && line.matches('\n').count() == 1);
        let v: Value = serde_json::from_str(&line).unwrap();
        assert_eq!(v["type"], "user");
        assert_eq!(v["message"]["content"][0], json!({ "type": "image", "source": { "type": "base64", "media_type": "image/png", "data": "iVBOR" } }));
        assert_eq!(v["message"]["content"][1]["text"], "Where's the M.2 slot?\nThe second one.");
    }

    #[test]
    fn reads_what_claude_code_says_about_itself() {
        assert_eq!(parse_version("2.1.334 (Claude Code)\n").as_deref(), Some("2.1.334"));
        assert_eq!(parse_version("error: something"), None);
        assert_eq!(parse_auth(r#"{"loggedIn": true, "authMethod": "claude.ai", "apiProvider": "firstParty"}"#), (Some(true), Some("claude.ai".into())));
        assert_eq!(parse_auth(r#"{"loggedIn": false}"#), (Some(false), None));
        assert_eq!(parse_auth("Not logged in"), (None, None));
    }

    #[test]
    fn finds_claude_on_path_before_its_install_places() {
        let path = std::env::join_paths(["/a", "/b"]).unwrap();
        let extra = [PathBuf::from("/home/me/.local/bin/claude")];
        let only = |want: &'static [&'static str]| move |p: &Path| want.iter().any(|w| Path::new(w) == p);
        assert_eq!(search(&[path.clone()], &["claude"], &extra, only(&["/b/claude", "/home/me/.local/bin/claude"])), Some("/b/claude".into()));
        assert_eq!(search(&[path], &["claude"], &extra, only(&["/home/me/.local/bin/claude"])), Some(extra[0].clone()));
        assert_eq!(search(&[], &["claude"], &extra, only(&[])), None);
    }

    #[test]
    fn finds_claude_on_a_path_saved_after_rig_started() {
        let started_with = std::env::join_paths(["/a"]).unwrap();
        let saved_since = std::env::join_paths(["/c", "/d"]).unwrap();
        let only = |want: &'static str| move |p: &Path| p == Path::new(want);
        assert_eq!(search(&[started_with, saved_since], &["claude"], &[], only("/d/claude")), Some("/d/claude".into()));
    }

    #[test]
    fn fills_in_names_in_a_saved_path() {
        let lookup = |n: &str| match n {
            "USERPROFILE" => Some(r"C:\Users\me".to_string()),
            "NVM_SYMLINK" => Some(r"C:\nvm4w\nodejs".to_string()),
            _ => None,
        };
        assert_eq!(expand(r"%USERPROFILE%\.local\bin;%NVM_SYMLINK%", lookup), r"C:\Users\me\.local\bin;C:\nvm4w\nodejs");
        assert_eq!(expand(r"C:\100%\bin;%UNSET%\x;%", lookup), r"C:\100%\bin;%UNSET%\x;%");
        assert_eq!(expand("%%USERPROFILE%", lookup), r"%C:\Users\me");
    }

    #[test]
    fn the_install_window_shows_anthropics_command_and_waits_for_enter() {
        let s = install_script();
        let shown = s.find("Write-Host '  irm https://claude.ai/install.ps1 | iex'").unwrap();
        let waits = s.find("Read-Host").unwrap();
        let runs = s.rfind("; irm https://claude.ai/install.ps1 | iex;").unwrap();
        assert!(shown < waits && waits < runs);
        assert!(!s.contains('"'));
    }

    #[test]
    fn only_a_claude_program_can_be_chosen() {
        let exe = if cfg!(windows) { "claude.exe" } else { "claude" };
        assert_eq!(choice_problem(&format!("\"/x/{exe}\" ")), Ok(PathBuf::from(format!("/x/{exe}"))));
        assert!(choice_problem("  ").unwrap_err().contains("Paste the path"));
        assert!(choice_problem("/x/notepad.exe").unwrap_err().starts_with("That isn't Claude Code"));
        assert!(choice_problem(r"\\wsl$\Ubuntu\home\me\.local\bin\claude").unwrap_err().contains("inside WSL"));
        assert!(choice_problem(r"\\wsl.localhost\Ubuntu\usr\bin\claude").unwrap_err().contains("inside WSL"));
    }

    /// A stand-in for the claude program: a shell script, in a folder removed when the test ends.
    #[cfg(unix)]
    fn fake(script: &str) -> (RunDir, PathBuf) {
        use std::os::unix::fs::PermissionsExt;
        let dir = RunDir::new().unwrap();
        let exe = dir.0.join("claude");
        std::fs::write(&exe, format!("#!/bin/sh\n{script}\n")).unwrap();
        std::fs::set_permissions(&exe, std::fs::Permissions::from_mode(0o755)).unwrap();
        (dir, exe)
    }

    #[cfg(unix)]
    async fn run_fake(script: &str, quiet_limit: Duration) -> (Result<Done, String>, Vec<String>) {
        let (_dir, exe) = fake(script);
        let lines = Mutex::new(Vec::new());
        let r = run_exe(&exe, &Runs::default(), "r".into(), req(json!({ "prompt": "Hi", "system": "s", "builtIn": [] })), quiet_limit, |l| lines.lock().unwrap().push(l)).await;
        (r, lines.into_inner().unwrap())
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn a_run_that_never_says_anything_is_stopped_with_what_to_do() {
        let (r, lines) = run_fake("sleep 30", Duration::from_millis(200)).await;
        assert!(r.unwrap_err().contains("Try again"));
        assert!(lines.is_empty());
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn a_run_that_has_started_may_be_quiet_for_longer_than_the_limit() {
        let (r, lines) = run_fake("echo started; sleep 1; echo answered", Duration::from_millis(600)).await;
        assert_eq!(r.unwrap().code, 0);
        assert_eq!(lines, ["started", "answered"]);
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn not_hearing_whether_its_signed_in_isnt_signed_out() {
        let (_dir, exe) = fake("case $1 in --version) echo '2.1.358 (Claude Code)';; *) sleep 30;; esac");
        assert!(ask_info(&exe, Duration::from_millis(500)).await.unwrap_err().contains("Check again"));
        let (_dir, exe) = fake("case $1 in --version) echo '2.1.358 (Claude Code)';; *) echo '{\"loggedIn\": false}'; exit 1;; esac");
        assert_eq!(ask_info(&exe, Duration::from_secs(5)).await.unwrap().logged_in, Some(false));
    }

    #[test]
    fn claude_desktops_alias_isnt_claude_code() {
        // Claude Desktop from the Store leaves a claude.exe here that opens the app, often before Claude Code's folder on PATH.
        let alias = r"C:\Users\me\AppData\Local\Microsoft\WindowsApps\claude.exe";
        assert!(opens_claude_desktop(Path::new(alias)));
        assert!(!opens_claude_desktop(Path::new(r"C:\Users\me\.local\bin\claude.exe")));
        assert!(!opens_claude_desktop(Path::new(r"C:\Users\me\AppData\Roaming\npm\claude.cmd")));
    }

    #[test]
    fn keeps_the_end_of_stderr() {
        assert_eq!(tail("abcdef", 3), "def");
        assert_eq!(tail("ab", 3), "ab");
        assert_eq!(tail("aé", 1), "");
    }
}
