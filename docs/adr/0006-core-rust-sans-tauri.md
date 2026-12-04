# 0006 — Logique métier dans `dc-core`, indépendante de Tauri

**Statut** : Acceptée — 3 décembre 2026 (mise en place en M1)

## Contexte
Le prototype met toute la logique dans `src-tauri`. Avec 15 modules prévus, la logique (workspace, processus, SQLite, permissions, détection) doit être testable sans lancer de fenêtre.

## Décision
- Workspace Cargo à la racine ; crate **`crates/dc-core`** sans dépendance à Tauri.
- `src-tauri` ne contient que le pont : état, commandes (une fonction fine par commande), événements, cycle de vie des sidecars.
- Types exposés au WebView dérivés avec **`ts-rs`** et générés dans `apps/desktop/src/ipc/generated/`.
- Erreurs : un type `CoreError` avec codes stables (`perm.denied`, `fs.not_found`…), sérialisé en `{ code, message, details? }`.

## Conséquences
- ➕ `cargo test` rapide sur toute la logique ; réutilisable par une CLI future.
- ➖ Un peu de code de liaison en plus.
