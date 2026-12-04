//! CI/CD : exécutions GitHub Actions du dépôt ouvert, jeton GitHub, workflow proposé.

use std::path::PathBuf;

use dc_core::IpcError;
use dc_core::ci::{self, CiInfo, CiJob, CiRepo, CiRuns, GeneratedWorkflow};
use tauri::State;

use crate::state::CurrentWorkspace;

/// Dossier ouvert et approuvé (Git lit la configuration du dépôt, qui peut exécuter du code).
fn trusted_root(current: &CurrentWorkspace) -> Result<PathBuf, IpcError> {
    let w = current
        .get()
        .ok_or_else(|| IpcError::new("workspace.none", "aucun dossier ouvert"))?;
    if !w.trusted {
        return Err(IpcError::new(
            "workspace.untrusted",
            "La CI lit le dépôt Git du dossier : faites d'abord confiance à ce dossier.",
        ));
    }
    Ok(PathBuf::from(w.path))
}

async fn blocking<T: Send + 'static>(
    f: impl FnOnce() -> dc_core::Result<T> + Send + 'static,
) -> Result<T, IpcError> {
    tauri::async_runtime::spawn_blocking(f)
        .await
        .map_err(|e| IpcError::new("ci.internal", e.to_string()))?
        .map_err(Into::into)
}

/// Dépôt GitHub du dossier ouvert.
async fn repo(current: &CurrentWorkspace) -> Result<CiRepo, IpcError> {
    let root = trusted_root(current)?;
    blocking(move || ci::info(&root))
        .await?
        .repo
        .ok_or_else(|| {
            IpcError::new(
                "ci.no_repo",
                "Ce dossier n'a pas de remote « origin » sur github.com.",
            )
        })
}

/// Dépôt GitHub du dossier et présence d'un jeton.
#[tauri::command]
pub async fn ci_info(current: State<'_, CurrentWorkspace>) -> Result<CiInfo, IpcError> {
    let root = trusted_root(&current)?;
    blocking(move || ci::info(&root)).await
}

/// Enregistre (ou efface, si vide) le jeton GitHub dans le trousseau du système.
#[tauri::command]
pub async fn ci_set_token(token: String) -> Result<(), IpcError> {
    blocking(move || ci::set_token(&token)).await
}

/// Exécutions récentes (toutes branches, ou `branch`).
#[tauri::command]
pub async fn ci_runs(
    current: State<'_, CurrentWorkspace>,
    branch: Option<String>,
) -> Result<CiRuns, IpcError> {
    let repo = repo(&current).await?;
    Ok(ci::runs(&repo, branch.as_deref()).await?)
}

#[tauri::command]
pub async fn ci_jobs(
    current: State<'_, CurrentWorkspace>,
    run_id: u64,
) -> Result<Vec<CiJob>, IpcError> {
    let repo = repo(&current).await?;
    Ok(ci::jobs(&repo, run_id).await?)
}

/// Relance les jobs en échec d'une exécution.
#[tauri::command]
pub async fn ci_rerun_failed(
    current: State<'_, CurrentWorkspace>,
    run_id: u64,
) -> Result<(), IpcError> {
    let repo = repo(&current).await?;
    Ok(ci::rerun_failed(&repo, run_id).await?)
}

/// Fin du journal d'un job (40 000 caractères au plus).
#[tauri::command]
pub async fn ci_job_log(
    current: State<'_, CurrentWorkspace>,
    job_id: u64,
) -> Result<String, IpcError> {
    let repo = repo(&current).await?;
    Ok(ci::job_log(&repo, job_id, 40_000).await?)
}

/// Workflow GitHub Actions proposé pour le projet (rien n'est écrit).
#[tauri::command]
pub async fn ci_workflow(
    current: State<'_, CurrentWorkspace>,
) -> Result<GeneratedWorkflow, IpcError> {
    let root = trusted_root(&current)?;
    blocking(move || ci::generate_workflow(&root)).await
}
