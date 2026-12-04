//! Tâches du workspace courant (Kanban). La logique est dans `dc_core::tasks`.
//! La base du workspace est ouverte à chaque appel : simple, et toujours celle du dossier courant.

use std::path::PathBuf;

use dc_core::tasks::{
    NewTask, StartedTask, Task, TaskEvent, TaskLink, TaskLinkKind, TaskPatch, TaskStatus,
};
use dc_core::{IpcError, Tasks, Workspace, Workspaces};
use tauri::State;

use crate::state::CurrentWorkspace;

fn current_workspace(current: &CurrentWorkspace) -> Result<Workspace, IpcError> {
    current
        .get()
        .ok_or_else(|| IpcError::new("workspace.none", "aucun dossier ouvert"))
}

fn open(
    workspaces: &Workspaces,
    current: &CurrentWorkspace,
) -> Result<(Tasks, Workspace), IpcError> {
    let w = current_workspace(current)?;
    Ok((Tasks::new(workspaces.open_workspace_db(&w.id)?), w))
}

#[tauri::command]
pub fn tasks_list(
    workspaces: State<'_, Workspaces>,
    current: State<'_, CurrentWorkspace>,
) -> Result<Vec<Task>, IpcError> {
    Ok(open(&workspaces, &current)?.0.list()?)
}

#[tauri::command]
pub fn task_create(
    workspaces: State<'_, Workspaces>,
    current: State<'_, CurrentWorkspace>,
    task: NewTask,
) -> Result<Task, IpcError> {
    Ok(open(&workspaces, &current)?.0.create(task)?)
}

#[tauri::command]
pub fn task_update(
    workspaces: State<'_, Workspaces>,
    current: State<'_, CurrentWorkspace>,
    id: String,
    patch: TaskPatch,
) -> Result<Task, IpcError> {
    Ok(open(&workspaces, &current)?.0.update(&id, patch)?)
}

#[tauri::command]
pub fn task_move(
    workspaces: State<'_, Workspaces>,
    current: State<'_, CurrentWorkspace>,
    id: String,
    status: TaskStatus,
    index: usize,
) -> Result<Task, IpcError> {
    Ok(open(&workspaces, &current)?.0.move_to(&id, status, index)?)
}

#[tauri::command]
pub fn task_delete(
    workspaces: State<'_, Workspaces>,
    current: State<'_, CurrentWorkspace>,
    id: String,
) -> Result<(), IpcError> {
    Ok(open(&workspaces, &current)?.0.delete(&id)?)
}

#[tauri::command]
pub fn task_link_add(
    workspaces: State<'_, Workspaces>,
    current: State<'_, CurrentWorkspace>,
    task_id: String,
    kind: TaskLinkKind,
    target: String,
) -> Result<TaskLink, IpcError> {
    Ok(open(&workspaces, &current)?
        .0
        .add_link(&task_id, kind, &target)?)
}

#[tauri::command]
pub fn task_link_remove(
    workspaces: State<'_, Workspaces>,
    current: State<'_, CurrentWorkspace>,
    link_id: String,
) -> Result<(), IpcError> {
    Ok(open(&workspaces, &current)?.0.remove_link(&link_id)?)
}

#[tauri::command]
pub fn task_events(
    workspaces: State<'_, Workspaces>,
    current: State<'_, CurrentWorkspace>,
    task_id: String,
) -> Result<Vec<TaskEvent>, IpcError> {
    Ok(open(&workspaces, &current)?.0.events(&task_id)?)
}

/// « Démarrer la tâche » : lance `git` dans le dossier, donc réservé aux dossiers approuvés.
#[tauri::command]
pub async fn task_start(
    workspaces: State<'_, Workspaces>,
    current: State<'_, CurrentWorkspace>,
    id: String,
    allow_parent_repo: Option<bool>,
) -> Result<StartedTask, IpcError> {
    let (mut tasks, w) = open(&workspaces, &current)?;
    if !w.trusted {
        return Err(IpcError::new(
            "workspace.untrusted",
            "Démarrer une tâche exécute Git dans ce dossier : faites-lui d'abord confiance.",
        ));
    }
    let repo = PathBuf::from(&w.path);
    tauri::async_runtime::spawn_blocking(move || {
        tasks.start(&id, &repo, allow_parent_repo.unwrap_or(false))
    })
    .await
    .map_err(|e| IpcError::new("core.internal", e.to_string()))?
    .map_err(Into::into)
}
