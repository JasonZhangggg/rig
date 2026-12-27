//! Setup.log, beside the app's own Rig.log: each step setup took and when, so a setup that stopped can be explained.
//! It holds no names or folders of the person's.

use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};

use crate::sys;

const MAX: u64 = 256 * 1024;

pub struct Log {
    path: PathBuf,
    off: AtomicBool,
}

impl Log {
    pub fn open() -> Self {
        let path = sys::local_app_data().join("app.rig.desktop").join("logs").join("Setup.log");
        if fs::metadata(&path).is_ok_and(|m| m.len() > MAX) {
            let _ = fs::remove_file(&path);
        }
        Log { path, off: AtomicBool::new(false) }
    }

    pub fn line(&self, text: &str) {
        if self.off.load(Ordering::SeqCst) {
            return;
        }
        if let Some(dir) = self.path.parent() {
            let _ = fs::create_dir_all(dir);
        }
        if let Ok(mut f) = OpenOptions::new().create(true).append(true).open(&self.path) {
            let _ = writeln!(f, "{} {text}", sys::clock());
        }
    }

    /// Nothing more is written: the person asked for everything of Rig's to go.
    pub fn stop(&self) {
        self.off.store(true, Ordering::SeqCst);
    }
}
