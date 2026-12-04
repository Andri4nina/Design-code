//! Contrôle de source (Git) du dossier courant. La logique est dans `dc_core::scm`.
//!
//! Réservé aux dossiers approuvés : Git peut exécuter du code du dépôt (hooks, `core.fsmonitor`,
//! filtres déclarés dans `.git/config`), y compris pour un simple `git status`.

use std::path::PathBuf;

use dc_core::scm::{self, ScmCommit, ScmRev, ScmStatus};
use dc_core::{IpcError, Result as CoreResult};
use tauri::State;

use crate::state::CurrentWorkspace;

fn trusted_root(current: &CurrentWorkspace) -> Result<PathBuf, IpcError> {
    let w = current
        .get()
        .ok_or_else(|| IpcError::new("workspace.none", "aucun dossier ouvert"))?;
    if !w.trusted {
        return Err(IpcError::new(
            "workspace.untrusted",
            "Git peut exécuter du code du dépôt (hooks) : faites d'abord confiance à ce dossier.",
        ));
    }
    Ok(PathBuf::from(w.path))
}

/// Exécute `f` hors du fil principal (Git peut être lent sur un gros dépôt).
async fn blocking<T: Send + 'static>(
    current: &CurrentWorkspace,
    f: impl FnOnce(PathBuf) -> CoreResult<T> + Send + 'static,
) -> Result<T, IpcError> {
    let root = trusted_root(current)?;
    tauri::async_runtime::spawn_blocking(move || f(root))
        .await
        .map_err(|e| IpcError::new("core.internal", e.to_string()))?
        .map_err(Into::into)
}

#[tauri::command]
pub async fn scm_status(current: State<'_, CurrentWorkspace>) -> Result<ScmStatus, IpcError> {
    blocking(&current, |root| scm::status(&root)).await
}

#[tauri::command]
pub async fn scm_stage(
    current: State<'_, CurrentWorkspace>,
    paths: Option<Vec<String>>,
) -> Result<(), IpcError> {
    blocking(&current, move |root| match paths {
        Some(p) => scm::stage(&root, &p),
        None => scm::stage_all(&root),
    })
    .await
}

#[tauri::command]
pub async fn scm_unstage(
    current: State<'_, CurrentWorkspace>,
    paths: Vec<String>,
) -> Result<(), IpcError> {
    blocking(&current, move |root| scm::unstage(&root, &paths)).await
}

/// Annule des modifications non indexées (l'interface demande confirmation avant).
#[tauri::command]
pub async fn scm_discard(
    current: State<'_, CurrentWorkspace>,
    paths: Vec<String>,
) -> Result<(), IpcError> {
    blocking(&current, move |root| scm::discard(&root, &paths)).await
}

#[tauri::command]
pub async fn scm_show(
    current: State<'_, CurrentWorkspace>,
    path: String,
    rev: ScmRev,
) -> Result<Option<String>, IpcError> {
    blocking(&current, move |root| scm::show(&root, &path, rev)).await
}

/// Diff indexé (texte), pour que l'IA propose un message de commit.
#[tauri::command]
pub async fn scm_diff_staged(current: State<'_, CurrentWorkspace>) -> Result<String, IpcError> {
    blocking(&current, |root| scm::diff_staged(&root, 40_000)).await
}

#[tauri::command]
pub async fn scm_commit(
    current: State<'_, CurrentWorkspace>,
    message: String,
) -> Result<ScmCommit, IpcError> {
    blocking(&current, move |root| scm::commit(&root, &message)).await
}

#[tauri::command]
pub async fn scm_log(
    current: State<'_, CurrentWorkspace>,
    limit: Option<u32>,
) -> Result<Vec<ScmCommit>, IpcError> {
    blocking(&current, move |root| scm::log(&root, limit.unwrap_or(30))).await
}

#[tauri::command]
pub async fn scm_branches(current: State<'_, CurrentWorkspace>) -> Result<Vec<String>, IpcError> {
    blocking(&current, |root| scm::branches(&root)).await
}

/// Bascule sur une branche locale (l'interface demande confirmation avant).
#[tauri::command]
pub async fn scm_checkout(
    current: State<'_, CurrentWorkspace>,
    branch: String,
) -> Result<(), IpcError> {
    blocking(&current, move |root| scm::checkout(&root, &branch)).await
}
