# 0010 — Branches, fusion directe et tags SemVer

**Statut** : Acceptée — 3 décembre 2026 (règles du porteur du projet)

## Décision
- Branches : `main` (production), `stage/test` (tests), `stage/dev` (développement), `feat/<nom>` et `fix/<nom>` créées depuis `stage/dev`.
- Développeur seul : **pas de Pull Request**, fusion directe puis push.
- Tag annoté à chaque version : `vX.Y.Z-dev.N` sur `stage/dev`, `vX.Y.Z-rc.N` sur `stage/test`, `vX.Y.Z` sur `main`.
- Conventional Commits. Aucune attribution à un assistant dans les commits.

Détails : [CONTRIBUTING.md](../../CONTRIBUTING.md).
