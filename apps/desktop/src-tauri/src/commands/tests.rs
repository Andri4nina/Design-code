//! Tests du projet ouvert : lanceurs disponibles, exécution, arrêt.

use std::path::Path;

use dc_core::testing::{self, TestEvent, TestRunner, TestStatusSnapshot, TestTarget};
use dc_core::{IpcError, Workspaces, detect};
use tauri::State;
use tauri::ipc::Channel;

use crate::sidecars::tests::{StartRequest, TestsState};
use crate::state::CurrentWorkspace;

/// Lanceurs de tests reconnus dans le dossier courant (lecture seule).
#[tauri::command]
pub fn tests_detect(current: State<'_, CurrentWorkspace>) -> Result<Vec<TestTarget>, IpcError> {
    let w = current
        .get()
        .ok_or_else(|| IpcError::new("workspace.none", "aucun dossier ouvert"))?;
    Ok(testing::detect_runners(Path::new(&w.path))?)
}

/// Lance les tests avec `runner` (remplace l'exécution en cours).
#[tauri::command]
pub fn tests_run(
    workspaces: State<'_, Workspaces>,
    current: State<'_, CurrentWorkspace>,
    tests: State<'_, TestsState>,
    runner: TestRunner,
    channel: Channel<TestEvent>,
) -> Result<TestStatusSnapshot, IpcError> {
    let w = current
        .get()
        .ok_or_else(|| IpcError::new("workspace.none", "aucun dossier ouvert"))?;
    if !w.trusted {
        return Err(IpcError::new(
            "workspace.untrusted",
            "Les tests exécutent le code du projet : faites d'abord confiance à ce dossier.",
        ));
    }
    let root = Path::new(&w.path);
    let target = testing::detect_runners(root)?
        .into_iter()
        .find(|t| t.runner == runner)
        .ok_or_else(|| {
            IpcError::new(
                "tests.unsupported",
                format!("{} n'est pas configuré dans ce dossier.", runner.label()),
            )
        })?;
    let package_manager = detect::detect(root)?.package_manager;
    if target.needs_install {
        let pm = package_manager
            .map(|p| p.program().trim_end_matches(".cmd"))
            .unwrap_or("npm");
        return Err(IpcError::new(
            "tests.needs_install",
            format!(
                "Dépendances absentes (pas de node_modules) : lancez « {pm} install » dans le terminal, puis relancez les tests."
            ),
        ));
    }
    tests.start(StartRequest {
        root,
        runner,
        package_manager,
        workspace_db: workspaces.workspace_db_path(&w.id),
        channel,
    })
}

/// Arrête l'exécution des tests en cours.
#[tauri::command]
pub fn tests_stop(tests: State<'_, TestsState>) {
    tests.stop();
}

/// Reprend le flux de la dernière exécution (après rechargement du WebView).
#[tauri::command]
pub fn tests_attach(
    tests: State<'_, TestsState>,
    channel: Channel<TestEvent>,
) -> Option<TestStatusSnapshot> {
    tests.attach(channel)
}
