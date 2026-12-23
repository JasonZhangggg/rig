//! Rig's desktop shell. The screens and all the logic live in TypeScript
//! (packages/core and packages/ui); this side only does what a web page can't:
//! start the elevated helper, keep data on disk, keep the sign-in token and
//! the person's Anthropic key in the keychain, run the person's Claude Code,
//! relay Rig's MCP tools to their Claude app, start with Windows when the
//! person turns that on, keep watching by the clock with the window closed, read the background recorder's log and how far a folder move has come, and install updates.

mod claude;
mod clipboard;
mod downloads;
mod helper;
mod keep_watch;
mod maker_site;
pub mod mcp;
mod progress;
mod recorder;
mod secrets;
mod stop_key;
mod store;

use serde_json::Value;
use std::sync::Arc;
use tauri::{Emitter, Manager, State};
use tauri_plugin_log::{RotationStrategy, Target, TargetKind, TimezoneStrategy};
use tauri_plugin_opener::OpenerExt;

type R<T> = Result<T, String>;

#[tauri::command]
async fn helper_call(helper: State<'_, helper::Helper>, method: String, params: Value) -> R<Value> {
    helper.call(&method, params).await
}

#[tauri::command]
fn kv_get(store: State<'_, store::Store>, key: String) -> R<Option<Value>> { store.get(&key) }

#[tauri::command]
fn kv_set(store: State<'_, store::Store>, key: String, value: Value) -> R<()> { store.set(&key, &value) }

#[tauri::command]
fn history_add(store: State<'_, store::Store>, point: Value) -> R<()> { store.add_history(&point) }

#[tauri::command]
fn history_since(store: State<'_, store::Store>, since: i64) -> R<Vec<Value>> { store.history_since(since) }

#[tauri::command]
fn changes_list(store: State<'_, store::Store>) -> R<Vec<Value>> { store.changes() }

#[tauri::command]
fn change_put(store: State<'_, store::Store>, change: Value) -> R<()> { store.put_change(&change) }

#[tauri::command]
fn token_get() -> R<Option<String>> { secrets::get(secrets::ACCOUNT) }

#[tauri::command]
fn token_set(token: Option<String>) -> R<()> { secrets::set(secrets::ACCOUNT, token.as_deref()) }

/// The person's own Anthropic API key, for running Rig's AI with it.
#[tauri::command]
fn ai_key_get() -> R<Option<String>> { secrets::get(secrets::ANTHROPIC_KEY) }

/// Keeps the key, or removes it when `key` is null.
#[tauri::command]
fn ai_key_set(key: Option<String>) -> R<()> { secrets::set(secrets::ANTHROPIC_KEY, key.as_deref()) }

/// Whether Claude Code is installed on this PC, its version, and whether it's signed in.
#[tauri::command]
async fn claude_code_info() -> R<claude::Info> { claude::info().await }

/// Opens a terminal running Claude Code's own sign-in. Rig reads nothing from it.
#[tauri::command]
fn claude_code_sign_in() -> R<()> { claude::open_sign_in() }

/// Opens a terminal with Anthropic's own Claude Code installer, which runs once the person presses Enter there.
#[tauri::command]
fn claude_code_install() -> R<()> { claude::open_install() }

/// Runs this claude.exe from now on, or finds Claude Code again when `path` is null.
#[tauri::command]
async fn claude_code_choose(path: Option<String>) -> R<()> { claude::choose(path).await }

/// Runs Claude Code headless, sending each line of its output to the page as it comes.
#[tauri::command]
async fn claude_code_run(
    runs: State<'_, claude::Runs>,
    id: String,
    req: claude::RunRequest,
    lines: tauri::ipc::Channel<String>,
) -> R<claude::Done> {
    claude::run(&runs, id, req, |line| {
        let _ = lines.send(line);
    })
    .await
}

/// Stops a run. False when it had already ended.
#[tauri::command]
fn claude_code_cancel(runs: State<'_, claude::Runs>, id: String) -> bool { runs.cancel(&id) }

/// What a Claude app runs to reach Rig's tools: this program with `--mcp`.
#[tauri::command]
fn mcp_launch() -> R<Value> { mcp::launch() }

/// The page listens for the "mcp" event now: sends it the messages that waited, and answers who's connected.
#[tauri::command]
fn mcp_serve(server: State<'_, Arc<mcp::Server>>) -> Vec<mcp::PeerInfo> { server.serve() }

/// A reply or a notification to one connected AI app.
#[tauri::command]
fn mcp_send(server: State<'_, Arc<mcp::Server>>, peer: String, message: Value) -> R<()> { server.send(&peer, &message) }

/// Adds Rig to Claude Desktop's tools, after the person pressed the button.
#[tauri::command]
fn mcp_add_to_claude_desktop() -> R<&'static str> { mcp::add_to_claude_desktop() }

/// Whether the background recorder is installed and running, and how much its log takes.
#[tauri::command]
async fn recorder_status() -> Value {
    tauri::async_runtime::spawn_blocking(|| {
        recorder::status(recorder::data_dir().as_deref(), recorder::service_state(), recorder::current_sid().as_deref())
    })
        .await
        .unwrap_or(Value::Null)
}

/// The recorder's log from a time, or from where the last read stopped.
#[tauri::command]
async fn recorder_read(from: i64, cursor: Option<recorder::Cursor>) -> R<recorder::Page> {
    let Some(dir) = recorder::data_dir() else { return Err("unsupported: the background recorder is a Windows service.".into()) };
    tauri::async_runtime::spawn_blocking(move || recorder::read(&dir.join("logs"), from, cursor, recorder::MAX_RECORDS, recorder::MAX_BYTES))
        .await
        .map_err(|e| e.to_string())
}

/// This account's custom logs, read the same way. Empty when there are none.
#[tauri::command]
async fn recorder_read_custom(from: i64, cursor: Option<recorder::Cursor>) -> R<recorder::Page> {
    let Some(dir) = recorder::data_dir() else { return Err("unsupported: the background recorder is a Windows service.".into()) };
    tauri::async_runtime::spawn_blocking(move || match recorder::custom_dir(&dir, recorder::current_sid().as_deref()) {
        Some((_, folder)) => recorder::read(&folder, from, cursor, recorder::MAX_RECORDS, recorder::MAX_BYTES),
        None => recorder::Page { records: vec![], cursor, more: false },
    })
    .await
    .map_err(|e| e.to_string())
}

/// Approves a script the person chose Approve on. Windows asks for permission, every time.
#[tauri::command]
async fn recorder_approve_script(probe: Value, hash: String) -> R<Value> {
    tauri::async_runtime::spawn_blocking(move || recorder::approve_script(&probe, &hash)).await.map_err(|e| e.to_string())?
}

/// Approves a command that needs admin rights, after the person chose Approve on its card. Windows asks for permission, every time.
#[tauri::command]
async fn command_approve(nonce: String, hash: String) -> R<()> {
    tauri::async_runtime::spawn_blocking(move || recorder::approve_command(&nonce, &hash)).await.map_err(|e| e.to_string())?
}

/// Turns the background recorder on or off. Windows asks for permission.
#[tauri::command]
async fn recorder_set(on: bool) -> R<()> {
    tauri::async_runtime::spawn_blocking(move || recorder::set(on)).await.map_err(|e| e.to_string())?
}

/// Opens the folder that holds Rig's log files.
#[tauri::command]
fn open_logs(app: tauri::AppHandle) -> R<()> {
    let dir = app.path().app_log_dir().map_err(|e| e.to_string())?;
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    app.opener().open_path(dir.to_string_lossy(), None::<&str>).map_err(|e| e.to_string())
}

/// Shows a file Rig downloaded in its folder, selected. It opens nothing: only a file Rig's own record of changes says it
/// downloaded from that address, in the folder Rig keeps downloads in.
#[tauri::command]
fn open_download(app: tauri::AppHandle, store: State<'_, store::Store>, url: String, file: String) -> R<()> {
    let at = downloads::kept(&store.changes()?, &url, &file).ok_or("Rig has no record of that download.")?;
    app.opener().reveal_item_in_dir(at).map_err(|e| e.to_string())
}

/// How far a folder move has come while the helper copies, from the file its worker writes beside the app's own
/// data (src/progress.rs): bytes copied and all it copies, or None when nothing is copying.
#[tauri::command]
fn step_progress(app: tauri::AppHandle) -> Option<Value> {
    let dir = app.path().app_local_data_dir().ok()?;
    progress::read(&dir.join("step-progress")).map(|(done, total)| serde_json::json!({ "done": done, "total": total }))
}

/// Cancel, for the download the helper is busy with. Its worker sees it, stops and keeps nothing.
#[tauri::command]
fn step_cancel(app: tauri::AppHandle) -> R<()> {
    let dir = app.path().app_local_data_dir().map_err(|e| e.to_string())?;
    progress::cancel(&dir).map_err(|e| e.to_string())
}

/// Takes the key that stops Rig from anywhere, while Rig uses an app. Its keys as the page shows them, or None when
/// another program has them. A press comes to the page as "stop-key".
#[tauri::command]
fn stop_key_on(app: tauri::AppHandle, key: State<'_, stop_key::StopKey>) -> Option<&'static str> {
    key.on(move || { let _ = app.emit("stop-key", ()); }).then_some(stop_key::KEYS)
}

/// Gives the key back.
#[tauri::command]
fn stop_key_off(key: State<'_, stop_key::StopKey>) { key.off() }

/// The text on the clipboard, for Paste in Rig's own right-click menu
/// (src/contextmenu.ts). The page can't read the clipboard by itself.
#[tauri::command]
fn clipboard_text() -> Option<String> {
    clipboard::text()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // Started by Windows, the window waits hidden until setup knows whether it shows (keep_watch.rs).
    let with_windows = std::env::args().any(|a| a == keep_watch::WITH_WINDOWS);
    let mut context = tauri::generate_context!();
    if with_windows {
        for w in &mut context.config_mut().app.windows {
            w.visible = false;
        }
    }
    tauri::Builder::default()
        // Rig.log in %LOCALAPPDATA%\app.rig.desktop\logs (Settings > About opens it), plus the terminal under `pnpm desktop`.
        .plugin(
            tauri_plugin_log::Builder::new()
                .targets([
                    Target::new(TargetKind::LogDir { file_name: Some("Rig".into()) }),
                    Target::new(TargetKind::Stdout),
                ])
                .level(log::LevelFilter::Info)
                .max_file_size(2_000_000)
                .rotation_strategy(RotationStrategy::KeepSome(3))
                .timezone_strategy(TimezoneStrategy::UseLocal)
                .build(),
        )
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_autostart::Builder::new().app_name("Rig").arg(keep_watch::WITH_WINDOWS).build())
        .plugin(tauri_plugin_notification::init())
        .setup(move |app| {
            // Only installer builds carry the updater's key and address (the windows-installer
            // action adds them), so a copy run from the code never replaces itself with a release.
            #[cfg(desktop)]
            if app.config().plugins.0.contains_key("updater") {
                app.handle().plugin(tauri_plugin_updater::Builder::new().build())?;
            }
            log::info!("Rig {} starting", app.package_info().version);
            let dir = app.path().app_data_dir()?;
            std::fs::create_dir_all(&dir)?;
            claude::load_choice(&dir);
            app.manage(store::Store::open(&dir.join("rig.db"))?);
            app.manage(helper::Helper::default());
            app.manage(claude::Runs::default());
            app.manage(stop_key::StopKey::default());
            app.manage(keep_watch::KeepWatch::default());
            keep_watch::first_window(app.handle(), with_windows);
            let (handle, again) = (app.handle().clone(), app.handle().clone());
            let server = mcp::Server::new(
                move |e| {
                    let _ = handle.emit("mcp", e);
                },
                move || keep_watch::show(&again),
            );
            mcp::listen(server.clone());
            app.manage(server);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            helper_call, kv_get, kv_set, history_add, history_since, changes_list, change_put, token_get, token_set,
            ai_key_get, ai_key_set, claude_code_info, claude_code_sign_in, claude_code_install, claude_code_choose, claude_code_run, claude_code_cancel,
            mcp_launch, mcp_serve, mcp_send, mcp_add_to_claude_desktop,
            recorder_status, recorder_read, recorder_set, recorder_read_custom, recorder_approve_script, command_approve, open_logs, open_download, clipboard_text, step_progress, step_cancel, stop_key_on, stop_key_off,
            keep_watch::watch_tuck, keep_watch::watch_show, keep_watch::watch_hold, keep_watch::watch_reading,
            maker_site::maker_site_open, maker_site::maker_site_close
        ])
        .run(context)
        .expect("Rig couldn't start");
}
