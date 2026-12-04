//! Clés API dans le trousseau du système (Gestionnaire d'identification Windows, Trousseau macOS,
//! Secret Service sous Linux). Jamais en base, jamais dans les journaux, jamais envoyées au WebView.
use keyring::Entry;
use serde::{Deserialize, Serialize};

use crate::{CoreError, Result};

const SERVICE: &str = "design-code";

/// Secret d'un fournisseur. Pour « OpenAI-compatible », l'adresse est rangée avec la clé :
/// la clé n'est envoyée qu'à l'adresse pour laquelle elle a été saisie.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Secret {
    #[serde(default)]
    pub key: Option<String>,
    #[serde(default)]
    pub base_url: Option<String>,
}

fn entry(provider: &str) -> Result<Entry> {
    account_entry(&format!("ai:{provider}"))
}

fn account_entry(account: &str) -> Result<Entry> {
    Entry::new(SERVICE, account).map_err(keyring_error)
}

/// Jeton brut rangé sous `account` (ex. `ci:github`), `None` s'il n'y en a pas.
pub fn get_token(account: &str) -> Result<Option<String>> {
    match account_entry(account)?.get_password() {
        Ok(raw) => Ok(Some(raw).filter(|t| !t.is_empty())),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(e) => Err(keyring_error(e)),
    }
}

/// Enregistre (ou efface, si vide) le jeton rangé sous `account`.
pub fn set_token(account: &str, token: &str) -> Result<()> {
    let e = account_entry(account)?;
    if token.trim().is_empty() {
        return match e.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(err) => Err(keyring_error(err)),
        };
    }
    e.set_password(token.trim()).map_err(keyring_error)
}

fn keyring_error(e: keyring::Error) -> CoreError {
    CoreError::Invalid(format!("trousseau du système indisponible : {e}"))
}

/// Secret enregistré pour `provider`, `None` s'il n'y en a pas.
pub fn get(provider: &str) -> Result<Option<Secret>> {
    match entry(provider)?.get_password() {
        Ok(raw) => Ok(serde_json::from_str(&raw).ok()),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(e) => Err(keyring_error(e)),
    }
}

/// Enregistre (ou efface, si `secret` est vide) le secret de `provider`.
pub fn set(provider: &str, secret: &Secret) -> Result<()> {
    let e = entry(provider)?;
    let empty = secret.key.as_deref().is_none_or(str::is_empty)
        && secret.base_url.as_deref().is_none_or(str::is_empty);
    if empty {
        return match e.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(err) => Err(keyring_error(err)),
        };
    }
    let raw = serde_json::to_string(secret).map_err(|e| CoreError::Invalid(e.to_string()))?;
    e.set_password(&raw).map_err(keyring_error)
}
