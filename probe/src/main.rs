#![allow(dead_code)]
#[path = "../../apps/desktop/src-tauri/src/claude.rs"]
mod claude;
use std::time::Instant;
struct L;
impl log::Log for L { fn enabled(&self, _: &log::Metadata) -> bool { true } fn log(&self, r: &log::Record) { println!("   log: {}", r.args()); } fn flush(&self) {} }
static LOG: L = L;

#[cfg(windows)]
mod win {
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::Win32::{Foundation::*, Security::*, Storage::FileSystem::*, System::{IO::DeviceIoControl, Threading::*}};
    #[link(name = "ntdll")] extern "system" { fn NtSetSystemInformation(c: i32, p: *const core::ffi::c_void, n: u32) -> i32; }
    fn w(s: &str) -> Vec<u16> { std::ffi::OsStr::new(s).encode_wide().chain(Some(0)).collect() }
    /// Empties the standby list, so the next start reads from the drive.
    pub fn purge() { unsafe {
        let mut t = std::ptr::null_mut(); OpenProcessToken(GetCurrentProcess(), TOKEN_ADJUST_PRIVILEGES | TOKEN_QUERY, &mut t);
        let mut tp: TOKEN_PRIVILEGES = std::mem::zeroed(); tp.PrivilegeCount = 1; tp.Privileges[0].Attributes = SE_PRIVILEGE_ENABLED;
        LookupPrivilegeValueW(std::ptr::null(), w("SeProfileSingleProcessPrivilege").as_ptr(), &mut tp.Privileges[0].Luid);
        AdjustTokenPrivileges(t, 0, &tp, 0, std::ptr::null_mut(), std::ptr::null_mut());
        for cmd in [2i32, 3, 4] { let r = NtSetSystemInformation(80, &cmd as *const _ as _, 4); println!("purge {cmd}: {r:x}"); }
    } }
    /// An app execution alias, as a Store app leaves in WindowsApps.
    pub fn alias(path: &str, target: &str) { unsafe {
        let h = CreateFileW(w(path).as_ptr(), GENERIC_WRITE, 0, std::ptr::null(), CREATE_ALWAYS, FILE_FLAG_OPEN_REPARSE_POINT | FILE_FLAG_BACKUP_SEMANTICS, std::ptr::null_mut());
        let mut data: Vec<u8> = 3u32.to_le_bytes().to_vec();
        for s in ["Claude_pzs8sxrjxfjjc", "Claude_pzs8sxrjxfjjc!Claude", target, "0"] { for c in w(s) { data.extend(c.to_le_bytes()); } }
        let mut b = 0x8000_001Bu32.to_le_bytes().to_vec(); b.extend((data.len() as u16).to_le_bytes()); b.extend([0, 0]); b.extend(&data);
        let mut n = 0; let ok = DeviceIoControl(h, 0x900A4, b.as_ptr() as _, b.len() as u32, std::ptr::null_mut(), 0, &mut n, std::ptr::null_mut());
        println!("alias made: {ok} err {}", if ok == 0 { GetLastError() } else { 0 }); CloseHandle(h);
    } }
}

fn split(exe: &str, args: &[&str]) -> (u128, u128, String) {
    use std::process::*;
    let t = Instant::now();
    let mut c = Command::new(exe); c.args(args).stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped());
    #[cfg(windows)] { use std::os::windows::process::CommandExt; c.creation_flags(0x0800_0000); }
    let ch = match c.spawn() { Ok(c) => c, Err(e) => return (t.elapsed().as_millis(), 0, format!("spawn error {e}")) };
    let s = t.elapsed().as_millis();
    let o = ch.wait_with_output().unwrap();
    (s, t.elapsed().as_millis(), String::from_utf8_lossy(&o.stdout).trim().chars().take(60).collect())
}

#[tokio::main]
async fn main() {
    log::set_logger(&LOG).unwrap(); log::set_max_level(log::LevelFilter::Info);
    let a: Vec<String> = std::env::args().skip(1).collect();
    let n = || a.get(1).and_then(|s| s.parse::<usize>().ok()).unwrap_or(1);
    match a[0].as_str() {
        "info" => for i in 0..n() { let t = Instant::now(); let r = claude::info().await; println!("info {i}: {} ms {r:?}", t.elapsed().as_millis()); },
        "conc" => { let t = Instant::now(); let hs: Vec<_> = (0..n()).map(|_| tokio::spawn(claude::info())).collect(); for h in hs { let r = h.await.unwrap(); println!("conc: {} ms ok={}", t.elapsed().as_millis(), r.is_ok()); } }
        "split" => for i in 0..a[2].parse().unwrap() { let (s, d, o) = split(&a[1], &a[3..].iter().map(|s| s.as_str()).collect::<Vec<_>>()); println!("split {i}: spawn {s} ms, done {d} ms: {o}"); },
        "run" => for i in 0..n() {
            let runs = claude::Runs::default();
            let req: claude::RunRequest = serde_json::from_value(serde_json::json!({"prompt":"hi","system":"s","builtIn":["WebSearch","WebFetch"]})).unwrap();
            let t = Instant::now(); let first = std::sync::Mutex::new(None);
            let r = claude::run(&runs, format!("r{i}"), req, |l| { let mut f = first.lock().unwrap(); if f.is_none() { *f = Some(t.elapsed().as_millis()); println!("   first line: {}", l.chars().take(120).collect::<String>()); } println!("   line at {} ms: {}", t.elapsed().as_millis(), l.chars().take(160).collect::<String>()); }).await;
            println!("run {i}: first {:?} ms, end {} ms {r:?}", first.lock().unwrap(), t.elapsed().as_millis());
        },
        "raw" => {
            let runs = claude::Runs::default();
            let req: claude::RunRequest = serde_json::from_value(serde_json::json!({"prompt":"hi","system":"s","builtIn":[]})).unwrap();
            let r = claude::run(&runs, "raw".into(), req, |l| if l.contains("\"result\"") { println!("RAW {l}") }).await; println!("{r:?}");
        }
        #[cfg(windows)] "purge" => win::purge(),
        #[cfg(windows)] "alias" => win::alias(&a[1], &a[2]),
        "stat" => { let p = std::path::Path::new(&a[1]); println!("is_file {} metadata {:?}", p.is_file(), std::fs::metadata(p).map(|m| m.len())); }
        _ => panic!("?"),
    }
}
