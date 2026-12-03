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

Seul `main` est indexé par les moteurs de recherche : les previews renvoient `noindex` et un `robots.txt` qui bloque tout.

## Style

- **Tailwind CSS uniquement.** Pas de CSS pur (pas de fichiers `.css` de styles, pas de `style={{...}}`).
  Le seul fichier CSS autorisé est `globals.css`, limité à `@import "tailwindcss"` et aux tokens `@theme`.
- Les images Open Graph générées utilisent la prop `tw` (Tailwind) d'`ImageResponse`.
