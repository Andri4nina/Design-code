//! Historique des processus lancés par Design Code dans un workspace (table `run`).
//! La commande est enregistrée telle qu'affichée : jamais de secret dedans.
use rusqlite::{Connection, params};
use serde::Serialize;
use ts_rs::TS;
use uuid::Uuid;

use crate::Result;

const NOW: &str = "strftime('%Y-%m-%dT%H:%M:%fZ', 'now')";

#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct Run {
    pub id: String,
    /// `preview`, `test`, `build`, `script`.
    pub kind: String,
    pub command: String,
    pub started_at: String,
    pub ended_at: Option<String>,
    pub exit_code: Option<i32>,
}

/// Enregistre le début d'une exécution et renvoie son identifiant.
pub fn start(conn: &Connection, kind: &str, command: &str) -> Result<String> {
    let id = Uuid::now_v7().to_string();
    conn.execute(
        &format!("INSERT INTO run (id, kind, command, started_at) VALUES (?1, ?2, ?3, {NOW})"),
        params![id, kind, command],
    )?;
    Ok(id)
}

/// Enregistre la fin d'une exécution (`exit_code` absent si le processus a été tué).
pub fn finish(conn: &Connection, id: &str, exit_code: Option<i32>) -> Result<()> {
    conn.execute(
        &format!(
            "UPDATE run SET ended_at = {NOW}, exit_code = ?2 WHERE id = ?1 AND ended_at IS NULL"
        ),
        params![id, exit_code],
    )?;
    Ok(())
}

/// Dernières exécutions, de la plus récente à la plus ancienne.
pub fn recent(conn: &Connection, limit: u32) -> Result<Vec<Run>> {
    let mut stmt = conn.prepare(
        "SELECT id, kind, command, started_at, ended_at, exit_code FROM run ORDER BY started_at DESC, id DESC LIMIT ?1",
    )?;
    let rows = stmt.query_map([limit], |r| {
        Ok(Run {
            id: r.get(0)?,
            kind: r.get(1)?,
            command: r.get(2)?,
            started_at: r.get(3)?,
            ended_at: r.get(4)?,
            exit_code: r.get(5)?,
        })
    })?;
    Ok(rows.collect::<std::result::Result<_, _>>()?)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db;

    #[test]
    fn debut_et_fin() {
        let conn = db::open_in_memory(db::WORKSPACE).unwrap();
        let id = start(&conn, "preview", "bun run dev").unwrap();
        let r = &recent(&conn, 10).unwrap()[0];
        assert_eq!((r.kind.as_str(), r.ended_at.as_deref()), ("preview", None));
        finish(&conn, &id, Some(0)).unwrap();
        // Une seconde fin n'écrase pas la première.
        finish(&conn, &id, Some(1)).unwrap();
        let r = &recent(&conn, 10).unwrap()[0];
        assert_eq!(r.exit_code, Some(0));
        assert!(r.ended_at.is_some());
    }
}
