//! Secrets kept in the OS keychain (Windows Credential Manager) instead of a
//! file, each under its own entry: the account sign-in token, and the person's
//! own Anthropic API key.

use keyring::Entry;

const SERVICE: &str = "app.rig.desktop";

/// The account sign-in token.
pub const ACCOUNT: &str = "account";
/// The person's Anthropic API key. It goes nowhere but Anthropic, and never into the log.
pub const ANTHROPIC_KEY: &str = "anthropic-api-key";

fn entry(name: &str) -> Result<Entry, String> { Entry::new(SERVICE, name).map_err(|e| e.to_string()) }

pub fn get(name: &str) -> Result<Option<String>, String> {
    match entry(name)?.get_password() {
        Ok(t) => Ok(Some(t)),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(e) => Err(e.to_string()),
    }
}

/// Keeps `value` under `name`, or removes the entry when it's None.
pub fn set(name: &str, value: Option<&str>) -> Result<(), String> {
    let e = entry(name)?;
    match value {
        Some(t) => e.set_password(t).map_err(|e| e.to_string()),
        None => match e.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(err) => Err(err.to_string()),
        },
    }
}
