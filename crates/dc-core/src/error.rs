use serde::Serialize;
use ts_rs::TS;

pub type Result<T> = std::result::Result<T, CoreError>;

/// Erreurs du moteur. Chaque variante a un code stable, exposé au WebView.
#[derive(Debug, thiserror::Error)]
pub enum CoreError {
    #[error("introuvable : {0}")]
    NotFound(String),
    #[error("chemin invalide : {0}")]
    InvalidPath(String),
    #[error("base de données : {0}")]
    Db(#[from] rusqlite::Error),
    #[error("entrée/sortie : {0}")]
    Io(#[from] std::io::Error),
    #[error("migration : {0}")]
    Migration(String),
}

impl CoreError {
    /// Code stable (`domaine.cause`), utilisable par l'interface pour choisir un message.
    pub fn code(&self) -> &'static str {
        match self {
            CoreError::NotFound(_) => "core.not_found",
            CoreError::InvalidPath(_) => "fs.invalid_path",
            CoreError::Db(_) => "db.error",
            CoreError::Io(_) => "fs.io",
            CoreError::Migration(_) => "db.migration",
        }
    }
}

/// Forme unique des erreurs renvoyées par les commandes Tauri.
#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[ts(export)]
pub struct IpcError {
    pub code: String,
    pub message: String,
}

impl IpcError {
    pub fn new(code: impl Into<String>, message: impl Into<String>) -> Self {
        Self {
            code: code.into(),
            message: message.into(),
        }
    }
}

impl From<CoreError> for IpcError {
    fn from(e: CoreError) -> Self {
        IpcError::new(e.code(), e.to_string())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ipc_error_garde_le_code_stable() {
        let e: IpcError = CoreError::NotFound("ws".into()).into();
        assert_eq!(e.code, "core.not_found");
        assert_eq!(e.message, "introuvable : ws");
        assert_eq!(
            serde_json::to_value(&e).unwrap(),
            serde_json::json!({ "code": "core.not_found", "message": "introuvable : ws" })
        );
    }
}
