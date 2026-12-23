//! One key that stops Rig from anywhere while it uses an app on this PC, since Rig's own Stop may be behind that app.
//! The page asks for it only while Rig is using an app, and gives it back after, so the keys do what they always do the
//! rest of the time. Windows sends the press here whatever window is in front; all it does is tell the page.

use std::sync::Mutex;
use std::thread::JoinHandle;

/// The keys, as the page shows them.
pub const KEYS: &str = "Ctrl + Shift + Backspace";

/// The thread that holds the key, and its Windows id, for telling it to end.
#[derive(Default)]
pub struct StopKey(Mutex<Option<(u32, JoinHandle<()>)>>);

impl StopKey {
    /// Takes the key. False when another program has it already, or this isn't Windows.
    pub fn on(&self, pressed: impl Fn() + Send + 'static) -> bool {
        self.off();
        match listen(pressed) {
            Some(held) => {
                *self.0.lock().unwrap() = Some(held);
                true
            }
            None => false,
        }
    }

    /// Gives the key back, and waits until Windows has it, so it can be taken again right after.
    pub fn off(&self) {
        let held = self.0.lock().unwrap().take();
        if let Some((id, thread)) = held {
            end(id);
            let _ = thread.join();
        }
    }
}

#[cfg(windows)]
fn listen(pressed: impl Fn() + Send + 'static) -> Option<(u32, JoinHandle<()>)> {
    use std::ptr::null_mut;
    use windows_sys::Win32::System::Threading::GetCurrentThreadId;
    use windows_sys::Win32::UI::Input::KeyboardAndMouse::{RegisterHotKey, UnregisterHotKey, MOD_CONTROL, MOD_NOREPEAT, MOD_SHIFT, VK_BACK};
    use windows_sys::Win32::UI::WindowsAndMessaging::{GetMessageW, PeekMessageW, MSG, PM_NOREMOVE, WM_HOTKEY, WM_USER};

    const ID: i32 = 1;
    let (told, hears) = std::sync::mpsc::channel();
    // A hot key without a window belongs to the thread that took it, which then has to wait for its messages.
    let thread = std::thread::spawn(move || unsafe {
        let mut msg: MSG = std::mem::zeroed();
        // Looking once makes this thread's message queue, so `end` can't come before there is one.
        PeekMessageW(&mut msg, null_mut(), WM_USER, WM_USER, PM_NOREMOVE);
        if RegisterHotKey(null_mut(), ID, MOD_CONTROL | MOD_SHIFT | MOD_NOREPEAT, u32::from(VK_BACK)) == 0 {
            let _ = told.send(None);
            return;
        }
        let _ = told.send(Some(GetCurrentThreadId()));
        // Zero is the end asked for, below zero an error: either way the key goes back.
        while GetMessageW(&mut msg, null_mut(), 0, 0) > 0 {
            if msg.message == WM_HOTKEY {
                pressed();
            }
        }
        UnregisterHotKey(null_mut(), ID);
    });
    match hears.recv().ok().flatten() {
        Some(id) => Some((id, thread)),
        None => {
            let _ = thread.join();
            None
        }
    }
}

#[cfg(windows)]
fn end(thread: u32) {
    use windows_sys::Win32::UI::WindowsAndMessaging::{PostThreadMessageW, WM_QUIT};
    unsafe { PostThreadMessageW(thread, WM_QUIT, 0, 0) };
}

#[cfg(not(windows))]
fn listen(_pressed: impl Fn() + Send + 'static) -> Option<(u32, JoinHandle<()>)> {
    None
}

#[cfg(not(windows))]
fn end(_thread: u32) {}

#[cfg(all(test, windows))]
mod tests {
    use super::StopKey;

    #[test]
    fn takes_the_key_gives_it_back_and_takes_it_again() {
        let key = StopKey::default();
        if !key.on(|| {}) {
            return; // another program on this PC has it
        }
        // Held once: a second holder is refused until it's given back.
        assert!(!StopKey::default().on(|| {}));
        assert!(key.on(|| {}));
        key.off();
        let other = StopKey::default();
        assert!(other.on(|| {}));
        other.off();
    }
}
