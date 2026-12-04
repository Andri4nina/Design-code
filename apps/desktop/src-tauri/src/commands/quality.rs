//! Qualité du code du projet ouvert : analyseurs disponibles, analyse, arrêt.

use std::path::Path;

use dc_core::quality::{self, QualityEvent, QualityStatusSnapshot, QualityTarget};
use dc_core::{IpcError, Workspaces, detect};
use tauri::State;
use tauri::ipc::Channel;

use crate::sidecars::quality::{QualityState, StartRequest};
use crate::state::CurrentWorkspace;

/// Analyseurs reconnus dans le dossier courant (lecture seule).
#[tauri::command]
pub fn quality_detect(
    current: State<'_, CurrentWorkspace>,
) -> Result<Vec<QualityTarget>, IpcError> {
    let w = current
        .get()
        .ok_or_else(|| IpcError::new("workspace.none", "aucun dossier ouvert"))?;
    Ok(quality::detect_analyzers(Path::new(&w.path))?)
}

/// Lance tous les analyseurs prêts du dossier (remplace l'analyse en cours).
#[tauri::command]
pub fn quality_run(
    workspaces: State<'_, Workspaces>,
    current: State<'_, CurrentWorkspace>,
    state: State<'_, QualityState>,
    channel: Channel<QualityEvent>,
) -> Result<QualityStatusSnapshot, IpcError> {
    let w = current
        .get()
        .ok_or_else(|| IpcError::new("workspace.none", "aucun dossier ouvert"))?;
    if !w.trusted {
        return Err(IpcError::new(
            "workspace.untrusted",
            "Les analyseurs exécutent la configuration du projet : faites d'abord confiance à ce dossier.",
        ));
    }
    let root = Path::new(&w.path);
    let targets = quality::detect_analyzers(root)?;
    if targets.is_empty() {
        return Err(IpcError::new(
            "quality.none",
            "Aucun analyseur configuré dans ce dossier (ESLint, TypeScript ou cargo clippy).",
        ));
    }
    let package_manager = detect::detect(root)?.package_manager;
    let analyzers: Vec<_> = targets
        .iter()
        .filter(|t| !t.needs_install)
        .map(|t| t.analyzer)
        .collect();
    if analyzers.is_empty() {
        let pm = package_manager
            .map(|p| p.program().trim_end_matches(".cmd"))
            .unwrap_or("npm");
        return Err(IpcError::new(
            "quality.needs_install",
            format!(
                "Dépendances absentes (pas de node_modules) : lancez « {pm} install » dans le terminal, puis relancez l'analyse."
            ),
        ));
    }
    state.start(StartRequest {
        root: root.to_path_buf(),
        analyzers,
        package_manager,
        workspace_db: workspaces.workspace_db_path(&w.id),
        channel,
    })
}

/// Arrête l'analyse en cours.
#[tauri::command]
pub fn quality_stop(state: State<'_, QualityState>) {
    state.stop();
}

/// Reprend le flux de la dernière analyse (après rechargement du WebView).
#[tauri::command]
pub fn quality_attach(
    state: State<'_, QualityState>,
    channel: Channel<QualityEvent>,
) -> Option<QualityStatusSnapshot> {
    state.attach(channel)
}
