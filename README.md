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

### Installeurs (bêta, non signés)

| Système | Fichiers | Construit sur |
| --- | --- | --- |
| Windows 10/11 x64 | `*-setup.exe` (NSIS, par utilisateur, sans droits administrateur) | `windows-latest` |
| macOS 11+ | `*_aarch64.dmg` (Apple Silicon), `*_x64.dmg` (Intel, compilation croisée) | `macos-latest` |
| Linux x64 | `*.AppImage`, `*.deb`, `*.rpm` (WebKitGTK 4.1) | `ubuntu-22.04` |

Build local (installeur de la plateforme courante) :

```powershell
bun run ext-host:fetch; bun run tauri:bundle
```

Le serveur VSCodium de la plateforme est embarqué (préparé par `ext-host:bundle`, sans les extensions de test). Le workflow `release` construit les installeurs des trois systèmes à chaque push sur `stage/test` (artefacts du run) et, pour un tag `vX.Y.Z`, les publie dans une **pré-version** GitHub avec `SHA256SUMS.txt`. Le site affiche automatiquement les fichiers de la dernière release publiée (page `/telecharger`).

Non signés : SmartScreen avertit sous Windows ; sous macOS l'application (signature ad hoc, non notarisée) doit être débloquée avec `xattr -dr com.apple.quarantine "/Applications/Design Code.app"`.

## Contribuer

Voir [CONTRIBUTING.md](CONTRIBUTING.md) (branches, conventions, Tailwind uniquement).

## Licence

MIT
