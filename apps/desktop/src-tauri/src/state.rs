use std::sync::Mutex;

use dc_core::Workspace;

/// Workspace ouvert dans la fenêtre principale.
#[derive(Default)]
pub struct CurrentWorkspace(Mutex<Option<Workspace>>);

impl CurrentWorkspace {
    pub fn get(&self) -> Option<Workspace> {
        self.0.lock().unwrap().clone()
    }

    pub fn set(&self, w: Option<Workspace>) {
        *self.0.lock().unwrap() = w;
    }

    /// Met à jour la copie si `w` est le workspace courant.
    pub fn refresh(&self, w: &Workspace) {
        let mut cur = self.0.lock().unwrap();
        if cur.as_ref().is_some_and(|c| c.id == w.id) {
            *cur = Some(w.clone());
        }
    }
}
