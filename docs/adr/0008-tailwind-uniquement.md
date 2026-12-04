# 0008 — Tailwind CSS uniquement

**Statut** : Acceptée — 3 décembre 2026 (règle du porteur du projet)

## Décision
- Styles exclusivement en classes **Tailwind v4**, dans le site et dans l'IDE.
- Pas de CSS écrit à la main, pas de `style={{}}`.
- Les fichiers CSS ne contiennent que `@import "tailwindcss"` et des jetons `@theme`.

## Conséquences
- ➕ Cohérence et jetons partagés (`ink`, `signal`, `flare`).
- Les styles internes de Monaco et des services VS Code ne sont pas concernés (ils viennent des paquets).
