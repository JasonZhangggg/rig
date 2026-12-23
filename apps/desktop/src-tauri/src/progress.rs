//! How far a folder move or a download has come while the helper runs it. The helper is busy with the move and answers nothing
//! else meanwhile, so its worker writes `done total` (bytes) to a small file in the app's local data folder as it
//! copies, and the app reads it here. It is only a number on a bar: nothing here acts on it.

use std::path::Path;
use std::time::{Duration, SystemTime};

/// A file older than this is left over from a move that stopped, not one under way.
const STALE: Duration = Duration::from_secs(20);

/// `done total` as written by the worker, with done no more than total, or None.
pub fn parse(text: &str) -> Option<(u64, u64)> {
    let mut parts = text.split_whitespace();
    let done: u64 = parts.next()?.parse().ok()?;
    let total: u64 = parts.next()?.parse().ok()?;
    if parts.next().is_some() || total == 0 { return None; }
    Some((done.min(total), total))
}

/// The progress file's numbers, when it's there and fresh.
pub fn read(file: &Path) -> Option<(u64, u64)> {
    let meta = std::fs::metadata(file).ok()?;
    if meta.len() > 64 { return None; }
    let age = SystemTime::now().duration_since(meta.modified().ok()?).unwrap_or_default();
    if age > STALE { return None; }
    parse(&std::fs::read_to_string(file).ok()?)
}

/// The person's Cancel for a download: an empty file its worker looks for twice a second (StepCancel in Download.cs) and
/// deletes. A folder move doesn't look, so nothing stops one half way.
pub fn cancel(dir: &Path) -> std::io::Result<()> {
    std::fs::create_dir_all(dir)?;
    std::fs::write(dir.join("step-cancel"), b"")
}

#[cfg(test)]
mod tests {
    use super::{cancel, parse};

    #[test]
    fn cancel_leaves_the_file_the_download_looks_for_and_can_be_pressed_twice() {
        let dir = std::env::temp_dir().join(format!("rig-cancel-{}", std::process::id()));
        cancel(&dir).unwrap();
        cancel(&dir).unwrap();
        assert!(dir.join("step-cancel").exists());
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn reads_done_and_total_and_nothing_else() {
        assert_eq!(parse("1024 4096"), Some((1024, 4096)));
        assert_eq!(parse("9000 4096"), Some((4096, 4096)));
        assert_eq!(parse("1 0"), None);
        assert_eq!(parse("1 2 3"), None);
        assert_eq!(parse("-1 2"), None);
        assert_eq!(parse(""), None);
    }
}
