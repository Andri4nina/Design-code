//! Workspaces : dossiers ouverts dans Design Code.
//!
//! Chaque workspace est enregistré dans la base globale (identifiant UUID v7, chemin canonique,
//! confiance) et possède sa propre base `<data_dir>/workspaces/<id>/workspace.db`.
//! Rien n'est écrit dans le dossier de l'utilisateur.

use std::path::{Path, PathBuf};
use std::sync::Mutex;

use rusqlite::{Connection, OptionalExtension, params};
use serde::Serialize;
use ts_rs::TS;
use uuid::Uuid;

use crate::{CoreError, Result, db};

/// Horodatage ISO 8601 UTC à la milliseconde, calculé par SQLite.
const NOW: &str = "strftime('%Y-%m-%dT%H:%M:%fZ', 'now')";

#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct Workspace {
    pub id: String,
    /// Chemin canonique du dossier.
    pub path: String,
    pub name: String,
    /// Dossier approuvé par l'utilisateur (cf. ADR 0007). Faux par défaut.
    pub trusted: bool,
    /// Dernière ouverture, ISO 8601 UTC.
    pub opened_at: String,
}

/// Registre des workspaces, adossé à la base globale.
pub struct Workspaces {
    conn: Mutex<Connection>,
    data_dir: PathBuf,
}

impl Workspaces {
    /// Ouvre la base globale `<data_dir>/design-code.db`.
    pub fn open(data_dir: impl Into<PathBuf>) -> Result<Self> {
        let data_dir = data_dir.into();
        let conn = db::open(&data_dir.join("design-code.db"), db::GLOBAL)?;
        Ok(Self {
            conn: Mutex::new(conn),
            data_dir,
        })
    }

    /// Enregistre l'ouverture d'un dossier (création au premier passage) et prépare sa base.
    pub fn open_folder(&self, path: &Path) -> Result<Workspace> {
        let canonical = dunce::canonicalize(path)
            .map_err(|e| CoreError::InvalidPath(format!("{} ({e})", path.display())))?;
        if !canonical.is_dir() {
            return Err(CoreError::InvalidPath(format!(
                "{} n'est pas un dossier",
                canonical.display()
            )));
        }
        let path_str = canonical.to_string_lossy().into_owned();
        let name = canonical
            .file_name()
            .map(|n| n.to_string_lossy().into_owned())
            .unwrap_or_else(|| path_str.clone());

        let workspace = {
            let conn = self.conn.lock().unwrap();
            let existing: Option<String> = conn
                .query_row(
                    "SELECT id FROM workspace WHERE path = ?1",
                    [&path_str],
                    |r| r.get(0),
                )
                .optional()?;
            let id = match existing {
                Some(id) => {
                    conn.execute(
                        &format!("UPDATE workspace SET opened_at = {NOW}, name = ?2 WHERE id = ?1"),
                        params![id, name],
                    )?;
                    id
                }
                None => {
                    let id = Uuid::now_v7().to_string();
                    conn.execute(
                        &format!(
                            "INSERT INTO workspace (id, path, name, opened_at) VALUES (?1, ?2, ?3, {NOW})"
                        ),
                        params![id, path_str, name],
                    )?;
                    id
                }
            };
            get(&conn, &id)?
        };

        // Crée (ou met à jour) la base du workspace.
        drop(db::open(
            &self.workspace_db_path(&workspace.id),
            db::WORKSPACE,
        )?);
        Ok(workspace)
    }

    /// Workspaces du plus récent au plus ancien.
    pub fn recent(&self, limit: u32) -> Result<Vec<Workspace>> {
        let conn = self.conn.lock().unwrap();
        let mut stmt = conn.prepare(
            "SELECT id, path, name, trusted, opened_at FROM workspace
             ORDER BY opened_at DESC, id DESC LIMIT ?1",
        )?;
        let rows = stmt.query_map([limit], row_to_workspace)?;
        Ok(rows.collect::<std::result::Result<_, _>>()?)
    }

    /// Dernier workspace ouvert dont le dossier existe encore.
    pub fn last_existing(&self) -> Result<Option<Workspace>> {
        Ok(self
            .recent(50)?
            .into_iter()
            .find(|w| Path::new(&w.path).is_dir()))
    }

    pub fn get(&self, id: &str) -> Result<Workspace> {
        get(&self.conn.lock().unwrap(), id)
    }

    /// Change la confiance accordée à un workspace.
    pub fn set_trust(&self, id: &str, trusted: bool) -> Result<Workspace> {
        let conn = self.conn.lock().unwrap();
        let n = conn.execute(
            "UPDATE workspace SET trusted = ?2 WHERE id = ?1",
            params![id, trusted],
        )?;
        if n == 0 {
            return Err(CoreError::NotFound(format!("workspace {id}")));
        }
        get(&conn, id)
    }

    /// Chemin de la base d'un workspace.
    pub fn workspace_db_path(&self, id: &str) -> PathBuf {
        self.data_dir
            .join("workspaces")
            .join(id)
            .join("workspace.db")
    }

    /// Ouvre la base d'un workspace existant.
    pub fn open_workspace_db(&self, id: &str) -> Result<Connection> {
        self.get(id)?;
        db::open(&self.workspace_db_path(id), db::WORKSPACE)
    }
}

fn get(conn: &Connection, id: &str) -> Result<Workspace> {
    conn.query_row(
        "SELECT id, path, name, trusted, opened_at FROM workspace WHERE id = ?1",
        [id],
        row_to_workspace,
    )
    .optional()?
    .ok_or_else(|| CoreError::NotFound(format!("workspace {id}")))
}

fn row_to_workspace(r: &rusqlite::Row<'_>) -> rusqlite::Result<Workspace> {
    Ok(Workspace {
        id: r.get(0)?,
        path: r.get(1)?,
        name: r.get(2)?,
        trusted: r.get(3)?,
        opened_at: r.get(4)?,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    struct Fixture {
        _data: tempfile::TempDir,
        projects: tempfile::TempDir,
        ws: Workspaces,
    }

    fn fixture() -> Fixture {
        let data = tempfile::tempdir().unwrap();
        let projects = tempfile::tempdir().unwrap();
        let ws = Workspaces::open(data.path()).unwrap();
        Fixture {
            _data: data,
            projects,
            ws,
        }
    }

    fn project(f: &Fixture, name: &str) -> PathBuf {
        let p = f.projects.path().join(name);
        std::fs::create_dir_all(&p).unwrap();
        p
    }

    #[test]
    fn ouvrir_un_dossier_le_cree_non_approuve() {
        let f = fixture();
        let w = f.ws.open_folder(&project(&f, "mon-app")).unwrap();
        assert_eq!(w.name, "mon-app");
        assert!(!w.trusted);
        assert_eq!(Uuid::parse_str(&w.id).unwrap().get_version_num(), 7);
        assert!(w.opened_at.ends_with('Z'));
        assert!(f.ws.workspace_db_path(&w.id).is_file());
        let conn = f.ws.open_workspace_db(&w.id).unwrap();
        assert_eq!(db::version(&conn).unwrap(), db::WORKSPACE.len());
    }

    #[test]
    fn reouvrir_garde_le_meme_identifiant() {
        let f = fixture();
        let p = project(&f, "app");
        let a = f.ws.open_folder(&p).unwrap();
        // Chemin écrit autrement (`.`) : même dossier canonique.
        let b = f.ws.open_folder(&p.join(".")).unwrap();
        assert_eq!(a.id, b.id);
        assert_eq!(f.ws.recent(10).unwrap().len(), 1);
    }

    #[test]
    fn recents_du_plus_recent_au_plus_ancien() {
        let f = fixture();
        let a = f.ws.open_folder(&project(&f, "a")).unwrap();
        std::thread::sleep(std::time::Duration::from_millis(5));
        let b = f.ws.open_folder(&project(&f, "b")).unwrap();
        std::thread::sleep(std::time::Duration::from_millis(5));
        f.ws.open_folder(&project(&f, "a")).unwrap();
        let ids: Vec<_> = f.ws.recent(10).unwrap().into_iter().map(|w| w.id).collect();
        assert_eq!(ids, [a.id.clone(), b.id]);
        assert_eq!(f.ws.recent(1).unwrap().len(), 1);
    }

    #[test]
    fn dernier_workspace_existant() {
        let f = fixture();
        assert!(f.ws.last_existing().unwrap().is_none());
        let a = f.ws.open_folder(&project(&f, "a")).unwrap();
        std::thread::sleep(std::time::Duration::from_millis(5));
        let b_path = project(&f, "b");
        f.ws.open_folder(&b_path).unwrap();
        // « b » est le plus récent mais a été supprimé : on revient à « a ».
        std::fs::remove_dir(&b_path).unwrap();
        assert_eq!(f.ws.last_existing().unwrap().unwrap().id, a.id);
    }

    #[test]
    fn confiance() {
        let f = fixture();
        let w = f.ws.open_folder(&project(&f, "app")).unwrap();
        assert!(f.ws.set_trust(&w.id, true).unwrap().trusted);
        assert!(f.ws.get(&w.id).unwrap().trusted);
        assert!(!f.ws.set_trust(&w.id, false).unwrap().trusted);
        let err = f.ws.set_trust("inconnu", true).unwrap_err();
        assert_eq!(err.code(), "core.not_found");
    }

    #[test]
    fn chemins_invalides() {
        let f = fixture();
        let absent =
            f.ws.open_folder(&f.projects.path().join("absent"))
                .unwrap_err();
        assert_eq!(absent.code(), "fs.invalid_path");
        let fichier = f.projects.path().join("fichier.txt");
        std::fs::write(&fichier, "x").unwrap();
        let err = f.ws.open_folder(&fichier).unwrap_err();
        assert_eq!(err.code(), "fs.invalid_path");
    }

    #[test]
    fn donnees_persistantes() {
        let data = tempfile::tempdir().unwrap();
        let projects = tempfile::tempdir().unwrap();
        let id = {
            let ws = Workspaces::open(data.path()).unwrap();
            let w = ws.open_folder(projects.path()).unwrap();
            ws.set_trust(&w.id, true).unwrap();
            w.id
        };
        let ws = Workspaces::open(data.path()).unwrap();
        let w = ws.get(&id).unwrap();
        assert!(w.trusted);
    }

    #[test]
    fn serialisation_camel_case() {
        let w = Workspace {
            id: "1".into(),
            path: "/p".into(),
            name: "p".into(),
            trusted: false,
            opened_at: "2026-12-03T00:00:00.000Z".into(),
        };
        let v = serde_json::to_value(&w).unwrap();
        assert!(v.get("openedAt").is_some());
    }
}
