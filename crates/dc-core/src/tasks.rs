//! Tâches d'un workspace : tableau Kanban, liens (fichiers, dossiers, branches) et journal.
//!
//! Tout vit dans `workspace.db` (tables `task`, `task_link`, `task_event`). Chaque modification
//! écrit un événement dans la même transaction : le journal sert d'historique et de base à
//! une synchronisation future.
use std::path::Path;

use rusqlite::{Connection, OptionalExtension, Transaction, params};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use ts_rs::TS;
use uuid::Uuid;

use crate::error::GitError;
use crate::{CoreError, Result, git};

const NOW: &str = "strftime('%Y-%m-%dT%H:%M:%fZ', 'now')";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "lowercase")]
#[ts(export)]
pub enum TaskStatus {
    Todo,
    Doing,
    Review,
    Done,
}

impl TaskStatus {
    pub fn as_str(self) -> &'static str {
        match self {
            TaskStatus::Todo => "todo",
            TaskStatus::Doing => "doing",
            TaskStatus::Review => "review",
            TaskStatus::Done => "done",
        }
    }

    fn parse(s: &str) -> rusqlite::Result<Self> {
        Ok(match s {
            "todo" => TaskStatus::Todo,
            "doing" => TaskStatus::Doing,
            "review" => TaskStatus::Review,
            "done" => TaskStatus::Done,
            other => {
                return Err(rusqlite::Error::InvalidColumnType(
                    0,
                    format!("statut inconnu {other}"),
                    rusqlite::types::Type::Text,
                ));
            }
        })
    }
}

/// Types de liens gérés par l'interface aujourd'hui (le schéma en prévoit d'autres).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "lowercase")]
#[ts(export)]
pub enum TaskLinkKind {
    /// Chemin relatif à la racine du workspace, séparateur `/`.
    File,
    Folder,
    /// Nom de branche Git.
    Branch,
}

impl TaskLinkKind {
    fn as_str(self) -> &'static str {
        match self {
            TaskLinkKind::File => "file",
            TaskLinkKind::Folder => "folder",
            TaskLinkKind::Branch => "branch",
        }
    }

    fn parse(s: &str) -> Option<Self> {
        match s {
            "file" => Some(TaskLinkKind::File),
            "folder" => Some(TaskLinkKind::Folder),
            "branch" => Some(TaskLinkKind::Branch),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct TaskLink {
    pub id: String,
    pub task_id: String,
    pub kind: TaskLinkKind,
    pub target: String,
    pub created_at: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct Task {
    pub id: String,
    pub title: String,
    pub body: String,
    pub status: TaskStatus,
    pub priority: i32,
    /// Ordre dans la colonne (croissant).
    pub position: f64,
    pub created_at: String,
    pub updated_at: String,
    pub links: Vec<TaskLink>,
}

#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct TaskEvent {
    pub id: String,
    pub task_id: String,
    /// `created`, `updated`, `status_changed`, `linked`, `unlinked`, `started`, `deleted`.
    #[serde(rename = "type")]
    #[ts(rename = "type")]
    pub kind: String,
    pub payload: Value,
    pub at: String,
}

#[derive(Debug, Clone, Default, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct NewTask {
    pub title: String,
    #[ts(optional)]
    pub body: Option<String>,
    #[ts(optional)]
    pub status: Option<TaskStatus>,
}

#[derive(Debug, Clone, Default, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct TaskPatch {
    #[ts(optional)]
    pub title: Option<String>,
    #[ts(optional)]
    pub body: Option<String>,
    #[ts(optional)]
    pub priority: Option<i32>,
}

/// Résultat de « Démarrer la tâche ».
#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct StartedTask {
    pub task: Task,
    pub branch: String,
    /// La branche vient d'être créée (sinon elle existait et on y est revenu).
    pub created: bool,
}

/// Tâches d'un workspace (connexion à sa `workspace.db`).
pub struct Tasks {
    conn: Connection,
}

impl Tasks {
    pub fn new(conn: Connection) -> Self {
        Self { conn }
    }

    /// Tâches non supprimées, par colonne puis position.
    pub fn list(&self) -> Result<Vec<Task>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, title, body, status, priority, position, created_at, updated_at
             FROM task WHERE deleted_at IS NULL
             ORDER BY CASE status WHEN 'todo' THEN 0 WHEN 'doing' THEN 1 WHEN 'review' THEN 2 ELSE 3 END,
                      position, id",
        )?;
        let mut tasks: Vec<Task> = stmt
            .query_map([], row_to_task)?
            .collect::<std::result::Result<_, _>>()?;
        let mut links = self.conn.prepare(
            "SELECT l.id, l.task_id, l.kind, l.target, l.created_at FROM task_link l
             JOIN task t ON t.id = l.task_id WHERE t.deleted_at IS NULL ORDER BY l.created_at, l.id",
        )?;
        for link in links.query_map([], row_to_link)? {
            if let Some(link) = link?
                && let Some(t) = tasks.iter_mut().find(|t| t.id == link.task_id)
            {
                t.links.push(link);
            }
        }
        Ok(tasks)
    }

    pub fn get(&self, id: &str) -> Result<Task> {
        get(&self.conn, id)
    }

    pub fn create(&mut self, new: NewTask) -> Result<Task> {
        let title = clean_title(&new.title)?;
        let status = new.status.unwrap_or(TaskStatus::Todo);
        let id = Uuid::now_v7().to_string();
        let tx = self.conn.transaction()?;
        let position = end_position(&tx, status, None)?;
        tx.execute(
            &format!(
                "INSERT INTO task (id, title, body, status, position, created_at, updated_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, {NOW}, {NOW})"
            ),
            params![
                id,
                title,
                new.body.unwrap_or_default(),
                status.as_str(),
                position
            ],
        )?;
        event(
            &tx,
            &id,
            "created",
            json!({ "title": title, "status": status }),
        )?;
        tx.commit()?;
        self.get(&id)
    }

    pub fn update(&mut self, id: &str, patch: TaskPatch) -> Result<Task> {
        let before = self.get(id)?;
        let title = patch.title.as_deref().map(clean_title).transpose()?;
        let tx = self.conn.transaction()?;
        let mut changed = serde_json::Map::new();
        if let Some(t) = title.filter(|t| *t != before.title) {
            tx.execute("UPDATE task SET title = ?2 WHERE id = ?1", params![id, t])?;
            changed.insert("title".into(), json!(t));
        }
        if let Some(b) = patch.body.filter(|b| *b != before.body) {
            tx.execute("UPDATE task SET body = ?2 WHERE id = ?1", params![id, b])?;
            changed.insert("body".into(), json!(true));
        }
        if let Some(p) = patch.priority.filter(|p| *p != before.priority) {
            tx.execute(
                "UPDATE task SET priority = ?2 WHERE id = ?1",
                params![id, p],
            )?;
            changed.insert("priority".into(), json!(p));
        }
        if !changed.is_empty() {
            touch(&tx, id)?;
            event(&tx, id, "updated", Value::Object(changed))?;
        }
        tx.commit()?;
        self.get(id)
    }

    /// Place la tâche dans `status`, à l'indice `index` de la colonne (sans compter la tâche elle-même).
    pub fn move_to(&mut self, id: &str, status: TaskStatus, index: usize) -> Result<Task> {
        let before = self.get(id)?;
        let tx = self.conn.transaction()?;
        let position = end_position(&tx, status, Some((id, index)))?;
        tx.execute(
            "UPDATE task SET status = ?2, position = ?3 WHERE id = ?1",
            params![id, status.as_str(), position],
        )?;
        if before.status != status {
            touch(&tx, id)?;
            event(
                &tx,
                id,
                "status_changed",
                json!({ "from": before.status, "to": status }),
            )?;
        }
        tx.commit()?;
        self.get(id)
    }

    /// Suppression logique (la ligne reste pour l'historique).
    pub fn delete(&mut self, id: &str) -> Result<()> {
        self.get(id)?;
        let tx = self.conn.transaction()?;
        tx.execute(
            &format!("UPDATE task SET deleted_at = {NOW}, updated_at = {NOW} WHERE id = ?1"),
            [id],
        )?;
        event(&tx, id, "deleted", json!({}))?;
        tx.commit()?;
        Ok(())
    }

    /// Ajoute un lien (sans doublon : un lien identique existant est renvoyé tel quel).
    pub fn add_link(
        &mut self,
        task_id: &str,
        kind: TaskLinkKind,
        target: &str,
    ) -> Result<TaskLink> {
        self.get(task_id)?;
        let target = target.trim();
        if target.is_empty() {
            return Err(CoreError::Invalid("cible du lien vide".into()));
        }
        let tx = self.conn.transaction()?;
        let link = add_link(&tx, task_id, kind, target)?;
        tx.commit()?;
        Ok(link)
    }

    pub fn remove_link(&mut self, link_id: &str) -> Result<()> {
        let tx = self.conn.transaction()?;
        let link = tx
            .query_row(
                "SELECT id, task_id, kind, target, created_at FROM task_link WHERE id = ?1",
                [link_id],
                row_to_link,
            )
            .optional()?
            .flatten()
            .ok_or_else(|| CoreError::NotFound(format!("lien {link_id}")))?;
        tx.execute("DELETE FROM task_link WHERE id = ?1", [link_id])?;
        touch(&tx, &link.task_id)?;
        event(
            &tx,
            &link.task_id,
            "unlinked",
            json!({ "kind": link.kind, "target": link.target }),
        )?;
        tx.commit()?;
        Ok(())
    }

    /// Journal d'une tâche, du plus récent au plus ancien.
    pub fn events(&self, task_id: &str) -> Result<Vec<TaskEvent>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, task_id, type, payload, at FROM task_event WHERE task_id = ?1 ORDER BY at DESC, id DESC",
        )?;
        let rows = stmt.query_map([task_id], |r| {
            let payload: String = r.get(3)?;
            Ok(TaskEvent {
                id: r.get(0)?,
                task_id: r.get(1)?,
                kind: r.get(2)?,
                payload: serde_json::from_str(&payload).unwrap_or(Value::Null),
                at: r.get(4)?,
            })
        })?;
        Ok(rows.collect::<std::result::Result<_, _>>()?)
    }

    /// « Démarrer » : bascule le dépôt sur `feat/<titre>` (créée si besoin), lie la branche
    /// à la tâche et la passe « en cours » si elle était « à faire ».
    /// Bascule le dépôt sur la branche de la tâche (créée au besoin) et passe la tâche « En cours ».
    ///
    /// Si `repo` est un sous-dossier d'un dépôt, la branche de **tout** le dépôt change : refusé
    /// (`git.subfolder`) sauf si `allow_parent_repo` (l'utilisateur a confirmé).
    pub fn start(&mut self, id: &str, repo: &Path, allow_parent_repo: bool) -> Result<StartedTask> {
        let task = self.get(id)?;
        if !allow_parent_repo && !git::is_repo_root(repo)? {
            let root = git::repo_root(repo)?;
            return Err(CoreError::Git(GitError::Subfolder(
                root.display().to_string(),
            )));
        }
        let existing = task
            .links
            .iter()
            .find(|l| l.kind == TaskLinkKind::Branch)
            .map(|l| l.target.clone());
        let branch = existing.unwrap_or_else(|| git::branch_for_task(&task.title, &task.id));
        let switched = git::switch_to_branch(repo, &branch)?;

        let tx = self.conn.transaction()?;
        add_link(&tx, id, TaskLinkKind::Branch, &branch)?;
        if task.status == TaskStatus::Todo {
            let position = end_position(&tx, TaskStatus::Doing, Some((id, usize::MAX)))?;
            tx.execute(
                "UPDATE task SET status = 'doing', position = ?2 WHERE id = ?1",
                params![id, position],
            )?;
            event(
                &tx,
                id,
                "status_changed",
                json!({ "from": TaskStatus::Todo, "to": TaskStatus::Doing }),
            )?;
        }
        touch(&tx, id)?;
        event(
            &tx,
            id,
            "started",
            json!({ "branch": branch, "created": switched.created }),
        )?;
        tx.commit()?;
        Ok(StartedTask {
            task: self.get(id)?,
            branch,
            created: switched.created,
        })
    }
}

fn clean_title(title: &str) -> Result<String> {
    let t = title.trim();
    if t.is_empty() {
        return Err(CoreError::Invalid("le titre de la tâche est vide".into()));
    }
    Ok(t.chars().take(200).collect())
}

/// Position pour insérer dans `status` : à la fin, ou à l'indice donné (la tâche `id` étant exclue).
fn end_position(
    tx: &Transaction<'_>,
    status: TaskStatus,
    at: Option<(&str, usize)>,
) -> Result<f64> {
    let exclude = at.map(|(id, _)| id).unwrap_or("");
    let mut stmt = tx.prepare(
        "SELECT position FROM task WHERE status = ?1 AND deleted_at IS NULL AND id <> ?2 ORDER BY position, id",
    )?;
    let column: Vec<f64> = stmt
        .query_map(params![status.as_str(), exclude], |r| r.get(0))?
        .collect::<std::result::Result<_, _>>()?;
    let index = at.map(|(_, i)| i).unwrap_or(usize::MAX).min(column.len());
    Ok(
        match (index.checked_sub(1).map(|i| column[i]), column.get(index)) {
            (None, None) => 1.0,
            (Some(prev), None) => prev + 1.0,
            (None, Some(next)) => next - 1.0,
            (Some(prev), Some(next)) => (prev + next) / 2.0,
        },
    )
}

fn add_link(
    tx: &Transaction<'_>,
    task_id: &str,
    kind: TaskLinkKind,
    target: &str,
) -> Result<TaskLink> {
    let existing = tx
        .query_row(
            "SELECT id, task_id, kind, target, created_at FROM task_link WHERE task_id = ?1 AND kind = ?2 AND target = ?3",
            params![task_id, kind.as_str(), target],
            row_to_link,
        )
        .optional()?
        .flatten();
    if let Some(link) = existing {
        return Ok(link);
    }
    let id = Uuid::now_v7().to_string();
    tx.execute(
        &format!(
            "INSERT INTO task_link (id, task_id, kind, target, created_at) VALUES (?1, ?2, ?3, ?4, {NOW})"
        ),
        params![id, task_id, kind.as_str(), target],
    )?;
    touch(tx, task_id)?;
    event(
        tx,
        task_id,
        "linked",
        json!({ "kind": kind, "target": target }),
    )?;
    Ok(tx
        .query_row(
            "SELECT id, task_id, kind, target, created_at FROM task_link WHERE id = ?1",
            [&id],
            row_to_link,
        )?
        .expect("lien de type connu"))
}

fn touch(tx: &Transaction<'_>, id: &str) -> Result<()> {
    tx.execute(
        &format!("UPDATE task SET updated_at = {NOW} WHERE id = ?1"),
        [id],
    )?;
    Ok(())
}

fn event(tx: &Transaction<'_>, task_id: &str, kind: &str, payload: Value) -> Result<()> {
    tx.execute(
        &format!(
            "INSERT INTO task_event (id, task_id, type, payload, at) VALUES (?1, ?2, ?3, ?4, {NOW})"
        ),
        params![
            Uuid::now_v7().to_string(),
            task_id,
            kind,
            payload.to_string()
        ],
    )?;
    Ok(())
}

fn get(conn: &Connection, id: &str) -> Result<Task> {
    let mut task = conn
        .query_row(
            "SELECT id, title, body, status, priority, position, created_at, updated_at
             FROM task WHERE id = ?1 AND deleted_at IS NULL",
            [id],
            row_to_task,
        )
        .optional()?
        .ok_or_else(|| CoreError::NotFound(format!("tâche {id}")))?;
    let mut stmt = conn.prepare(
        "SELECT id, task_id, kind, target, created_at FROM task_link WHERE task_id = ?1 ORDER BY created_at, id",
    )?;
    for link in stmt.query_map([id], row_to_link)? {
        if let Some(link) = link? {
            task.links.push(link);
        }
    }
    Ok(task)
}

fn row_to_task(r: &rusqlite::Row<'_>) -> rusqlite::Result<Task> {
    let status: String = r.get(3)?;
    Ok(Task {
        id: r.get(0)?,
        title: r.get(1)?,
        body: r.get(2)?,
        status: TaskStatus::parse(&status)?,
        priority: r.get(4)?,
        position: r.get(5)?,
        created_at: r.get(6)?,
        updated_at: r.get(7)?,
        links: Vec::new(),
    })
}

/// `None` pour un type de lien que cette version ne gère pas encore (ignoré, pas d'erreur).
fn row_to_link(r: &rusqlite::Row<'_>) -> rusqlite::Result<Option<TaskLink>> {
    let kind: String = r.get(2)?;
    let Some(kind) = TaskLinkKind::parse(&kind) else {
        return Ok(None);
    };
    Ok(Some(TaskLink {
        id: r.get(0)?,
        task_id: r.get(1)?,
        kind,
        target: r.get(3)?,
        created_at: r.get(4)?,
    }))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db;

    fn tasks() -> Tasks {
        let conn = db::open_in_memory(db::WORKSPACE).unwrap();
        Tasks::new(conn)
    }

    fn new(title: &str) -> NewTask {
        NewTask {
            title: title.into(),
            ..Default::default()
        }
    }

    fn titles(t: &Tasks, status: TaskStatus) -> Vec<String> {
        t.list()
            .unwrap()
            .into_iter()
            .filter(|x| x.status == status)
            .map(|x| x.title)
            .collect()
    }

    #[test]
    fn creer_et_lister() {
        let mut t = tasks();
        let a = t.create(new("  A  ")).unwrap();
        t.create(new("B")).unwrap();
        assert_eq!(a.title, "A");
        assert_eq!(a.status, TaskStatus::Todo);
        assert_eq!(titles(&t, TaskStatus::Todo), ["A", "B"]);
        assert_eq!(t.events(&a.id).unwrap()[0].kind, "created");
        assert_eq!(t.create(new("   ")).unwrap_err().code(), "core.invalid");
    }

    #[test]
    fn deplacer_et_reordonner() {
        let mut t = tasks();
        let a = t.create(new("A")).unwrap();
        let b = t.create(new("B")).unwrap();
        let c = t.create(new("C")).unwrap();
        // C en tête de colonne, puis A entre C et B.
        t.move_to(&c.id, TaskStatus::Todo, 0).unwrap();
        assert_eq!(titles(&t, TaskStatus::Todo), ["C", "A", "B"]);
        t.move_to(&b.id, TaskStatus::Todo, 1).unwrap();
        assert_eq!(titles(&t, TaskStatus::Todo), ["C", "B", "A"]);
        // Changement de colonne journalisé.
        t.move_to(&a.id, TaskStatus::Review, 0).unwrap();
        assert_eq!(titles(&t, TaskStatus::Review), ["A"]);
        let ev = &t.events(&a.id).unwrap()[0];
        assert_eq!(ev.kind, "status_changed");
        assert_eq!(ev.payload, json!({ "from": "todo", "to": "review" }));
    }

    #[test]
    fn modifier_supprimer() {
        let mut t = tasks();
        let a = t.create(new("A")).unwrap();
        let a2 = t
            .update(
                &a.id,
                TaskPatch {
                    title: Some("A2".into()),
                    body: Some("détails".into()),
                    priority: Some(2),
                },
            )
            .unwrap();
        assert_eq!(
            (a2.title.as_str(), a2.body.as_str(), a2.priority),
            ("A2", "détails", 2)
        );
        // Rien ne change : pas d'événement.
        t.update(
            &a.id,
            TaskPatch {
                title: Some("A2".into()),
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(t.events(&a.id).unwrap().len(), 2);
        t.delete(&a.id).unwrap();
        assert!(t.list().unwrap().is_empty());
        assert_eq!(t.get(&a.id).unwrap_err().code(), "core.not_found");
    }

    #[test]
    fn liens_sans_doublon() {
        let mut t = tasks();
        let a = t.create(new("A")).unwrap();
        let l1 = t
            .add_link(&a.id, TaskLinkKind::File, "src/main.rs")
            .unwrap();
        let l2 = t
            .add_link(&a.id, TaskLinkKind::File, "src/main.rs")
            .unwrap();
        assert_eq!(l1.id, l2.id);
        t.add_link(&a.id, TaskLinkKind::Folder, "src").unwrap();
        assert_eq!(t.get(&a.id).unwrap().links.len(), 2);
        t.remove_link(&l1.id).unwrap();
        let links = &t.list().unwrap()[0].links;
        assert_eq!(links.len(), 1);
        assert_eq!(links[0].kind, TaskLinkKind::Folder);
        assert_eq!(t.events(&a.id).unwrap()[0].kind, "unlinked");
    }

    #[test]
    fn demarrer_cree_la_branche() {
        let dir = tempfile::tempdir().unwrap();
        let p = dir.path();
        for args in [
            &["init", "-q", "-b", "main"][..],
            &["config", "user.email", "test@example.invalid"],
            &["config", "user.name", "Test"],
            &["config", "commit.gpgsign", "false"],
            &["commit", "-q", "--allow-empty", "-m", "init"],
        ] {
            let ok = std::process::Command::new("git")
                .arg("-C")
                .arg(p)
                .args(args)
                .status()
                .unwrap();
            assert!(ok.success());
        }
        let mut t = tasks();
        let a = t.create(new("Page d'accueil")).unwrap();
        let s = t.start(&a.id, p, false).unwrap();
        assert_eq!(s.branch, "feat/page-d-accueil");
        assert!(s.created);
        assert_eq!(s.task.status, TaskStatus::Doing);
        assert_eq!(s.task.links[0].kind, TaskLinkKind::Branch);
        assert_eq!(
            git::current_branch(p).unwrap().as_deref(),
            Some("feat/page-d-accueil")
        );
        // Redémarrer : même branche, pas de doublon de lien.
        let s2 = t.start(&a.id, p, false).unwrap();
        assert!(!s2.created);
        assert_eq!(s2.task.links.len(), 1);

        // Depuis un sous-dossier : refusé sans confirmation, rien ne change.
        let sub = p.join("apps");
        std::fs::create_dir_all(&sub).unwrap();
        let b = t.create(new("Autre")).unwrap();
        assert_eq!(
            t.start(&b.id, &sub, false).unwrap_err().code(),
            "git.subfolder"
        );
        assert_eq!(t.get(&b.id).unwrap().status, TaskStatus::Todo);
        let s3 = t.start(&b.id, &sub, true).unwrap();
        assert_eq!(s3.branch, "feat/autre");
        assert_eq!(
            git::current_branch(p).unwrap().as_deref(),
            Some("feat/autre")
        );
    }

    #[test]
    fn demarrer_hors_depot() {
        let dir = tempfile::tempdir().unwrap();
        let mut t = tasks();
        let a = t.create(new("A")).unwrap();
        assert_eq!(
            t.start(&a.id, dir.path(), false).unwrap_err().code(),
            "git.not_repo"
        );
        // Rien n'a changé.
        assert_eq!(t.get(&a.id).unwrap().status, TaskStatus::Todo);
    }
}
