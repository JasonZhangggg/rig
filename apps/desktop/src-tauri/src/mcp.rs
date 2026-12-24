//! Rig's tools in the person's own Claude app, over MCP. Claude Desktop or Claude Code starts `Rig.exe --mcp` as a
//! stdio MCP server, and that process only relays: it connects to the running Rig over a local pipe and passes lines
//! both ways. The page in the running Rig answers every MCP message (packages/ai), so Rig's tools, its approvals and
//! its refusals live in one place.
//!
//! Pipe protocol: one JSON value per line, as in MCP's own stdio framing. The bridge sends a hello line first,
//!   {"session": "<id>"}   (or null when the person's Claude app started it, not a Claude Code run of Rig's)
//! and then each MCP message, both ways, unchanged. Rig.exe opened a second time says {"show":true} instead: the Rig
//! that's open shows its window and answers {"shown":true}, and the second one closes.
//!
//! Keeping it private: on Windows the pipe is \\.\pipe\rig-mcp-<SID>, open to this Windows account only and to no
//! other computer, and the bridge talks only to a pipe that this same Rig.exe serves. Elsewhere it's a socket in Rig's
//! data folder that only this account can open.

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tokio::io::{AsyncBufReadExt, AsyncRead, AsyncWrite, AsyncWriteExt, BufReader};
use tokio::sync::mpsc;

/// How long the bridge keeps trying while Rig starts.
const START_WAIT: Duration = Duration::from_secs(20);
/// How long a new connection may take to say hello.
const HELLO_WAIT: Duration = Duration::from_secs(10);
/// Messages kept for the page while it isn't listening yet (Rig just started, the bridge started it).
const MAX_WAITING: usize = 256;
/// A second Rig.exe's only line, and the open Rig's answer.
const SHOW: &str = r#"{"show":true}"#;
const SHOWN: &str = r#"{"shown":true}"#;
/// How long the open Rig may take to answer. One that doesn't (it's stuck, or older than this) doesn't stop a new one.
const SHOW_WAIT: Duration = Duration::from_secs(2);

/// `Rig.exe --mcp [--session <id>]`, or None for a normal start.
pub fn bridge_args(args: impl IntoIterator<Item = String>) -> Option<Option<String>> {
    let args: Vec<String> = args.into_iter().collect();
    if !args.iter().any(|a| a == "--mcp") {
        return None;
    }
    let session = args.iter().position(|a| a == "--session").and_then(|i| args.get(i + 1)).cloned();
    Some(session)
}

fn plain(s: &str) -> bool {
    !s.is_empty() && s.len() <= 64 && s.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
}

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Hello {
    session: Option<String>,
}

/// What the bridge answers a request with when Rig can't be reached.
fn refusal(msg: &Value) -> Option<Value> {
    let id = msg.get("id").filter(|_| msg.get("method").is_some())?;
    Some(json!({ "jsonrpc": "2.0", "id": id, "error": { "code": -32000, "message": "Rig isn't open. Open Rig on this PC, then try again." } }))
}

// The bridge: the `--mcp` process.

/// Runs the bridge until either side closes. Writes nothing but MCP messages to stdout.
pub fn bridge(session: Option<String>) -> i32 {
    let Ok(rt) = tokio::runtime::Builder::new_current_thread().enable_all().build() else { return 1 };
    rt.block_on(async {
        let (stdin, stdout) = (tokio::io::stdin(), tokio::io::stdout());
        match connect_or_start().await {
            Some(pipe) => match relay(pipe, session.as_deref(), stdin, stdout).await {
                Ok(()) => 0,
                Err(e) => {
                    eprintln!("Rig: the connection to Rig closed. {e}");
                    1
                }
            },
            None => {
                eprintln!("Rig: Rig isn't open, and didn't start.");
                let _ = refuse_all(stdin, stdout).await;
                1
            }
        }
    })
}

/// Passes lines from the Claude app to Rig and back, after the hello.
async fn relay<S, I, O>(pipe: S, session: Option<&str>, input: I, mut output: O) -> std::io::Result<()>
where
    S: AsyncRead + AsyncWrite,
    I: AsyncRead + Unpin,
    O: AsyncWrite + Unpin,
{
    let (from_rig, mut to_rig) = tokio::io::split(pipe);
    let hello = serde_json::to_string(&Hello { session: session.map(str::to_string) })? + "\n";
    to_rig.write_all(hello.as_bytes()).await?;
    to_rig.flush().await?;
    let up = async {
        let mut lines = BufReader::new(input).lines();
        while let Some(line) = lines.next_line().await? {
            if line.trim().is_empty() {
                continue;
            }
            to_rig.write_all(format!("{line}\n").as_bytes()).await?;
            to_rig.flush().await?;
        }
        Ok::<_, std::io::Error>(())
    };
    let down = async {
        let mut lines = BufReader::new(from_rig).lines();
        while let Some(line) = lines.next_line().await? {
            output.write_all(format!("{line}\n").as_bytes()).await?;
            output.flush().await?;
        }
        Ok::<_, std::io::Error>(())
    };
    tokio::select! { r = up => r, r = down => r }
}

/// Answers every request with an error saying to open Rig, until the Claude app closes.
async fn refuse_all<I: AsyncRead + Unpin, O: AsyncWrite + Unpin>(input: I, mut output: O) -> std::io::Result<()> {
    let mut lines = BufReader::new(input).lines();
    while let Some(line) = lines.next_line().await? {
        if let Some(reply) = serde_json::from_str::<Value>(&line).ok().as_ref().and_then(refusal) {
            output.write_all(format!("{reply}\n").as_bytes()).await?;
            output.flush().await?;
        }
    }
    Ok(())
}

enum Reach<S> {
    Connected(S),
    /// Nothing is serving: Rig isn't running.
    Missing,
    /// Rig is there but busy, or something other than Rig answered.
    NotYet,
}

/// Connects to the running Rig, starting it when it isn't running.
async fn connect_or_start() -> Option<impl AsyncRead + AsyncWrite> {
    let until = tokio::time::Instant::now() + START_WAIT;
    let mut started = false;
    loop {
        match connect() {
            Reach::Connected(s) => return Some(s),
            Reach::Missing if !started => {
                started = true;
                start_rig();
            }
            _ => {}
        }
        if tokio::time::Instant::now() >= until {
            return None;
        }
        tokio::time::sleep(Duration::from_millis(250)).await;
    }
}

/// Starts Rig itself, apart from the Claude app that started this bridge, so it stays open when the app closes.
fn start_rig() {
    let Ok(exe) = std::env::current_exe() else { return };
    let mut c = std::process::Command::new(exe);
    c.stdin(std::process::Stdio::null()).stdout(std::process::Stdio::null()).stderr(std::process::Stdio::null());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const DETACHED_PROCESS: u32 = 0x0000_0008;
        const CREATE_BREAKAWAY_FROM_JOB: u32 = 0x0100_0000;
        // Out of the Claude app's job, where its job allows that.
        if c.creation_flags(DETACHED_PROCESS | CREATE_BREAKAWAY_FROM_JOB).spawn().is_ok() {
            return;
        }
        c.creation_flags(DETACHED_PROCESS);
    }
    #[cfg(unix)]
    {
        use std::os::unix::process::CommandExt;
        c.process_group(0);
    }
    if let Err(e) = c.spawn() {
        eprintln!("Rig: couldn't start Rig. {e}");
    }
}

/// Rig was opened again while it's open, maybe with its window closed (keep_watch.rs): shows that one's window. False
/// when no other copy of this Rig.exe is open, so this one starts.
pub fn show_running() -> bool {
    let Ok(rt) = tokio::runtime::Builder::new_current_thread().enable_all().build() else { return false };
    rt.block_on(async {
        // The pipe is busy for a moment while the open Rig answers someone else.
        for _ in 0..5 {
            match connect() {
                Reach::Connected(s) => {
                    // The person opened this copy, so Windows lets it, and only it, hand the front to the other.
                    #[cfg(windows)]
                    unsafe {
                        use windows_sys::Win32::UI::WindowsAndMessaging::{AllowSetForegroundWindow, ASFW_ANY};
                        AllowSetForegroundWindow(ASFW_ANY);
                    }
                    return ask_to_show(s).await;
                }
                Reach::Missing => return false,
                Reach::NotYet => tokio::time::sleep(Duration::from_millis(50)).await,
            }
        }
        false
    })
}

async fn ask_to_show<S: AsyncRead + AsyncWrite>(stream: S) -> bool {
    let (from, mut to) = tokio::io::split(stream);
    let answer = async {
        to.write_all(format!("{SHOW}\n").as_bytes()).await.ok()?;
        to.flush().await.ok()?;
        BufReader::new(from).lines().next_line().await.ok()?
    };
    matches!(tokio::time::timeout(SHOW_WAIT, answer).await, Ok(Some(line)) if line == SHOWN)
}

#[cfg(windows)]
fn connect() -> Reach<tokio::net::windows::named_pipe::NamedPipeClient> {
    use std::os::windows::io::AsRawHandle;
    use tokio::net::windows::named_pipe::ClientOptions;
    use windows_sys::Win32::Foundation::{ERROR_FILE_NOT_FOUND, HANDLE};
    use windows_sys::Win32::System::Pipes::GetNamedPipeServerProcessId;
    let Some(name) = pipe_name() else { return Reach::Missing };
    let client = match ClientOptions::new().open(&name) {
        Ok(c) => c,
        Err(e) if e.raw_os_error() == Some(ERROR_FILE_NOT_FOUND as i32) => return Reach::Missing,
        Err(_) => return Reach::NotYet,
    };
    let mut pid = 0u32;
    let ok = unsafe { GetNamedPipeServerProcessId(client.as_raw_handle() as HANDLE, &mut pid) } != 0;
    let ours = std::env::current_exe().ok();
    let server = if ok { crate::helper::image_of(pid) } else { None };
    match (server, ours) {
        (Some(server), Some(ours)) if crate::helper::same_path(&server, &ours.to_string_lossy()) => Reach::Connected(client),
        _ => {
            eprintln!("Rig: something other than Rig is serving Rig's MCP pipe, so the bridge left it.");
            Reach::NotYet
        }
    }
}

#[cfg(unix)]
fn connect() -> Reach<tokio::net::UnixStream> {
    let Some(path) = socket_path() else { return Reach::Missing };
    match std::os::unix::net::UnixStream::connect(&path) {
        Ok(s) => match s.set_nonblocking(true).and_then(|()| tokio::net::UnixStream::from_std(s)) {
            Ok(s) => Reach::Connected(s),
            Err(_) => Reach::NotYet,
        },
        Err(e) if matches!(e.kind(), std::io::ErrorKind::NotFound | std::io::ErrorKind::ConnectionRefused) => Reach::Missing,
        Err(_) => Reach::NotYet,
    }
}

/// \\.\pipe\rig-mcp-<SID>: one per Windows account.
#[cfg(windows)]
fn pipe_name() -> Option<String> {
    crate::recorder::current_sid().map(|sid| format!(r"\\.\pipe\rig-mcp-{sid}"))
}

/// mcp.sock in Rig's data folder, where Tauri keeps it too (dirs' data_dir plus the app's identifier).
#[cfg(unix)]
fn socket_path() -> Option<PathBuf> {
    let home = std::env::var_os("HOME").map(PathBuf::from);
    let data = if cfg!(target_os = "macos") {
        home.map(|h| h.join("Library/Application Support"))
    } else {
        std::env::var_os("XDG_DATA_HOME").map(PathBuf::from).filter(|p| p.is_absolute()).or(home.map(|h| h.join(".local/share")))
    };
    data.map(|d| d.join("app.rig.desktop").join("mcp.sock"))
}

// The server: inside the running Rig.

/// What the page hears, as the "mcp" event.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum Event {
    /// An AI app connected (`connected`) or went away.
    Peer { peer: String, session: Option<String>, since: u64, connected: bool },
    Message { peer: String, message: Value },
}

/// One connected AI app, as `mcp_serve` lists it.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct PeerInfo {
    pub peer: String,
    pub session: Option<String>,
    /// Milliseconds since 1970.
    pub since: u64,
}

struct Peer {
    info: PeerInfo,
    to: mpsc::UnboundedSender<String>,
}

type Emit = Box<dyn Fn(Event) + Send + Sync>;

/// Every connection to Rig's MCP pipe, and the page that answers them.
pub struct Server {
    emit: Emit,
    /// Shows Rig's window, for a second Rig.exe.
    show: Box<dyn Fn() + Send + Sync>,
    peers: Mutex<HashMap<String, Peer>>,
    next: AtomicU64,
    /// Messages that came before the page listened. None once it does.
    waiting: Mutex<Option<Vec<Event>>>,
}

impl Server {
    pub fn new(emit: impl Fn(Event) + Send + Sync + 'static, show: impl Fn() + Send + Sync + 'static) -> Arc<Self> {
        Arc::new(Self { emit: Box::new(emit), show: Box::new(show), peers: Mutex::default(), next: AtomicU64::new(1), waiting: Mutex::new(Some(vec![])) })
    }

    /// The page is listening: hands it what waited, and answers who's connected.
    pub fn serve(&self) -> Vec<PeerInfo> {
        if let Some(waiting) = self.waiting.lock().unwrap().take() {
            for e in waiting {
                (self.emit)(e);
            }
        }
        let mut peers: Vec<PeerInfo> = self.peers.lock().unwrap().values().map(|p| p.info.clone()).collect();
        peers.sort_by_key(|p| p.since);
        peers
    }

    /// Sends a reply or a notification to one AI app.
    pub fn send(&self, peer: &str, message: &Value) -> Result<(), String> {
        let peers = self.peers.lock().unwrap();
        let p = peers.get(peer).ok_or("That AI app has disconnected.")?;
        p.to.send(message.to_string()).map_err(|_| "That AI app has disconnected.".to_string())
    }

    fn message(&self, peer: &str, message: Value) {
        let e = Event::Message { peer: peer.to_string(), message };
        let mut waiting = self.waiting.lock().unwrap();
        match waiting.as_mut() {
            Some(w) if w.len() < MAX_WAITING => w.push(e),
            Some(_) => log::warn!("mcp: the page isn't listening yet, so a message from {peer} was dropped"),
            None => {
                drop(waiting);
                (self.emit)(e);
            }
        }
    }

    /// Serves one connection until it closes.
    async fn connection<S: AsyncRead + AsyncWrite>(self: Arc<Self>, stream: S) {
        let (from, mut to) = tokio::io::split(stream);
        let mut lines = BufReader::new(from).lines();
        let hello = match tokio::time::timeout(HELLO_WAIT, lines.next_line()).await {
            Ok(Ok(Some(line))) if line == SHOW => {
                log::info!("start: Rig was opened again, so its window shows");
                (self.show)();
                let _ = to.write_all(format!("{SHOWN}\n").as_bytes()).await;
                let _ = to.flush().await;
                return;
            }
            Ok(Ok(Some(line))) => serde_json::from_str::<Hello>(&line).ok(),
            _ => None,
        };
        let Some(Hello { session }) = hello.filter(|h| h.session.as_deref().is_none_or(plain)) else {
            log::warn!("mcp: a connection didn't say hello, so Rig closed it");
            return;
        };
        let peer = format!("p{}", self.next.fetch_add(1, Ordering::Relaxed));
        let since = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0);
        let info = PeerInfo { peer: peer.clone(), session: session.clone(), since };
        let (tx, mut rx) = mpsc::unbounded_channel::<String>();
        self.peers.lock().unwrap().insert(peer.clone(), Peer { info, to: tx.clone() });
        log::info!("mcp: {peer} connected{}", if session.is_some() { " (a Claude Code run of Rig's)" } else { "" });
        (self.emit)(Event::Peer { peer: peer.clone(), session: session.clone(), since, connected: true });

        let write = async {
            while let Some(line) = rx.recv().await {
                if to.write_all(format!("{line}\n").as_bytes()).await.is_err() || to.flush().await.is_err() {
                    break;
                }
            }
        };
        let read = async {
            while let Ok(Some(line)) = lines.next_line().await {
                if line.trim().is_empty() {
                    continue;
                }
                match serde_json::from_str::<Value>(&line) {
                    Ok(message) => self.message(&peer, message),
                    Err(_) => {
                        let _ = tx.send(json!({ "jsonrpc": "2.0", "id": null, "error": { "code": -32700, "message": "Parse error" } }).to_string());
                    }
                }
            }
        };
        tokio::select! { _ = write => {}, _ = read => {} }

        self.peers.lock().unwrap().remove(&peer);
        log::info!("mcp: {peer} disconnected");
        (self.emit)(Event::Peer { peer, session, since, connected: false });
    }
}

/// Opens Rig's MCP pipe and serves every connection to it, for as long as Rig runs.
#[cfg(windows)]
pub fn listen(server: Arc<Server>) {
    tauri::async_runtime::spawn(async move {
        let Some(name) = pipe_name() else {
            log::warn!("mcp: Rig couldn't tell which Windows account this is, so Claude apps can't reach it");
            return;
        };
        let mut pipe = match win::create(&name, true) {
            Ok(p) => p,
            Err(e) => {
                log::warn!("mcp: couldn't open Rig's pipe for Claude apps (is another Rig open?): {e}");
                return;
            }
        };
        log::info!("mcp: ready for Claude apps");
        loop {
            if let Err(e) = pipe.connect().await {
                log::warn!("mcp: a connection failed: {e}");
            } else {
                match win::create(&name, false) {
                    Ok(next) => {
                        let connected = std::mem::replace(&mut pipe, next);
                        tokio::spawn(server.clone().connection(connected));
                        continue;
                    }
                    Err(e) => {
                        log::error!("mcp: couldn't keep the pipe open for the next connection: {e}");
                        tokio::spawn(server.clone().connection(pipe));
                        return;
                    }
                }
            }
            match win::create(&name, false) {
                Ok(p) => pipe = p,
                Err(e) => {
                    log::error!("mcp: couldn't open the pipe again: {e}");
                    return;
                }
            }
        }
    });
}

#[cfg(unix)]
pub fn listen(server: Arc<Server>) {
    tauri::async_runtime::spawn(async move {
        let Some(path) = socket_path() else { return };
        let listener = match bind(&path) {
            Ok(l) => l,
            Err(e) => {
                log::warn!("mcp: couldn't open Rig's socket for Claude apps: {e}");
                return;
            }
        };
        log::info!("mcp: ready for Claude apps");
        while let Ok((stream, _)) = listener.accept().await {
            tokio::spawn(server.clone().connection(stream));
        }
    });
}

/// Binds the socket only this account can open, taking over one a Rig that closed left behind.
#[cfg(unix)]
fn bind(path: &Path) -> std::io::Result<tokio::net::UnixListener> {
    use std::os::unix::fs::PermissionsExt;
    if std::os::unix::net::UnixStream::connect(path).is_ok() {
        return Err(std::io::Error::new(std::io::ErrorKind::AddrInUse, "another Rig is serving it"));
    }
    let _ = std::fs::remove_file(path);
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir)?;
    }
    let listener = tokio::net::UnixListener::bind(path)?;
    std::fs::set_permissions(path, std::fs::Permissions::from_mode(0o600))?;
    Ok(listener)
}

#[cfg(windows)]
mod win {
    use tokio::net::windows::named_pipe::{NamedPipeServer, PipeMode, ServerOptions};
    use windows_sys::Win32::Foundation::LocalFree;
    use windows_sys::Win32::Security::Authorization::{ConvertStringSecurityDescriptorToSecurityDescriptorW, SDDL_REVISION_1};
    use windows_sys::Win32::Security::{PSECURITY_DESCRIPTOR, SECURITY_ATTRIBUTES};

    /// One instance of the pipe, open to this Windows account only (protected, so nothing else is inherited).
    pub fn create(name: &str, first: bool) -> std::io::Result<NamedPipeServer> {
        let sid = crate::recorder::current_sid().ok_or_else(|| std::io::Error::other("no account SID"))?;
        let sddl: Vec<u16> = format!("D:P(A;;GA;;;{sid})").encode_utf16().chain(std::iter::once(0)).collect();
        let mut sd: PSECURITY_DESCRIPTOR = std::ptr::null_mut();
        unsafe {
            if ConvertStringSecurityDescriptorToSecurityDescriptorW(sddl.as_ptr(), SDDL_REVISION_1, &mut sd, std::ptr::null_mut()) == 0 {
                return Err(std::io::Error::last_os_error());
            }
            let mut sa = SECURITY_ATTRIBUTES {
                nLength: std::mem::size_of::<SECURITY_ATTRIBUTES>() as u32,
                lpSecurityDescriptor: sd,
                bInheritHandle: 0,
            };
            let pipe = ServerOptions::new()
                .first_pipe_instance(first)
                .reject_remote_clients(true)
                .pipe_mode(PipeMode::Byte)
                .create_with_security_attributes_raw(name, &mut sa as *mut SECURITY_ATTRIBUTES as *mut core::ffi::c_void);
            LocalFree(sd as _);
            pipe
        }
    }
}

// Setting it up in the person's Claude app.

/// What a Claude app runs to reach Rig.
pub fn launch() -> Result<Value, String> {
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    Ok(json!({ "command": exe, "args": ["--mcp"] }))
}

/// Claude Desktop's settings folder.
fn claude_desktop_dir() -> Option<PathBuf> {
    let env = |k: &str| std::env::var_os(k).map(PathBuf::from);
    if cfg!(windows) {
        env("APPDATA").map(|a| a.join("Claude"))
    } else if cfg!(target_os = "macos") {
        env("HOME").map(|h| h.join("Library/Application Support/Claude"))
    } else {
        env("XDG_CONFIG_HOME").or(env("HOME").map(|h| h.join(".config"))).map(|c| c.join("Claude"))
    }
}

/// Claude Desktop's settings with Rig in its MCP servers, or None when Rig is already there as `command`.
/// Every other setting stays as it was.
fn with_rig(config: Option<&str>, command: &str) -> Result<Option<String>, String> {
    let mut v: Value = match config.map(str::trim).filter(|c| !c.is_empty()) {
        Some(c) => serde_json::from_str(c).map_err(|_| "Claude Desktop's settings file isn't valid JSON, so Rig left it alone.".to_string())?,
        None => json!({}),
    };
    let root = v.as_object_mut().ok_or("Claude Desktop's settings file isn't what Rig expected, so Rig left it alone.")?;
    let servers = root.entry("mcpServers").or_insert_with(|| json!({}));
    let servers = servers.as_object_mut().ok_or("Claude Desktop's settings file isn't what Rig expected, so Rig left it alone.")?;
    let rig = json!({ "command": command, "args": ["--mcp"] });
    if servers.get("rig") == Some(&rig) {
        return Ok(None);
    }
    servers.insert("rig".into(), rig);
    serde_json::to_string_pretty(&v).map(Some).map_err(|e| e.to_string())
}

/// Adds Rig to Claude Desktop's MCP servers, after a backup of its settings: "added", "already", or "no-app" when
/// Claude Desktop isn't installed for this account.
pub fn add_to_claude_desktop() -> Result<&'static str, String> {
    let Some(dir) = claude_desktop_dir().filter(|d| d.is_dir()) else { return Ok("no-app") };
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    add_in(&dir, &exe.to_string_lossy())
}

fn add_in(dir: &Path, command: &str) -> Result<&'static str, String> {
    let file = dir.join("claude_desktop_config.json");
    let before = match std::fs::read_to_string(&file) {
        Ok(t) => Some(t),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => None,
        Err(e) => return Err(format!("Rig couldn't read Claude Desktop's settings. {e}")),
    };
    let Some(after) = with_rig(before.as_deref(), command)? else { return Ok("already") };
    let fail = |e: std::io::Error| format!("Rig couldn't change Claude Desktop's settings. {e}");
    if let Some(before) = &before {
        std::fs::write(dir.join("claude_desktop_config.json.rig-backup"), before).map_err(fail)?;
    }
    let tmp = dir.join("claude_desktop_config.json.rig-new");
    std::fs::write(&tmp, after).map_err(fail)?;
    std::fs::rename(&tmp, &file).map_err(fail)?;
    log::info!("mcp: added Rig to Claude Desktop's tools");
    Ok("added")
}

#[cfg(test)]
mod tests {
    use super::*;
    use tokio::io::duplex;

    #[test]
    fn mcp_flag_starts_the_bridge() {
        let a = |v: &[&str]| bridge_args(v.iter().map(|s| s.to_string()));
        assert_eq!(a(&[]), None);
        assert_eq!(a(&["--minimized"]), None);
        assert_eq!(a(&["--mcp"]), Some(None));
        assert_eq!(a(&["--mcp", "--session", "s1"]), Some(Some("s1".into())));
    }

    #[test]
    fn without_rig_requests_get_an_error_and_notifications_nothing() {
        let r = refusal(&json!({ "jsonrpc": "2.0", "id": 3, "method": "tools/list" })).unwrap();
        assert_eq!(r["id"], 3);
        assert!(r["error"]["message"].as_str().unwrap().contains("Open Rig"));
        assert_eq!(refusal(&json!({ "jsonrpc": "2.0", "method": "notifications/initialized" })), None);
        assert_eq!(refusal(&json!({ "jsonrpc": "2.0", "id": 3, "result": {} })), None);
    }

    #[tokio::test]
    async fn the_bridge_says_hello_then_relays_both_ways() {
        let (pipe, rig_end) = duplex(4096);
        let (mut claude_in, bridge_in) = duplex(4096);
        let (bridge_out, claude_out) = duplex(4096);
        let bridge = tokio::spawn(relay(pipe, Some("s1"), bridge_in, bridge_out));

        let (rig_r, mut rig_w) = tokio::io::split(rig_end);
        let mut rig_lines = BufReader::new(rig_r).lines();
        assert_eq!(rig_lines.next_line().await.unwrap().unwrap(), r#"{"session":"s1"}"#);
        claude_in.write_all(b"{\"id\":1,\"method\":\"initialize\"}\n\n").await.unwrap();
        assert_eq!(rig_lines.next_line().await.unwrap().unwrap(), r#"{"id":1,"method":"initialize"}"#);
        rig_w.write_all(b"{\"id\":1,\"result\":{}}\n").await.unwrap();
        let mut out = BufReader::new(claude_out).lines();
        assert_eq!(out.next_line().await.unwrap().unwrap(), r#"{"id":1,"result":{}}"#);

        drop(claude_in);
        bridge.await.unwrap().unwrap();
    }

    #[tokio::test]
    async fn closed_rig_answers_requests_with_open_rig() {
        let (mut claude_in, bridge_in) = duplex(4096);
        let (bridge_out, claude_out) = duplex(4096);
        claude_in.write_all(b"{\"jsonrpc\":\"2.0\",\"id\":0,\"method\":\"initialize\"}\nnot json\n").await.unwrap();
        drop(claude_in);
        refuse_all(bridge_in, bridge_out).await.unwrap();
        let mut out = BufReader::new(claude_out).lines();
        let reply: Value = serde_json::from_str(&out.next_line().await.unwrap().unwrap()).unwrap();
        assert_eq!(reply["id"], 0);
        assert_eq!(out.next_line().await.unwrap(), None);
    }

    fn recording() -> (Arc<Server>, Arc<Mutex<Vec<Event>>>) {
        let seen = Arc::new(Mutex::new(vec![]));
        let s = seen.clone();
        (Server::new(move |e| s.lock().unwrap().push(e), || {}), seen)
    }

    async fn until(seen: &Mutex<Vec<Event>>, n: usize) {
        let wait = async {
            while seen.lock().unwrap().len() < n {
                tokio::time::sleep(Duration::from_millis(5)).await;
            }
        };
        tokio::time::timeout(Duration::from_secs(5), wait).await.expect("the page heard it");
    }

    #[tokio::test]
    async fn the_page_hears_each_app_and_answers_it() {
        let (server, seen) = recording();
        assert!(server.serve().is_empty());
        let (app, rig) = duplex(4096);
        let conn = tokio::spawn(server.clone().connection(rig));
        let (app_r, mut app_w) = tokio::io::split(app);
        app_w.write_all(b"{\"session\":null}\n{\"id\":1,\"method\":\"tools/list\"}\n").await.unwrap();
        until(&seen, 2).await;
        let events = seen.lock().unwrap().clone();
        let Event::Peer { peer, connected: true, session: None, .. } = &events[0] else { panic!("{events:?}") };
        assert_eq!(events[1], Event::Message { peer: peer.clone(), message: json!({ "id": 1, "method": "tools/list" }) });
        assert_eq!(server.serve().iter().map(|p| p.peer.clone()).collect::<Vec<_>>(), vec![peer.clone()]);

        server.send(peer, &json!({ "id": 1, "result": { "tools": [] } })).unwrap();
        let mut replies = BufReader::new(app_r).lines();
        assert_eq!(replies.next_line().await.unwrap().unwrap(), r#"{"id":1,"result":{"tools":[]}}"#);

        app_w.write_all(b"oops\n").await.unwrap();
        let parse_error: Value = serde_json::from_str(&replies.next_line().await.unwrap().unwrap()).unwrap();
        assert_eq!(parse_error["error"]["code"], -32700);

        drop(app_w);
        drop(replies);
        conn.await.unwrap();
        assert!(matches!(seen.lock().unwrap().last(), Some(Event::Peer { connected: false, .. })));
        assert!(server.serve().is_empty());
        assert!(server.send(peer, &json!({})).is_err());
    }

    #[tokio::test]
    async fn messages_wait_for_the_page_to_listen() {
        let (server, seen) = recording();
        let (app, rig) = duplex(4096);
        tokio::spawn(server.clone().connection(rig));
        let (_app_r, mut app_w) = tokio::io::split(app);
        app_w.write_all(b"{\"session\":\"run-7\"}\n{\"id\":1,\"method\":\"initialize\"}\n").await.unwrap();
        until(&seen, 1).await;
        tokio::time::sleep(Duration::from_millis(20)).await;
        assert_eq!(seen.lock().unwrap().len(), 1, "only the connection, until the page listens");
        let peers = server.serve();
        assert_eq!(peers[0].session.as_deref(), Some("run-7"));
        until(&seen, 2).await;
        assert!(matches!(&seen.lock().unwrap()[1], Event::Message { .. }));
    }

    #[tokio::test]
    async fn opening_rig_again_shows_the_one_thats_open() {
        let shown = Arc::new(AtomicU64::new(0));
        let n = shown.clone();
        let server = Server::new(|e| panic!("not an AI app: {e:?}"), move || { n.fetch_add(1, Ordering::SeqCst); });
        let (second, rig) = duplex(4096);
        tokio::spawn(server.clone().connection(rig));
        assert!(ask_to_show(second).await, "the second one closes");
        assert_eq!(shown.load(Ordering::SeqCst), 1);
        assert!(server.serve().is_empty());
    }

    #[tokio::test(start_paused = true)]
    async fn a_rig_that_doesnt_answer_doesnt_stop_a_new_one() {
        let (second, _stuck) = duplex(4096);
        assert!(!ask_to_show(second).await);
        let (second, older) = duplex(4096);
        drop(older);
        assert!(!ask_to_show(second).await);
    }

    #[tokio::test]
    async fn a_connection_that_doesnt_say_hello_is_closed() {
        let (server, seen) = recording();
        for first in [&b"{\"id\":1,\"method\":\"initialize\"}\n"[..], b"{\"session\":\"../x\"}\n", b"hello\n"] {
            let (mut app, rig) = duplex(4096);
            app.write_all(first).await.unwrap();
            tokio::time::timeout(Duration::from_secs(5), server.clone().connection(rig)).await.expect("closed at once");
        }
        assert!(seen.lock().unwrap().is_empty());
    }

    #[test]
    fn adds_rig_to_claude_desktop_and_keeps_the_rest() {
        let exe = r"C:\Program Files\Rig\Rig.exe";
        let before = r#"{"mcpServers":{"files":{"command":"npx","args":["fs"]}},"globalShortcut":"Ctrl+Space"}"#;
        let after: Value = serde_json::from_str(&with_rig(Some(before), exe).unwrap().unwrap()).unwrap();
        assert_eq!(after["globalShortcut"], "Ctrl+Space");
        assert_eq!(after["mcpServers"]["files"]["command"], "npx");
        assert_eq!(after["mcpServers"]["rig"], json!({ "command": exe, "args": ["--mcp"] }));
        assert_eq!(with_rig(Some(&after.to_string()), exe).unwrap(), None);
        assert!(with_rig(Some(&after.to_string()), r"D:\Rig\Rig.exe").unwrap().is_some(), "a moved Rig is updated");
        assert!(with_rig(None, exe).unwrap().is_some());
        assert!(with_rig(Some("{ not json"), exe).is_err());
        assert!(with_rig(Some(r#"{"mcpServers":[]}"#), exe).is_err());
    }

    #[test]
    fn writes_claude_desktops_settings_with_a_backup() {
        let dir = std::env::temp_dir().join(format!("rig-mcp-test-{}", rand::random::<u32>()));
        std::fs::create_dir_all(&dir).unwrap();
        let file = dir.join("claude_desktop_config.json");
        std::fs::write(&file, r#"{"theme":"dark"}"#).unwrap();
        assert_eq!(add_in(&dir, "/opt/rig").unwrap(), "added");
        assert_eq!(std::fs::read_to_string(dir.join("claude_desktop_config.json.rig-backup")).unwrap(), r#"{"theme":"dark"}"#);
        let now: Value = serde_json::from_str(&std::fs::read_to_string(&file).unwrap()).unwrap();
        assert_eq!(now["theme"], "dark");
        assert_eq!(add_in(&dir, "/opt/rig").unwrap(), "already");
        std::fs::write(&file, "{ broken").unwrap();
        assert!(add_in(&dir, "/opt/rig").is_err());
        assert_eq!(std::fs::read_to_string(&file).unwrap(), "{ broken");
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn the_bridge_reaches_the_app_over_its_socket() {
        let dir = std::env::temp_dir().join(format!("rig-sock-{}", rand::random::<u32>()));
        let path = dir.join("mcp.sock");
        let listener = bind(&path).unwrap();
        assert!(bind(&path).is_err(), "a second Rig doesn't take over the socket");
        let (server, seen) = recording();
        let s = server.clone();
        tokio::spawn(async move {
            while let Ok((stream, _)) = listener.accept().await {
                tokio::spawn(s.clone().connection(stream));
            }
        });
        let (mut claude_in, bridge_in) = duplex(4096);
        let (bridge_out, _claude_out) = duplex(4096);
        let stream = tokio::net::UnixStream::connect(&path).await.unwrap();
        tokio::spawn(relay(stream, None, bridge_in, bridge_out));
        claude_in.write_all(b"{\"id\":1,\"method\":\"ping\"}\n").await.unwrap();
        server.serve();
        until(&seen, 2).await;
        assert!(matches!(&seen.lock().unwrap()[1], Event::Message { message, .. } if message["method"] == "ping"));
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
