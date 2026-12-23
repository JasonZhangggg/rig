//! Rig going on with its window closed. Where the person chose Keep watching, closing the window hides it and puts an
//! icon by the clock: Open Rig, Pause readings, Quit Rig. The page stays loaded, so the readings, the alerts and
//! Rig's notifications go on as they do while it's minimised (src/quiet.ts); nothing is read or decided here.
//!
//! The icon is there only while the window isn't. That way its menu always means the same, and Rig is never open with
//! neither a window nor an icon: the icon goes up before the window hides, and one that can't be made leaves the
//! window where it is. Before Windows' taskbar is there (just after signing in) the icon comes up once it is. Opening
//! Rig again always shows the window too (mcp.rs show_running).
//!
//! Which way the person chose is in the store (CHOICE), written by the page (src/closing.ts). It's read here only for
//! a start with Windows, which goes straight to the icon.

use crate::store::Store;
use serde_json::Value;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, Wry};

/// What Windows starts Rig with when Start Rig with Windows is on.
pub const WITH_WINDOWS: &str = "--with-windows";
/// The store's key for what closing the window does: "watch", "quit", or nothing until the person has said.
const CHOICE: &str = "closing";
/// Set just before Rig's own update installs: the installer opens Rig again with the arguments it had, and the person
/// who pressed Update expects its window.
const OPEN_NEXT: &str = "openNext";

const ICON: &str = "keep-watch";
const OPEN: &str = "keep-watch-open";
const PAUSE: &str = "keep-watch-pause";
const QUIT: &str = "keep-watch-quit";

pub struct KeepWatch {
    paused: AtomicBool,
    /// Whether the last readings came in, as the page says.
    reading: AtomicBool,
    /// Quitting would cut off a change being made or pause a recording the app keeps, so the page asks first.
    hold: AtomicBool,
    pause: Mutex<Option<MenuItem<Wry>>>,
}

impl Default for KeepWatch {
    fn default() -> Self {
        Self { paused: false.into(), reading: true.into(), hold: false.into(), pause: Mutex::default() }
    }
}

/// The icon's hover line. It never says Rig is watching while nothing is being read.
fn says(paused: bool, reading: bool) -> &'static str {
    match (paused, reading) {
        (true, _) => "Rig: readings are paused",
        (false, true) => "Rig is watching this PC",
        (false, false) => "Rig can't read this PC's sensors right now",
    }
}

fn pause_words(paused: bool) -> &'static str {
    if paused { "Resume readings" } else { "Pause readings" }
}

/// Whether this start goes straight to the icon: Windows started Rig, and the person chose Keep watching.
fn starts_hidden(with_windows: bool, choice: Option<&Value>, open_next: Option<&Value>) -> bool {
    with_windows && choice.and_then(Value::as_str) == Some("watch") && open_next != Some(&Value::Bool(true))
}

/// Rig's first window, made hidden when Windows started Rig (lib.rs): shown now, or left to the icon.
pub fn first_window(app: &AppHandle, with_windows: bool) {
    let store = app.state::<Store>();
    let read = |key: &str| store.get(key).ok().flatten();
    let hidden = starts_hidden(with_windows, read(CHOICE).as_ref(), read(OPEN_NEXT).as_ref());
    if read(OPEN_NEXT).is_some_and(|v| v != Value::Bool(false)) {
        let _ = store.set(OPEN_NEXT, &Value::Bool(false));
    }
    if !with_windows {
        return;
    }
    if hidden {
        match tuck(app) {
            Ok(()) => return log::info!("start: with Windows, by the clock"),
            Err(e) => log::warn!("start: the icon by the clock couldn't go up, so the window shows: {e}"),
        }
    }
    show(app);
}

/// Hides the window behind the icon.
pub fn tuck(app: &AppHandle) -> tauri::Result<()> {
    if app.tray_by_id(ICON).is_none() {
        put_up(app)?;
    }
    if let Some(icon) = app.tray_by_id(ICON) {
        icon.set_visible(true)?;
    }
    refresh(app);
    if let Some(w) = app.get_webview_window("main") {
        w.hide()?;
        // The page is told it's hidden too, so it stops drawing.
        let _ = AsRef::<tauri::Webview>::as_ref(&w).hide();
        use_less_memory(&w, true);
    }
    Ok(())
}

/// Shows the window, in front, and takes the icon away. Readings the person paused go on: they're what Rig opens for.
pub fn show(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        use_less_memory(&w, false);
        let _ = AsRef::<tauri::Webview>::as_ref(&w).show();
        let _ = w.show();
        if w.is_minimized().unwrap_or(false) {
            let _ = w.unminimize();
        }
        let _ = w.set_focus();
    }
    if let Some(icon) = app.tray_by_id(ICON) {
        let _ = icon.set_visible(false);
    }
    pause(app, false);
}

fn put_up(app: &AppHandle) -> tauri::Result<()> {
    let pause_item = MenuItem::with_id(app, PAUSE, pause_words(false), true, None::<&str>)?;
    let menu = Menu::with_items(app, &[
        &MenuItem::with_id(app, OPEN, "Open Rig", true, None::<&str>)?,
        &pause_item,
        &PredefinedMenuItem::separator(app)?,
        &MenuItem::with_id(app, QUIT, "Quit Rig", true, None::<&str>)?,
    ])?;
    let mut icon = TrayIconBuilder::with_id(ICON)
        .menu(&menu)
        // As other apps by the clock do: a click opens the window, a right-click the menu.
        .show_menu_on_left_click(false)
        .on_menu_event(|app, e| match e.id().as_ref() {
            OPEN => show(app),
            PAUSE => pause(app, !app.state::<KeepWatch>().paused.load(Ordering::SeqCst)),
            QUIT => quit(app),
            _ => {}
        })
        .on_tray_icon_event(|icon, e| {
            if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = e {
                show(icon.app_handle());
            }
        });
    if let Some(i) = app.default_window_icon() {
        icon = icon.icon(i.clone());
    }
    icon.build(app)?;
    *app.state::<KeepWatch>().pause.lock().unwrap() = Some(pause_item);
    Ok(())
}

/// Stops or resumes the readings. The page does it, on "keep-watch-paused".
fn pause(app: &AppHandle, on: bool) {
    if app.state::<KeepWatch>().paused.swap(on, Ordering::SeqCst) == on {
        return;
    }
    log::info!("watch: readings {}", if on { "paused" } else { "resumed" });
    let _ = app.emit("keep-watch-paused", on);
    refresh(app);
}

fn quit(app: &AppHandle) {
    if app.state::<KeepWatch>().hold.load(Ordering::SeqCst) {
        show(app);
        let _ = app.emit("keep-watch-quit", ());
        return;
    }
    log::info!("watch: quit from the icon by the clock");
    app.exit(0);
}

/// The menu and the hover line, as things are now.
fn refresh(app: &AppHandle) {
    let state = app.state::<KeepWatch>();
    let (paused, reading) = (state.paused.load(Ordering::SeqCst), state.reading.load(Ordering::SeqCst));
    let item = state.pause.lock().unwrap().clone();
    if let Some(item) = item {
        let _ = item.set_text(pause_words(paused));
    }
    if let Some(icon) = app.tray_by_id(ICON) {
        let _ = icon.set_tooltip(Some(says(paused, reading)));
    }
}

/// Asks WebView2 to give back what memory it can while nobody sees the page, or to stop doing that. Its scripts go on.
#[cfg(windows)]
fn use_less_memory(w: &tauri::WebviewWindow, on: bool) {
    use webview2_com::Microsoft::Web::WebView2::Win32::{
        ICoreWebView2_19, COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW, COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL,
    };
    use windows_core::Interface;
    let _ = w.with_webview(move |page| unsafe {
        let level = if on { COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW } else { COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL };
        // An older WebView2 doesn't have it, and nothing depends on it.
        if let Ok(p) = page.controller().CoreWebView2().and_then(|c| c.cast::<ICoreWebView2_19>()) {
            let _ = p.SetMemoryUsageTargetLevel(level);
        }
    });
}

#[cfg(not(windows))]
fn use_less_memory(_: &tauri::WebviewWindow, _: bool) {}

/// The page's way to hide the window: the person chose Keep watching, and closed it.
#[tauri::command]
pub async fn watch_tuck(app: AppHandle) -> Result<(), String> { tuck(&app).map_err(|e| e.to_string()) }

/// The page needs the person: shows the window if it's behind the icon. One that shows already is left where it is.
#[tauri::command]
pub async fn watch_show(app: AppHandle) {
    if app.get_webview_window("main").is_some_and(|w| !w.is_visible().unwrap_or(true)) {
        show(&app);
    }
}

/// Whether quitting has to ask first.
#[tauri::command]
pub fn watch_hold(state: tauri::State<'_, KeepWatch>, on: bool) { state.hold.store(on, Ordering::SeqCst) }

/// Whether the readings are coming in, for the hover line.
#[tauri::command]
pub async fn watch_reading(app: AppHandle, ok: bool) {
    if app.state::<KeepWatch>().reading.swap(ok, Ordering::SeqCst) != ok {
        refresh(&app);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn only_a_start_with_windows_goes_to_the_icon_and_only_once_chosen() {
        let watch = json!("watch");
        assert!(starts_hidden(true, Some(&watch), None));
        assert!(starts_hidden(true, Some(&watch), Some(&json!(false))));
        assert!(!starts_hidden(false, Some(&watch), None), "the person opened Rig");
        assert!(!starts_hidden(true, None, None), "nobody was asked yet");
        assert!(!starts_hidden(true, Some(&json!("quit")), None));
        assert!(!starts_hidden(true, Some(&watch), Some(&json!(true))), "Rig's own update opens its window again");
    }

    #[test]
    fn the_icon_never_says_its_watching_while_it_isnt() {
        assert_eq!(says(false, true), "Rig is watching this PC");
        for (paused, reading) in [(true, true), (true, false), (false, false)] {
            assert!(!says(paused, reading).contains("is watching"));
        }
        assert_eq!((pause_words(false), pause_words(true)), ("Pause readings", "Resume readings"));
    }
}
