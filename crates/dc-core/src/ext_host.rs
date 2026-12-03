use serde::Serialize;
use ts_rs::TS;

/// Connexion à l'Extension Host (serveur REH VSCodium), transmise au WebView.
#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[ts(export)]
pub struct ExtHostInfo {
    pub port: u16,
    pub token: String,
    /// Chemin du dossier de travail au format URI (`/E:/dossier` sous Windows).
    pub workspace: String,
}
