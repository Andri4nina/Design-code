# Règles du projet Design Code

- Branches : `main` (prod), `stage/test` (tests), `stage/dev` (développement), `feat/<nom>` (fonctionnalités), `fix/<nom>` (bugs). Les `feat/*` et `fix/*` partent de `stage/dev`. Voir CONTRIBUTING.md.
- Styles : **Tailwind CSS uniquement**, jamais de CSS pur ni de `style={{}}`. `globals.css` ne contient que `@import "tailwindcss"` et des tokens `@theme`.
- Site : `apps/website` (Next.js, déployé sur Vercel, Root Directory = `apps/website`). Toute nouvelle page publique doit être ajoutée à `publicRoutes` dans `apps/website/src/lib/site.ts` (sitemap).
- Ne jamais créer de fonctionnalité fictive ni de lien de téléchargement vers un fichier qui n'existe pas.
