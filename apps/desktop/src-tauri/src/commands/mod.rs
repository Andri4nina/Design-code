//! Commandes exposées au WebView. Aucune logique métier ici : elle vit dans `dc-core`.
//! Toutes les erreurs sont des `IpcError` (`{ code, message }`).

use dc_core::{IpcError, Workspace, Workspaces};
use tauri::State;

use crate::sidecars::ext_host::{ExtHostInfo, ExtHostState};
use crate::state::CurrentWorkspace;

/// Connexion à l'Extension Host (port, jeton, dossier ouvert).
#[tauri::command]
pub async fn ext_host_info(state: State<'_, ExtHostState>) -> Result<ExtHostInfo, IpcError> {
    state.info()
}

/// Workspace ouvert dans cette fenêtre.
#[tauri::command]
pub fn workspace_current(current: State<'_, CurrentWorkspace>) -> Option<Workspace> {
    current.get()
}

/// Workspaces récemment ouverts, du plus récent au plus ancien.
#[tauri::command]
pub fn workspace_recent(
    workspaces: State<'_, Workspaces>,
    limit: Option<u32>,
) -> Result<Vec<Workspace>, IpcError> {
    Ok(workspaces.recent(limit.unwrap_or(20))?)
}

/// Approuve ou retire la confiance d'un workspace (geste explicite de l'utilisateur).
#[tauri::command]
pub fn workspace_set_trust(
    workspaces: State<'_, Workspaces>,
    current: State<'_, CurrentWorkspace>,
    id: String,
    trusted: bool,
) -> Result<Workspace, IpcError> {
    let w = workspaces.set_trust(&id, trusted)?;
    current.refresh(&w);
    Ok(w)
}
