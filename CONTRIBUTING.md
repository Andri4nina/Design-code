# Contribuer à Design Code

## Branches

| Branche        | Rôle                                   | Déploiement Vercel |
| -------------- | -------------------------------------- | ------------------ |
| `main`         | Branche principale, code validé        | Production         |
| `stage/test`   | Recette / tests avant mise en production | Preview          |
| `stage/dev`    | Intégration du développement en cours  | Preview            |
| `feat/<nom>`   | Nouvelle fonctionnalité                | Preview            |
| `fix/<nom>`    | Correction d'un bug                    | Preview            |

Flux :

```
feat/<nom> ─┐
fix/<nom>  ─┴─► stage/dev ─► stage/test ─► main
```

- Les branches `feat/*` et `fix/*` partent de `stage/dev` et y reviennent par Pull Request.
- `stage/dev` est promue vers `stage/test`, puis `stage/test` vers `main`.
- Un correctif urgent en production peut partir de `main` (`fix/<nom>`) ; il est ensuite reporté sur `stage/dev`.
- Noms en kebab-case : `feat/visual-editor`, `fix/sitemap-url`.

## Versions et tags

Chaque version publiée reçoit un **tag annoté** au format [SemVer](https://semver.org/lang/fr/) :

| Où | Format | Exemple |
| --- | --- | --- |
| `main` (version stable) | `vMAJEUR.MINEUR.CORRECTIF` | `v0.2.0` |
| `stage/test` (pré-version en recette) | `vX.Y.Z-rc.N` | `v0.2.0-rc.1` |
| `stage/dev` (pré-version de développement) | `vX.Y.Z-dev.N` | `v0.2.0-dev.3` |

- `MINEUR` : nouvelle fonctionnalité (`feat/*`) ; `CORRECTIF` : correction (`fix/*`) ; `MAJEUR` reste à `0` jusqu'à la 1.0.
- Créer le tag : `git tag -a v0.2.0 -m "v0.2.0 — résumé"` puis `git push origin v0.2.0`.
- Les tags `v*` sur `main` déclencheront plus tard la publication des installateurs (GitHub Releases).

## Commits

Messages au format [Conventional Commits](https://www.conventionalcommits.org/fr/) : `feat(desktop): …`, `fix(website): …`, `docs: …`.

Seul `main` est indexé par les moteurs de recherche : les previews renvoient `noindex` et un `robots.txt` qui bloque tout.

## Style

- **Tailwind CSS uniquement.** Pas de CSS pur (pas de fichiers `.css` de styles, pas de `style={{...}}`).
  Le seul fichier CSS autorisé est `globals.css`, limité à `@import "tailwindcss"` et aux tokens `@theme`.
- Les images Open Graph générées utilisent la prop `tw` (Tailwind) d'`ImageResponse`.
