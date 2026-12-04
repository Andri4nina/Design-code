use std::path::Path;

use serde::Serialize;
use ts_rs::TS;

/// Connexion à l'Extension Host (serveur REH VSCodium), transmise au WebView.
#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[ts(export)]
pub struct ExtHostInfo {
    pub port: u16,
    pub token: String,
    /// Dossier ouvert au format chemin d'URI (`/E:/dossier` sous Windows), absent si aucun.
    pub workspace: Option<String>,
}

/// Chemin d'URI `vscode-remote://…<chemin>` d'un dossier : séparateurs `/`, `/` initial.
pub fn uri_path(path: &Path) -> String {
    let s = path.to_string_lossy().replace('\\', "/");
    if s.starts_with('/') {
        s
    } else {
        format!("/{s}")
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn chemins_d_uri() {
        assert_eq!(uri_path(Path::new(r"E:\Projet\IDE")), "/E:/Projet/IDE");
        assert_eq!(uri_path(Path::new("/home/a/projet")), "/home/a/projet");
    }
}
