//! The maker's own support site in a window inside Rig, for a manual Rig couldn't fetch by itself. Some makers'
//! sites turn automatic requests away, but the person can still browse them. Here they find the manual themselves;
//! when they open or download a PDF from the maker's own domains, Rig hears its address (event "maker-site-pdf" to
//! the main window) and fetches and checks it like a link the person pasted. The page never sees Rig: the window
//! has no capability, so it can't call Rig's commands. Only the maker's domains load in it; any other link opens in
//! the person's own browser.

use serde::Serialize;
use std::sync::Arc;
use tauri::webview::{DownloadEvent, NewWindowResponse};
use tauri::{AppHandle, Emitter, Manager, Url, WebviewUrl, WebviewWindowBuilder};
use tauri_plugin_opener::OpenerExt;

pub const LABEL: &str = "maker-site";
pub const EVENT: &str = "maker-site-pdf";

#[derive(Clone, Serialize)]
pub struct Pdf {
    pub url: String,
}

/// A maker domain as Rig writes them: lower case letters, digits, dots and dashes, with at least one dot.
fn domain_ok(d: &str) -> bool {
    !d.is_empty()
        && d.contains('.')
        && !d.starts_with('.')
        && !d.ends_with('.')
        && d.chars()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '.' || c == '-')
}

/// Whether `url` is plain https on one of `domains` or a subdomain of one, with no user name, password or port.
pub fn on_maker(url: &Url, domains: &[String]) -> bool {
    if url.scheme() != "https"
        || !url.username().is_empty()
        || url.password().is_some()
        || url.port().is_some()
    {
        return false;
    }
    let Some(host) = url.host_str() else {
        return false;
    };
    let host = host.to_ascii_lowercase();
    let host = host.trim_end_matches('.');
    domains
        .iter()
        .any(|d| host == d || host.ends_with(&format!(".{d}")))
}

/// Whether `url` names a PDF file: its path ends in .pdf, whatever the case, before any query.
pub fn names_pdf(url: &Url) -> bool {
    url.path().to_ascii_lowercase().ends_with(".pdf")
}

/// What the window does with a page or file it's asked to load.
#[derive(Debug, PartialEq)]
pub enum Go {
    /// A page on the maker's site: load it here.
    Load,
    /// A PDF on the maker's site: hand its address to Rig instead of loading it.
    Take,
    /// Anywhere else: open it in the person's own browser.
    Outside,
    /// Something that isn't a web page at all, like a script or a file on the PC: nothing.
    Ignore,
}

pub fn route(url: &Url, domains: &[String]) -> Go {
    match url.scheme() {
        "https" if on_maker(url, domains) => {
            if names_pdf(url) {
                Go::Take
            } else {
                Go::Load
            }
        }
        "https" | "http" => Go::Outside,
        // The page's own blank frames and in-memory pages.
        "about" | "blob" | "data" => Go::Load,
        _ => Go::Ignore,
    }
}

fn take(app: &AppHandle, url: &Url) {
    log::info!("Maker site: the person picked {url}");
    let _ = app.emit_to(
        "main",
        EVENT,
        Pdf {
            url: url.to_string(),
        },
    );
}

fn outside(app: &AppHandle, url: &Url) {
    let _ = app.opener().open_url(url.as_str(), None::<&str>);
}

/// Opens `url` in Rig's window for the maker's site, in place of any earlier one. Only `domains` load there.
#[tauri::command]
pub async fn maker_site_open(
    app: AppHandle,
    url: String,
    domains: Vec<String>,
    title: String,
) -> Result<(), String> {
    let domains: Vec<String> = domains
        .into_iter()
        .map(|d| d.trim().to_ascii_lowercase())
        .filter(|d| domain_ok(d))
        .collect();
    if domains.is_empty() {
        return Err("Rig doesn't know this maker's site.".into());
    }
    let start = Url::parse(&url).map_err(|_| "That isn't a web address.".to_string())?;
    if route(&start, &domains) != Go::Load {
        return Err("That page isn't on the maker's site.".into());
    }
    if let Some(old) = app.get_webview_window(LABEL) {
        let _ = old.destroy();
    }
    let domains = Arc::new(domains);
    let (nav_app, nav_domains) = (app.clone(), domains.clone());
    let (new_app, new_domains) = (app.clone(), domains.clone());
    let (dl_app, dl_domains) = (app.clone(), domains.clone());
    let title = if title.trim().is_empty() {
        "Maker's site".to_string()
    } else {
        title
    };
    WebviewWindowBuilder::new(&app, LABEL, WebviewUrl::External(start))
        .title(title)
        .inner_size(1100.0, 820.0)
        .on_navigation(move |u| match route(u, &nav_domains) {
            Go::Load => true,
            Go::Take => {
                take(&nav_app, u);
                false
            }
            Go::Outside => {
                outside(&nav_app, u);
                false
            }
            Go::Ignore => false,
        })
        // Links that open a new tab: a page on the maker's site loads in this window instead.
        .on_new_window(move |u, _| {
            match route(&u, &new_domains) {
                Go::Load => {
                    if let Some(w) = new_app.get_webview_window(LABEL) {
                        let _ = w.navigate(u);
                    }
                }
                Go::Take => take(&new_app, &u),
                Go::Outside => outside(&new_app, &u),
                Go::Ignore => {}
            }
            NewWindowResponse::Deny
        })
        // A file the site sends as a download: Rig takes its address from the maker's site, and nothing is saved
        // to the person's Downloads folder.
        .on_download(move |_, event| {
            if let DownloadEvent::Requested { url, .. } = event {
                if on_maker(&url, &dl_domains) {
                    take(&dl_app, &url);
                }
                return false;
            }
            true
        })
        .build()
        .map_err(|e| e.to_string())?;
    Ok(())
}

/// Closes the maker's site window, if it's open.
#[tauri::command]
pub async fn maker_site_close(app: AppHandle) {
    if let Some(w) = app.get_webview_window(LABEL) {
        let _ = w.destroy();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn d() -> Vec<String> {
        vec!["msi.com".into(), "gigabyte.com".into()]
    }
    fn u(s: &str) -> Url {
        Url::parse(s).unwrap()
    }

    #[test]
    fn loads_the_makers_pages_and_their_subdomains() {
        assert_eq!(
            route(
                &u("https://www.msi.com/Motherboard/Z370-A-PRO/support#manual"),
                &d()
            ),
            Go::Load
        );
        assert_eq!(route(&u("https://msi.com/"), &d()), Go::Load);
        assert_eq!(
            route(&u("https://WWW.Gigabyte.com./Search?kw=b650"), &d()),
            Go::Load
        );
    }

    #[test]
    fn takes_a_pdf_on_the_makers_site_instead_of_opening_it() {
        assert_eq!(
            route(
                &u("https://download-2.msi.com/archive/mnu_exe/mb/E7B48v1.0.pdf"),
                &d()
            ),
            Go::Take
        );
        assert_eq!(route(&u("https://download.gigabyte.com/FileList/Manual/mb_manual_b650-gaming-x-ax_e.PDF?v=2"), &d()), Go::Take);
    }

    #[test]
    fn sends_other_sites_to_the_persons_browser() {
        assert_eq!(
            route(&u("https://www.youtube.com/watch?v=1"), &d()),
            Go::Outside
        );
        // A look-alike that only ends in the maker's name isn't the maker.
        assert_eq!(
            route(&u("https://notmsi.com/manual.pdf"), &d()),
            Go::Outside
        );
        assert_eq!(
            route(&u("https://msi.com.evil.example/manual.pdf"), &d()),
            Go::Outside
        );
        // Plain http, a port or a user name isn't the maker's site as Rig trusts it.
        assert_eq!(
            route(&u("http://www.msi.com/manual.pdf"), &d()),
            Go::Outside
        );
        assert_eq!(
            route(&u("https://www.msi.com:8443/manual.pdf"), &d()),
            Go::Outside
        );
        assert_eq!(
            route(&u("https://me@www.msi.com/manual.pdf"), &d()),
            Go::Outside
        );
    }

    #[test]
    fn ignores_what_isnt_a_web_page() {
        assert_eq!(route(&u("file:///C:/Windows/win.ini"), &d()), Go::Ignore);
        assert_eq!(route(&u("javascript:alert(1)"), &d()), Go::Ignore);
        assert_eq!(route(&u("about:blank"), &d()), Go::Load);
    }

    #[test]
    fn keeps_only_plain_domains() {
        assert!(domain_ok("msi.com"));
        assert!(domain_ok("asus.com.cn"));
        assert!(!domain_ok("com"));
        assert!(!domain_ok("*.msi.com"));
        assert!(!domain_ok(".msi.com"));
    }
}
