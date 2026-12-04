//! Éditeur visuel : résolution d'un élément de l'aperçu et modification de ses classes.
//!
//! Le texte est lu et écrit par le WebView via le modèle de l'éditeur (comme une saisie au
//! clavier) : les onglets ouverts restent à jour et Ctrl+Z annule. Ces commandes ne font que
//! calculer.
use std::path::Path;

use dc_core::IpcError;
use dc_core::visual::{self, ElementSource, TextEdit, VisualTarget};
use tauri::State;

use crate::state::CurrentWorkspace;

/// Résout la valeur `data-dc-loc` d'un élément dans le dossier ouvert.
#[tauri::command]
pub fn visual_locate(
    current: State<'_, CurrentWorkspace>,
    loc: String,
) -> Result<VisualTarget, IpcError> {
    let w = current
        .get()
        .ok_or_else(|| IpcError::new("workspace.none", "aucun dossier ouvert"))?;
    Ok(visual::locate(Path::new(&w.path), &loc)?)
}

/// Balise et classes de l'élément en `line:column` de `source`.
#[tauri::command]
pub fn visual_inspect(source: String, line: u32, column: u32) -> Result<ElementSource, IpcError> {
    Ok(visual::inspect(&source, line, column)?)
}

/// Modification qui donne `classes` à l'élément (`null` : rien à changer).
#[tauri::command]
pub fn visual_set_classes(
    source: String,
    line: u32,
    column: u32,
    classes: String,
) -> Result<Option<TextEdit>, IpcError> {
    Ok(visual::set_classes(&source, line, column, &classes)?)
}
