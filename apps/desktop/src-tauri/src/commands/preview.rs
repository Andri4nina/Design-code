//! Détection du projet et aperçu web du dossier courant.

use std::path::Path;

use dc_core::detect::{self, ProjectInfo};
use dc_core::preview::{PreviewEvent, PreviewStatus};
use dc_core::{IpcError, Workspaces};
use tauri::State;
use tauri::ipc::Channel;

use crate::sidecars::preview::{PreviewState, StartRequest};
use crate::state::CurrentWorkspace;

/// Type de projet et commande d'aperçu du dossier courant (lecture seule).
#[tauri::command]
pub fn project_detect(current: State<'_, CurrentWorkspace>) -> Result<ProjectInfo, IpcError> {
    let w = current
        .get()
        .ok_or_else(|| IpcError::new("workspace.none", "aucun dossier ouvert"))?;
    Ok(detect::detect(Path::new(&w.path))?)
}

/// Lance le serveur de développement du projet (remplace l'aperçu en cours).
#[tauri::command]
pub fn preview_start(
    workspaces: State<'_, Workspaces>,
    current: State<'_, CurrentWorkspace>,
    preview: State<'_, PreviewState>,
    channel: Channel<PreviewEvent>,
) -> Result<PreviewStatus, IpcError> {
    let w = current
        .get()
        .ok_or_else(|| IpcError::new("workspace.none", "aucun dossier ouvert"))?;
    if !w.trusted {
        return Err(IpcError::new(
            "workspace.untrusted",
            "L'aperçu exécute les scripts du projet : faites d'abord confiance à ce dossier.",
        ));
    }
    let root = Path::new(&w.path);
    let info = detect::detect(root)?;
    if info.needs_install && info.can_preview() {
        let pm = info
            .command
            .as_deref()
            .and_then(|c| c.split(' ').next())
            .unwrap_or("npm");
        return Err(IpcError::new(
            "preview.needs_install",
            format!(
                "Dépendances absentes (pas de node_modules) : lancez « {pm} install » dans le terminal, puis relancez l'aperçu."
            ),
        ));
    }
    preview.start(StartRequest {
        root,
        info: &info,
        workspace_db: workspaces.workspace_db_path(&w.id),
        channel,
    })
}

/// Arrête l'aperçu en cours.
#[tauri::command]
pub fn preview_stop(preview: State<'_, PreviewState>) {
    preview.stop();
}

/// Reprend le flux d'un aperçu déjà lancé (après rechargement du WebView).
#[tauri::command]
pub fn preview_attach(
    preview: State<'_, PreviewState>,
    channel: Channel<PreviewEvent>,
) -> Option<PreviewStatus> {
    preview.attach(channel)
}
