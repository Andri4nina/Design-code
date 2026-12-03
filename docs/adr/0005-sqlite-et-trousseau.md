# 0005 — SQLite pour les données, trousseau de l'OS pour les secrets

**Statut** : Acceptée — 3 décembre 2026

## Décision
- **SQLite** via `rusqlite` (feature `bundled`), mode WAL, accédé uniquement par Rust.
  - une base globale `<app_data>/design-code.db` ;
  - une base par workspace `<app_data>/workspaces/<id>/workspace.db` (rien n'est écrit dans le dépôt de l'utilisateur sans accord).
- Migrations SQL numérotées embarquées dans le binaire, version suivie par `PRAGMA user_version`.
- Identifiants **UUID v7**, dates ISO 8601 UTC, suppression logique et journal d'événements pour permettre une synchronisation future.
- **Secrets** (jetons SonarQube, GitHub, clés IA) dans le trousseau de l'OS via la crate `keyring`. Jamais en SQLite, jamais dans les logs, jamais transmis au WebView.

## Conséquences
- ➕ Aucune dépendance serveur, sauvegarde simple, testable en mémoire.
- ➖ Le WebView n'accède aux données qu'à travers des commandes Tauri (voulu).
