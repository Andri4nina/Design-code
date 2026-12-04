//! Commandes exposées au WebView. Aucune logique métier ici : elle vit dans `dc-core`.
//! Toutes les erreurs sont des `IpcError` (`{ code, message }`).

pub mod ai;
pub mod ci;
pub mod preview;
pub mod quality;
pub mod scm;
pub mod tasks;
pub mod tests;
pub mod update;
pub mod visual;

use std::path::Path;

use dc_core::ext_host::{ExtHostInfo, uri_path};
use dc_core::{IpcError, Workspace, Workspaces};
use tauri::State;

use crate::sidecars::ext_host::ExtHostState;
use crate::sidecars::preview::PreviewState;
use crate::sidecars::quality::QualityState;
use crate::sidecars::tests::TestsState;
use crate::state::CurrentWorkspace;

/// Connexion à l'Extension Host et dossier ouvert.
#[tauri::command]
pub async fn ext_host_info(
    state: State<'_, ExtHostState>,
    current: State<'_, CurrentWorkspace>,
) -> Result<ExtHostInfo, IpcError> {
    let conn = state.conn()?;
    Ok(ExtHostInfo {
        port: conn.port,
        token: conn.token,
        workspace: current.get().map(|w| uri_path(Path::new(&w.path))),
    })
}

/// Workspace ouvert dans cette fenêtre.
#[tauri::command]
pub fn workspace_current(current: State<'_, CurrentWorkspace>) -> Option<Workspace> {
    current.get()
}

/// Ouvre un dossier : enregistré dans la base, il devient le workspace courant.
/// Le WebView se recharge ensuite pour reconnecter l'éditeur à ce dossier.
#[tauri::command]
pub fn workspace_open(
    workspaces: State<'_, Workspaces>,
    current: State<'_, CurrentWorkspace>,
    preview: State<'_, PreviewState>,
    tests: State<'_, TestsState>,
    quality: State<'_, QualityState>,
    path: String,
) -> Result<Workspace, IpcError> {
    let w = workspaces.open_folder(Path::new(&path))?;
    preview.stop();
    tests.reset();
    quality.reset();
    log::info!("workspace « {} » ouvert ({})", w.name, w.id);
    current.set(Some(w.clone()));
    Ok(w)
}

/// Ferme le dossier courant (retour à l'écran d'accueil).
#[tauri::command]
pub fn workspace_close(
    current: State<'_, CurrentWorkspace>,
    preview: State<'_, PreviewState>,
    tests: State<'_, TestsState>,
    quality: State<'_, QualityState>,
) {
    preview.stop();
    tests.reset();
    quality.reset();
    current.set(None);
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
