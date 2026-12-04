//! Mise à jour de l'application : types échangés avec le WebView.
//!
//! La vérification, le téléchargement et l'installation sont faits par `tauri-plugin-updater`
//! dans `apps/desktop/src-tauri` : chaque installeur est signé (clé minisign gardée dans les
//! secrets GitHub) et sa signature est vérifiée avec la clé publique inscrite dans l'application
//! avant toute installation.
use serde::Serialize;
use ts_rs::TS;

/// Nouvelle version disponible.
#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct UpdateInfo {
    /// Version installée.
    pub current: String,
    /// Version proposée.
    pub version: String,
    /// Notes de version publiées avec elle.
    pub notes: Option<String>,
    /// Date de publication (RFC 3339).
    pub date: Option<String>,
}

/// Progression de l'installation.
#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[serde(tag = "kind", rename_all = "camelCase")]
#[ts(export)]
pub enum UpdateProgress {
    /// Octets reçus (et taille totale si le serveur la donne).
    Download { received: f64, total: Option<f64> },
    /// Téléchargement terminé et signature vérifiée : l'installation commence.
    Install,
}
