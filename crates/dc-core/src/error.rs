use serde::Serialize;
use ts_rs::TS;

/// Échecs d'une commande `git`.
#[derive(Debug, thiserror::Error)]
pub enum GitError {
    #[error("git est introuvable ({0}) ; installez Git et redémarrez Design Code")]
    Unavailable(std::io::Error),
    #[error("ce dossier n'est pas un dépôt Git")]
    NotARepo,
    #[error(
        "le dossier ouvert est dans le dépôt Git {0} : changer de branche modifie tout ce dépôt"
    )]
    Subfolder(String),
    #[error("{0}")]
    Failed(String),
}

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
    #[error("{0}")]
    Invalid(String),
    #[error("git : {0}")]
    Git(GitError),
    /// Éditeur visuel : code stable et message.
    #[error("{1}")]
    Visual(&'static str, String),
    /// Agent IA : code stable (`ai.…`) et message.
    #[error("{1}")]
    Ai(&'static str, String),
    /// CI/CD (GitHub Actions) : code stable (`ci.…`) et message.
    #[error("{1}")]
    Ci(&'static str, String),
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
            CoreError::Invalid(_) => "core.invalid",
            CoreError::Git(GitError::Unavailable(_)) => "git.unavailable",
            CoreError::Git(GitError::NotARepo) => "git.not_repo",
            CoreError::Git(GitError::Subfolder(_)) => "git.subfolder",
            CoreError::Git(GitError::Failed(_)) => "git.failed",
            CoreError::Visual(code, _) | CoreError::Ai(code, _) | CoreError::Ci(code, _) => code,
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
