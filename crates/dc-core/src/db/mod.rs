//! SQLite : ouverture, réglages et migrations (cf. ADR 0005).
//!
//! Les migrations sont des fichiers SQL embarqués, appliqués dans l'ordre ;
//! la version courante est `PRAGMA user_version` (= nombre de migrations appliquées).

use std::path::Path;

use rusqlite::Connection;

use crate::{CoreError, Result};

/// Base globale `<app_data>/design-code.db`.
pub const GLOBAL: &[&str] = &[include_str!("migrations/global/0001_init.sql")];

/// Base d'un workspace `<app_data>/workspaces/<id>/workspace.db`.
pub const WORKSPACE: &[&str] = &[include_str!("migrations/workspace/0001_init.sql")];

/// Ouvre (ou crée) une base, applique les réglages puis les migrations manquantes.
pub fn open(path: &Path, migrations: &[&str]) -> Result<Connection> {
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir)?;
    }
    let conn = Connection::open(path)?;
    conn.pragma_update(None, "journal_mode", "WAL")?;
    setup(conn, migrations)
}

/// Base en mémoire (tests).
pub fn open_in_memory(migrations: &[&str]) -> Result<Connection> {
    setup(Connection::open_in_memory()?, migrations)
}

fn setup(mut conn: Connection, migrations: &[&str]) -> Result<Connection> {
    conn.pragma_update(None, "foreign_keys", "ON")?;
    conn.busy_timeout(std::time::Duration::from_secs(5))?;
    migrate(&mut conn, migrations)?;
    Ok(conn)
}

/// Version du schéma (`PRAGMA user_version`).
pub fn version(conn: &Connection) -> Result<usize> {
    let v: i64 = conn.pragma_query_value(None, "user_version", |row| row.get(0))?;
    Ok(v as usize)
}

fn migrate(conn: &mut Connection, migrations: &[&str]) -> Result<()> {
    let current = version(conn)?;
    if current > migrations.len() {
        return Err(CoreError::Migration(format!(
            "schéma en version {current}, plus récent que cette version de Design Code ({})",
            migrations.len()
        )));
    }
    for (i, sql) in migrations.iter().enumerate().skip(current) {
        let tx = conn.transaction()?;
        tx.execute_batch(sql)
            .map_err(|e| CoreError::Migration(format!("migration {} : {e}", i + 1)))?;
        tx.pragma_update(None, "user_version", (i + 1) as i64)?;
        tx.commit()?;
        log::info!("migration {} appliquée", i + 1);
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tables(conn: &Connection) -> Vec<String> {
        let mut stmt = conn
            .prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")
            .unwrap();
        stmt.query_map([], |r| r.get(0))
            .unwrap()
            .map(|r| r.unwrap())
            .collect()
    }

    #[test]
    fn schema_global() {
        let conn = open_in_memory(GLOBAL).unwrap();
        assert_eq!(version(&conn).unwrap(), GLOBAL.len());
        assert_eq!(tables(&conn), ["setting", "workspace"]);
    }

    #[test]
    fn schema_workspace() {
        let conn = open_in_memory(WORKSPACE).unwrap();
        assert_eq!(version(&conn).unwrap(), WORKSPACE.len());
        assert_eq!(
            tables(&conn),
            ["permission", "run", "task", "task_event", "task_link"]
        );
    }

    #[test]
    fn migrations_idempotentes_et_incrementales() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("sous/dossier/test.db");
        let v1 = ["CREATE TABLE a (x INTEGER);"];
        drop(open(&path, &v1).unwrap());
        // Réouverture : rien n'est rejoué.
        drop(open(&path, &v1).unwrap());
        // Nouvelle migration : seule la seconde s'applique.
        let v2 = ["CREATE TABLE a (x INTEGER);", "CREATE TABLE b (y INTEGER);"];
        let conn = open(&path, &v2).unwrap();
        assert_eq!(version(&conn).unwrap(), 2);
        assert_eq!(tables(&conn), ["a", "b"]);
    }

    #[test]
    fn refuse_un_schema_plus_recent() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("test.db");
        drop(open(&path, &["CREATE TABLE a (x);", "CREATE TABLE b (y);"]).unwrap());
        let err = open(&path, &["CREATE TABLE a (x);"]).unwrap_err();
        assert_eq!(err.code(), "db.migration");
    }

    #[test]
    fn migration_en_erreur_annulee() {
        let mut conn = Connection::open_in_memory().unwrap();
        let err = migrate(&mut conn, &["CREATE TABLE a (x); SYNTAXE INVALIDE;"]).unwrap_err();
        assert_eq!(err.code(), "db.migration");
        assert_eq!(version(&conn).unwrap(), 0);
        assert!(tables(&conn).is_empty());
    }
}
