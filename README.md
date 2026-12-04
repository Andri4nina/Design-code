# DESIGN CODE

**Code beyond boundaries.** — Environnement de développement nouvelle génération réunissant code, design visuel, preview interactif, IA, gestion de tâches, qualité du code, tests et CI/CD.

## Structure

```
apps/
  website/   Site officiel (Next.js + Tailwind CSS), hébergé sur Vercel
  desktop/   Application Design Code (Tauri 2 + Rust + React + Monaco) — prototype
crates/
  dc-core/   Moteur Rust indépendant de Tauri (SQLite, workspaces, erreurs)
```

## Documentation

- [Phase 1 — Étude technique](docs/phase-1-etude-technique.md)
- [Prototype Extension Host](docs/prototype-extension-host.md)
- [Phase 2 — Architecture](docs/phase-2-architecture.md)
- [Décisions d'architecture (ADR)](docs/adr/README.md)

## Site officiel

```powershell
cd apps/website; bun install; bun run dev
```

### Déploiement Vercel

1. Importer le dépôt dans Vercel.
2. **Root Directory** : `apps/website` (le framework Next.js est détecté, la config est dans `apps/website/vercel.json`).
3. **Production Branch** : `main`. Toutes les autres branches (`stage/dev`, `stage/test`, `feat/*`, `fix/*`) produisent des previews.
4. Variables d'environnement (Production) — voir `apps/website/.env.example` :
   - `NEXT_PUBLIC_SITE_URL` : URL publique finale, ex. `https://designcode.dev`.
   - `NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION` : optionnel, code de la balise meta Google.

### SEO

| Élément | Fichier |
| --- | --- |
| Metadata (title, description, canonical, Open Graph, Twitter, robots) | `src/app/layout.tsx` |
| Sitemap → `/sitemap.xml` | `src/app/sitemap.ts` (pages listées dans `src/lib/site.ts`) |
| Robots → `/robots.txt` | `src/app/robots.ts` |
| Image Open Graph | `src/app/opengraph-image.tsx` |
| Manifest | `src/app/manifest.ts` |
| Données structurées JSON-LD | `src/app/page.tsx` |

**Google Search Console** : déposer le fichier `googleXXXXXXXX.html` fourni par Google dans `apps/website/public/` — il sera servi à la racine du site.

**Ajouter une page** : créer la route dans `src/app/` puis l'ajouter à `publicRoutes` dans `src/lib/site.ts` pour qu'elle apparaisse dans le sitemap.

## Application (IDE)

```powershell
cd apps/desktop; bun install
```

```powershell
bun run ext-host:fetch
```

```powershell
bun run tauri dev
```

Au démarrage, Design Code rouvre le dernier dossier ouvert (ou affiche l'écran d'accueil). La variable `DESIGN_CODE_WORKSPACE` impose un dossier, par exemple `apps/desktop/prototype-fixtures`. Un dossier jamais approuvé s'ouvre en **mode restreint**.

### Installeur Windows

Installeur NSIS par utilisateur (pas de droits administrateur), **non signé** : Windows SmartScreen affiche un avertissement au premier lancement.

```powershell
bun run tauri:bundle
```

Le serveur VSCodium est embarqué (préparé par `ext-host:bundle`, sans les extensions de test). Fichier produit : `target/release/bundle/nsis/Design Code_<version>_x64-setup.exe`. Le workflow `release` construit le même installeur et le joint à une release GitHub **en brouillon** pour chaque tag `vX.Y.Z`.

## Contribuer

Voir [CONTRIBUTING.md](CONTRIBUTING.md) (branches, conventions, Tailwind uniquement).

## Licence

MIT
