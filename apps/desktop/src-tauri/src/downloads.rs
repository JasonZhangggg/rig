//! Which file "Open folder" on a finished download may show. The page hands over an address and a place; this goes by
//! Rig's own record of changes and Rig's own downloads folder, so nothing said in a chat can point it anywhere else.

use serde_json::Value;
use std::path::{Component, Path, PathBuf};

/// Where the helper keeps downloads: `folder` in packages/core/src/rules/downloads.json.
const FOLDER: &str = r"C:\Rig\Downloads";

/// Whether one of these changes is a download from this address that was made and not undone.
fn recorded(changes: &[Value], url: &str) -> bool {
    changes.iter().filter(|c| c["status"] == "applied").any(|c| {
        c["applied"].as_array().is_some_and(|steps| {
            steps.iter().any(|s| s["step"]["op"]["name"] == "download" && s["step"]["op"]["url"] == url)
        })
    })
}

/// The file's place under `folder`: one site's folder, then its own name, with nothing that climbs out or opens a stream.
fn under(folder: &str, file: &str, url: &str) -> Option<PathBuf> {
    let host = url.strip_prefix("https://")?.split('/').next()?;
    let rest = file.strip_prefix(folder)?.strip_prefix('\\')?;
    let (site, name) = rest.split_once('\\')?;
    let plain = |s: &str| !s.is_empty() && !s.starts_with('.') && s.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_'));
    if site != host || !plain(site) || !plain(name) { return None; }
    Some(PathBuf::from(file))
}

/// The place to show, or None when Rig has no record of it or it isn't there any more.
pub fn kept(changes: &[Value], url: &str, file: &str) -> Option<PathBuf> {
    if !recorded(changes, url) { return None; }
    let at = under(FOLDER, file, url)?;
    let real = |p: &Path| p.canonicalize().ok();
    let (file, root) = (real(&at)?, real(Path::new(FOLDER))?);
    // A link put in the folder since can't lead out of it.
    if !file.is_file() || !file.starts_with(&root) || file.components().any(|c| c == Component::ParentDir) { return None; }
    Some(at)
}

#[cfg(test)]
mod tests {
    use super::{recorded, under, FOLDER};
    use serde_json::json;

    const URL: &str = "https://download.msi.com/dvr_exe/mb/amd_chipset_am5.zip";

    #[test]
    fn goes_by_the_record_of_a_download_that_was_made() {
        let change = |status: &str, name: &str, url: &str| json!({ "status": status, "applied": [{ "step": { "kind": "native", "op": { "name": name, "url": url } } }] });
        assert!(recorded(&[change("applied", "download", URL)], URL));
        assert!(!recorded(&[change("undone", "download", URL)], URL));
        assert!(!recorded(&[change("applied", "download", "https://download.msi.com/other.zip")], URL));
        assert!(!recorded(&[change("applied", "clearTemp", URL)], URL));
        assert!(!recorded(&[json!({}), json!({ "status": "applied" })], URL));
    }

    #[test]
    fn shows_only_a_file_in_that_sites_own_folder() {
        assert!(under(FOLDER, r"C:\Rig\Downloads\download.msi.com\amd_chipset_am5.zip", URL).is_some());
        for bad in [
            r"C:\Windows\System32\cmd.exe",
            r"C:\Rig\Downloads\amd_chipset_am5.zip",
            r"C:\Rig\Downloads\other.com\amd_chipset_am5.zip",
            r"C:\Rig\Downloads\download.msi.com\..\..\x.exe",
            r"C:\Rig\Downloads\download.msi.com\x.zip:stream",
            r"C:\Rig\DownloadsX\download.msi.com\x.zip",
        ] { assert!(under(FOLDER, bad, URL).is_none(), "{bad}"); }
    }
}
