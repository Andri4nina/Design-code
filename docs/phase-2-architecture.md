# Design Code — Phase 2 : Architecture

> Statut : **v1, proposée** — 3 décembre 2026
> Base : [étude technique (Phase 1)](phase-1-etude-technique.md) et [prototype Extension Host](prototype-extension-host.md) (✅ Windows).
> Ce document décrit l'architecture **cible** du MVP (Phase 3). Rien de ce qui est décrit ici n'est implémenté, sauf ce qui est marqué **✅ prototype**.
> Les décisions structurantes sont détaillées dans les [ADR](adr/README.md).

---

## 0. Résumé

| Couche | Rôle | Techno |
| --- | --- | --- |
| **Shell** (WebView) | Interface : disposition modulaire, explorateur, onglets, panneaux, palette | React 19 + Tailwind v4 + Vite |
| **Éditeur** (WebView) | Monaco + services VS Code (thèmes, langages, extensions, terminal, recherche) | `@codingame/monaco-vscode-api` |
| **Core Engine** (Rust) | Projet, processus, SQLite, permissions, secrets, Git, Tree-sitter | crate `dc-core` (sans Tauri) |
| **Pont Tauri** (Rust) | Commandes / événements / canaux exposés au WebView, cycle de vie des sidecars | `apps/desktop/src-tauri` |
| **Extension Host** (sidecar) | Exécute les extensions VS Code, fournit fichiers, terminal et recherche à l'éditeur | Serveur REH VSCodium (Node) ✅ prototype |
| **Agent IA** (sidecar, Phase 4) | Agent de code | OpenCode derrière `AiAgentProvider` |

Principes :
1. **Rust décide, le WebView affiche.** Toute action sensible (écrire hors éditeur, lancer un processus, réseau, secret) passe par le Core Engine et son système de permissions.
2. **On réutilise VS Code là où il est déjà bon** (éditeur, extensions, terminal, recherche) et on écrit nous-mêmes ce qui fait la différence (shell, preview, tâches, éditeur visuel).
3. **Chaque module est livrable seul** (risque n°4 de l'étude : périmètre énorme pour un développeur seul).
4. **Rien de fictif** : une fonction absente est absente de l'interface, pas simulée.

---

## 1. Processus

```
┌────────────────────────── Process Tauri (Rust) ──────────────────────────┐
│  src-tauri (pont)  ──►  dc-core : workspace · process · db · perms       │
│                                   secrets · git · syntax (Tree-sitter)   │
│  Supervisor : Job Object (Windows) / groupe de processus (Unix)          │
└──────┬───────────────────────┬───────────────────────┬───────────────────┘
       │ IPC Tauri             │ lance + surveille     │ lance + surveille
┌──────▼───────────┐  WS  ┌────▼──────────────────┐  ┌─▼──────────────────────┐
│ WebView          │◄────►│ REH VSCodium (Node)   │  │ Processus du projet    │
│ Shell React      │ jeton│ extension host        │  │ dev server, tests,     │
│ + Monaco         │      │ fichiers · pty · rg   │  │ builds (preview)       │
└──────────────────┘      └───────────────────────┘  └────────────────────────┘
```

| Processus | Lancé par | Durée de vie | Arrêt |
| --- | --- | --- | --- |
| Tauri | utilisateur | session | — |
| REH VSCodium | `src-tauri` au démarrage ✅ | session ; redémarré s'il plante (max 3 fois / 5 min) | Job Object ✅ / `PR_SET_PDEATHSIG` (Linux) / surveillance du parent (macOS) |
| Processus projet | Core Engine sur demande | jusqu'à arrêt ou fermeture du workspace | arbre de processus tué en entier |
| OpenCode (Phase 4) | Core Engine | à la demande | idem |

Réseau : tout écoute sur `127.0.0.1`, port libre, jeton aléatoire par session ✅. Aucun port exposé sur le réseau.

---

## 2. Arborescence cible

```
apps/
  desktop/
    src/                       # WebView
      app/                     # composition, routes internes, providers
      shell/                   # disposition, panneaux, barre d'activité, palette
      editor/                  # setup monaco-vscode-api ✅, ouverture d'éditeurs
      features/
        explorer/  search/  terminal/  extensions/  tasks/  preview/
      ipc/                     # client typé des commandes Rust (généré + wrappers)
      stores/                  # état global (Zustand)
    src-tauri/
      src/
        lib.rs                 # Builder, plugins, état, commandes
        commands/              # une fonction par commande, aucune logique métier
        sidecars/ext_host.rs   # ✅ prototype (à déplacer ici)
      resources/ext-host/      # REH embarqué en production
crates/
  dc-core/                     # logique métier, testable sans Tauri
    src/ workspace/ process/ db/ perms/ secrets/ tasks/ detect/ error.rs
```

`apps/website` ne change pas.

`Cargo.toml` à la racine devient un **workspace** (`apps/desktop/src-tauri`, `crates/*`). Voir [ADR 0006](adr/0006-core-rust-sans-tauri.md).

---

## 3. Shell (WebView)

### 3.1 Disposition

- Zones : **barre d'activité** (gauche), **panneau latéral** (explorateur, recherche, extensions, tâches), **zone d'édition** (groupes d'onglets, découpage), **panneau bas** (terminal, problèmes, sortie), **barre d'état**.
- Disposition sérialisée en JSON dans la base globale (par workspace) : panneaux visibles, tailles, onglets ouverts.
- Palette de commandes (`Ctrl+Shift+P`) : commandes du shell + commandes VS Code (`ICommandService`).
- L'interface « spatiale » de la spec est une **évolution** de ce shell (Phase 4), pas un prérequis du MVP.

### 3.2 Ce qui vient de VS Code (service overrides)

| Besoin | Paquet `@codingame/monaco-vscode-*` (v38) | Statut |
| --- | --- | --- |
| Thèmes, grammaires, langages, configuration, raccourcis | `theme`, `textmate`, `languages`, `configuration`, `keybindings` | ✅ prototype |
| Extensions Node | `remote-agent` | ✅ prototype |
| Éditeurs (visibles par les extensions) | `editor` | ✅ M2 — `openEditor` ouvre un onglet Design Code |
| Fichiers | service de fichiers du REH (`vscode-remote`) | ✅ M2 — explorateur et onglets |
| Terminal (pty du REH) | `terminal` | ✅ M3 — panneau bas, plusieurs terminaux |
| Recherche (ripgrep du REH) | `search` | ✅ M3 — panneau Recherche, Ctrl+P |
| Gestion des extensions + galerie Open VSX | `extension-gallery` (activation, mode restreint ✅ M2) ; galerie Open VSX | ✅ M4 — panneau Extensions |

Les paquets `views` / `workbench` (qui rendent l'interface de VS Code) **ne sont pas utilisés** : le shell est le nôtre ([ADR 0001](adr/0001-base-tauri-react-monaco-vscode-api.md)). Les vues contribuées par les extensions (arbres, webviews) devront être rendues par le shell — **risque** à mesurer en Phase 3.

### 3.3 Fichiers : une seule source de vérité

- Les **fichiers ouverts dans l'éditeur** passent par le système de fichiers du REH (`vscode-remote://`) ✅. C'est indispensable pour que les extensions voient les mêmes fichiers que l'utilisateur.
- L'**explorateur** et la **recherche** utilisent aussi le REH (`IFileService`, `ISearchService`) : pas de double lecture.
- Le **Core Engine** lit le disque directement pour ce qui n'est pas de l'édition (détection de projet, indexation Tree-sitter, tâches). Quand il **écrit** (diff IA, éditeur visuel, génération CI), il passe par la commande `fs_apply_edit` (§4), qui demande la permission, écrit, et le watcher du REH propage la modification aux éditeurs ouverts.

### 3.4 État

- **Zustand** pour l'état du shell (disposition, workspace courant, panneaux). Les données métier (tâches…) restent en Rust/SQLite ; le WebView ne garde qu'un cache.
- Pas d'état React pour les fichiers ni les modèles Monaco : ce sont les services VS Code qui les possèdent.

### 3.5 Styles

Tailwind v4 uniquement ([ADR 0008](adr/0008-tailwind-uniquement.md)). Les jetons de couleur (`ink`, `signal`, `flare`) sont partagés avec le site via `@theme`.

---

## 4. Contrat IPC Rust ↔ React

### 4.1 Règles

- **Commandes** Tauri pour requête/réponse, nommées `domaine_action` (`workspace_open`, `task_create`).
- **Événements** pour les notifications (`workspace://changed`, `ext-host://status`).
- **Canaux** (`tauri::ipc::Channel`) pour les flux (sortie d'un processus).
- Types partagés générés depuis Rust avec **`ts-rs`** dans `src/ipc/generated/` (jamais écrits à la main).
- Erreurs : toujours `{ code: string, message: string, details?: unknown }`. Codes stables (`perm.denied`, `fs.not_found`, `process.spawn_failed`…).
- Les capacités Tauri (`capabilities/*.json`) n'autorisent que nos commandes et les plugins nécessaires ; `security.csp` est active depuis la 0.10.1 (voir §11 nonies).

### 4.2 Commandes du MVP

| Domaine | Commande | Entrée → Sortie | Permission |
| --- | --- | --- | --- |
| Extension Host | `ext_host_info` ✅ | — → `{port, token, workspace}` | — |
| | `ext_host_restart` | — → `ExtHostInfo` | — |
| Workspace | `workspace_open` | `{path}` → `Workspace` | confiance demandée si nouveau |
| | `workspace_recent` | — → `Workspace[]` | — |
| | `workspace_set_trust` | `{id, trusted}` → `()` | confirmation utilisateur |
| Détection | `project_detect` ✅ | — → `ProjectInfo` (framework, gestionnaire de paquets, commande `dev`) | — |
| Aperçu | `preview_start` / `preview_stop` / `preview_attach` ✅ | `Channel<PreviewEvent>` → `PreviewStatus` | dossier approuvé (exécute les scripts) |
| Tests | `tests_detect` ✅ | — → `TestTarget[]` (Vitest, Jest, bun test, cargo test) | — |
| | `tests_run` / `tests_stop` / `tests_attach` ✅ | `{runner}` + `Channel<TestEvent>` → `TestStatusSnapshot` | dossier approuvé (exécute le code du projet) |
| Éditeur visuel | `visual_locate` ✅ | `{loc}` (`fichier:ligne:colonne`) → `VisualTarget` (chemin vérifié dans le dossier ouvert) | — |
| | `visual_inspect` / `visual_set_classes` ✅ | `{source, line, column[, classes]}` → `ElementSource` / `TextEdit \| null` (calcul pur, l'écriture passe par le modèle de l'éditeur) | diff affiché et validé avant écriture |
| Fichiers | `fs_apply_edit` | `{workspaceId, edits: FileEdit[], origin}` → `ApplyResult` | `fs.write` selon `origin` |
| Processus | `process_run` | `{workspaceId, command, args, cwd, env, channel}` → `RunId` | `process.run` |
| | `process_kill` | `{runId}` → `()` | — |
| Tâches | `tasks_list` / `task_create` / `task_update` / `task_move` / `task_delete` ✅ | … → `Task` | — |
| | `task_link_add` / `task_link_remove` / `task_events` ✅ | `{taskId, kind, target}` → `TaskLink` | — |
| | `task_start` ✅ | `{id}` → `StartedTask` (branche `feat/…`) | dossier approuvé (lance `git`) |
| Permissions | `perm_list` / `perm_set` | … → `Policy` | confirmation utilisateur |
| Secrets | `secret_set` / `secret_delete` / `secret_exists` | `{key}` → … | **jamais** de `secret_get` côté WebView |

Les secrets ne quittent jamais Rust : c'est le Core Engine qui les injecte dans les requêtes ou l'environnement des processus.

---

## 5. Données (SQLite)

### 5.1 Fichiers

| Base | Emplacement | Contenu |
| --- | --- | --- |
| Globale | `<app_data>/design-code.db` | workspaces connus, confiance, disposition, réglages de l'app |
| Par workspace | `<app_data>/workspaces/<id>/workspace.db` | tâches, liens, permissions, historique d'exécutions |

Rien n'est écrit dans le dépôt de l'utilisateur sans son accord (pas de dossier `.design-code/` imposé). `<id>` = UUID v7 attribué à l'ouverture et associé au chemin canonique.

Accès : `rusqlite` (bundled), WAL, migrations SQL numérotées embarquées (`include_str!`), version suivie par `PRAGMA user_version`. Voir [ADR 0005](adr/0005-sqlite-et-trousseau.md).

### 5.2 Schéma initial

```sql
-- design-code.db
CREATE TABLE workspace (
  id          TEXT PRIMARY KEY,        -- UUID v7
  path        TEXT NOT NULL UNIQUE,    -- chemin canonique
  name        TEXT NOT NULL,
  trusted     INTEGER NOT NULL DEFAULT 0,
  layout      TEXT,                    -- JSON de la disposition
  opened_at   TEXT NOT NULL            -- ISO 8601 UTC
);
CREATE TABLE setting (key TEXT PRIMARY KEY, value TEXT NOT NULL);  -- JSON

-- workspace.db
CREATE TABLE task (
  id          TEXT PRIMARY KEY,        -- UUID v7
  title       TEXT NOT NULL,
  body        TEXT NOT NULL DEFAULT '',
  status      TEXT NOT NULL CHECK (status IN ('todo','doing','review','done')),
  priority    INTEGER NOT NULL DEFAULT 0,
  position    REAL NOT NULL,           -- ordre dans la colonne
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL,
  deleted_at  TEXT                     -- suppression logique (synchro future)
);
CREATE TABLE task_link (
  id          TEXT PRIMARY KEY,
  task_id     TEXT NOT NULL REFERENCES task(id) ON DELETE CASCADE,
  kind        TEXT NOT NULL CHECK (kind IN ('file','folder','symbol','branch','commit',
                'test','sonar_issue','pipeline_run','preview_element')),
  target      TEXT NOT NULL,           -- chemin relatif, nom de branche, sha, id…
  meta        TEXT,                    -- JSON (ex. symbole Tree-sitter)
  created_at  TEXT NOT NULL
);
CREATE TABLE task_event (              -- journal, base de la synchro future
  id          TEXT PRIMARY KEY,
  task_id     TEXT NOT NULL,
  type        TEXT NOT NULL,           -- created, status_changed, linked…
  payload     TEXT NOT NULL,           -- JSON
  at          TEXT NOT NULL
);
CREATE TABLE permission (
  subject     TEXT NOT NULL,           -- 'ai', 'visual_editor', 'ci_builder', 'user_script'
  action      TEXT NOT NULL,           -- 'fs.write', 'process.run', 'net', 'git.push', 'deploy'
  scope       TEXT NOT NULL DEFAULT '*',
  decision    TEXT NOT NULL CHECK (decision IN ('allow','ask','deny')),
  PRIMARY KEY (subject, action, scope)
);
CREATE TABLE run (                     -- exécutions de processus (preview, tests, builds)
  id          TEXT PRIMARY KEY,
  kind        TEXT NOT NULL,           -- 'preview','test','build','script'
  command     TEXT NOT NULL,           -- sans secrets
  started_at  TEXT NOT NULL,
  ended_at    TEXT,
  exit_code   INTEGER
);
CREATE INDEX task_link_task ON task_link(task_id);
CREATE INDEX task_event_task ON task_event(task_id, at);
```

Les tables SonarQube, tests et CI/CD seront ajoutées par migration avec leurs modules (Phase 4).

---

## 6. Sécurité et permissions

### 6.1 Confiance du workspace

Inspirée du *Workspace Trust* de VS Code :

| | Non approuvé (défaut pour un dossier inconnu) | Approuvé |
| --- | --- | --- |
| Lecture / édition | ✅ | ✅ |
| Extensions | déclaratives seulement (thèmes, grammaires) ; extensions de code désactivées pour ce workspace | ✅ |
| Terminal | ✅ (action explicite de l'utilisateur) | ✅ |
| Lancer le projet, tests, preview | ❌ | ✅ |
| Agent IA : écrire / exécuter | ❌ | selon la politique |

La confiance est demandée à la première ouverture, stockée dans `workspace.trusted`, modifiable à tout moment.

### 6.2 Politique `allow / ask / deny`

- Chaque action sensible déclenchée par autre chose qu'un geste direct de l'utilisateur (IA, éditeur visuel, générateur CI, script) appelle `perms::check(subject, action, scope)`.
- `ask` → boîte de dialogue dans le shell, avec le **diff** ou la **commande exacte**. Rien n'est écrit avant la validation.
- Valeurs par défaut : `fs.write` = ask, `process.run` = ask, `net` = ask, `git.push` = ask, `deploy` = **ask, non modifiable en `allow` pour la production**.

### 6.3 Autres règles

- Secrets dans le trousseau de l'OS (`keyring`), jamais en SQLite, jamais dans les logs, jamais envoyés au WebView.
- Les commandes enregistrées dans `run.command` sont nettoyées des variables secrètes.
- Le REH n'écoute que sur `127.0.0.1` avec jeton ✅ ; CORS limité à l'origine du WebView ✅.

---

## 7. Extensions

- **Registre** : Open VSX (`https://open-vsx.org`) configurable ; jamais le Visual Studio Marketplace ([ADR 0003](adr/0003-open-vsx.md)).
- Installation par l'interface (galerie) et depuis un `.vsix`, avec avertissement de licence ✅ (M4).
- Extensions installées dans `<app_data>/extensions` pour l'application installée ✅ (M7) ; `src-tauri/ext-host/user-extensions` en développement.
- Page de compatibilité par extension : `engines.vscode` comparé à la version d'API supportée (1.142), erreurs d'activation remontées par `IExtensionService` ✅ (M4 : `features/extensions/compat.ts`).
- **Alignement des versions** : client monaco-vscode-api et serveur REH doivent viser le même commit VS Code. Le prototype tolère un écart (1.142 / 1.143) en réécrivant `product.json`. Cible : **compiler le REH VSCodium à la version exacte** du client en CI ([ADR 0002](adr/0002-extension-host-reh-vscodium.md)).

---

## 8. Détection de projet et preview

Adaptateurs déclaratifs en Rust (`dc-core::detect`), un par écosystème (cf. étude §4.1). Sortie :

```rust
pub struct ProjectInfo {
    pub adapters: Vec<AdapterMatch>,   // ex. "vite-react", "cargo", "tauri"
    pub package_manager: Option<String>,
    pub commands: Vec<ProjectCommand>, // { id: "dev", label, program, args, capability: Preview(Web) }
}
```

**Implémenté en M6** (version simplifiée : Vite, Next.js, sinon script `dev` tel quel ; voir §11 sexies). Cible initiale — Preview web (MVP) : `process_run` sur la commande `dev`, port libre passé quand le framework le permet, sinon lu dans la sortie ; affichage dans un panneau (iframe sur `http://127.0.0.1:<port>`), avec bouton « ouvrir dans le navigateur » (utile sous Linux, risque WebKitGTK).

---

## 9. Tests et qualité du code de Design Code

| Couche | Outil |
| --- | --- |
| `dc-core` | `cargo test` (tests unitaires + intégration avec SQLite en mémoire et dossiers temporaires) |
| `src-tauri` | tests de commandes avec `tauri::test` (mock runtime) |
| WebView | `bun test` pour la logique pure ; Playwright piloté par CDP sur WebView2 pour les parcours (déjà utilisé manuellement pendant le prototype) |
| Lint | `cargo clippy -D warnings`, `cargo fmt --check`, `tsc --noEmit`, ESLint |
| CI | GitHub Actions sur `stage/dev`, `stage/test`, `main` : lint + tests ; builds Tauri via `tauri-action` sur les tags |

Un test n'est déclaré réussi que s'il a réellement tourné.

---

## 10. Découpage du MVP (Phase 3)

Ordre conçu pour que chaque étape soit utilisable seule et taguée `v0.x.0-dev.N` sur `stage/dev`.

| # | Livrable | Contenu | Version visée |
| --- | --- | --- | --- |
| M1 ✅ | **Socle** | workspace Cargo + `dc-core`, `ts-rs`, gestion d'erreurs, SQLite + migrations, CI lint/tests | 0.3.0 |
| M2 ✅ | **Ouvrir un dossier** | sélecteur de dossier, récents, confiance, explorateur (`files`), onglets, `openEditor` | 0.4.0 |
| M3 ✅ | **Terminal + recherche** | `terminal` et `search` via le REH, panneau bas, palette de commandes | 0.5.0 |
| M4 ✅ | **Extensions** | galerie Open VSX, installation/désinstallation, `.vsix`, page de compatibilité | 0.6.0 |
| M5 ✅ | **Tâches** | tableau Kanban, liens fichiers/branches, Start Task (branche `feat/…`) | 0.7.0 |
| M6 ✅ | **Preview web** | détection Vite/Next, lancement, panneau, logs | 0.8.0 |
| M7 ✅ | **Distribution Windows** | REH en ressource, installeur NSIS non signé (0.9.0) ; mise à jour automatique signée (voir §11 quindecies) | 0.9.0 / 0.16.0 |

Phase 4 (après le MVP) : éditeur visuel (React + Tailwind + Vite d'abord), agent IA (OpenCode), SonarQube, tests du projet utilisateur, CI/CD, Stitch, Linux/macOS signés.

| # | Livrable | Contenu | Version visée |
| --- | --- | --- | --- |
| M8 ✅ | **Tests du projet** | détection Vitest / Jest / bun test / cargo test, exécution supervisée, résultats par fichier, ligne en cause cliquable (voir §11 octies) | 0.10.0 |
| M9 ✅ (v1) | **Éditeur visuel** | projets Vite + React + Tailwind : sélection d'un élément dans l'aperçu, inspecteur de classes, aperçu temporaire, diff puis écriture dans le code (voir §11 decies) | 0.11.0 |
| M10 ✅ | **Contrôle de source** | panneau Git : fichiers modifiés (index / copie de travail), ajout et retrait de l'index, annulation confirmée, diff côte à côte, commit, historique, branche dans la barre d'état ; logo DC (voir §11 undecies) | 0.12.0 |
| M11 ✅ | **Agent IA** | panneau de discussion (Agent / Discussion), outils avec accord, fournisseurs gratuits sans clé et clés API dans le trousseau, un modèle par tâche, commit et tests assistés ; prise en main (voir §11 quattuordecies). Moteur maison plutôt qu'OpenCode : pas de sidecar Node supplémentaire | 0.15.0 |
| M12 ✅ | **Qualité du code** | analyseurs locaux du projet : ESLint, TypeScript (`tsc --noEmit`, par référence pour un tsconfig « solution »), Clippy ; problèmes par fichier, gravité, ligne en cause cliquable, « Corriger avec l'IA » (voir §11 sexdecies). Analyseurs locaux plutôt que SonarQube : rien à installer ni à héberger | 0.17.0 |
| M13 ✅ | **CI/CD** | exécutions GitHub Actions du dépôt (jobs, étapes, journal des échecs, relance), jeton GitHub facultatif dans le trousseau, workflow proposé pour le projet avec diff avant écriture (voir §11 sexdecies) | 0.17.0 |

---

## 11. Risques propres à l'architecture

| Risque | Mitigation |
| --- | --- |
| Vues contribuées par les extensions (arbres, webviews) à rendre dans notre shell | Prototype dédié au début de M4 ; afficher « non supporté » plutôt que casser |
| Écart de version client/serveur VS Code | REH compilé à la version exacte (CI), test de connexion automatique |
| Deux écrivains sur le disque (REH et Core) | Écritures du Core uniquement via `fs_apply_edit`, propagées par le watcher du REH |
| Taille de l'installeur (REH ≈ 80 Mo) | Accepté (toujours inférieur à Electron) ; compression NSIS |
| Linux/macOS non validés | Matrice CI dès M1 ; validation manuelle avant d'annoncer ces plateformes |

---

## 11 bis. Constats de M2 (3 décembre 2026)

- **Mode restreint réel** : il faut `enableWorkspaceTrust: true` (sinon VS Code web considère tout dossier comme approuvé) et le service d'activation des extensions (`extension-gallery`). Vérifié : dans un dossier non approuvé, `vscode.git`, `vscode.typescript-language-features` et Error Lens sont désactivés ; YAML et le thème, qui déclarent `untrustedWorkspaces.supported: true`, restent actifs.
- **Surveillance du disque** : la surveillance récursive ne remonte aucun événement via le serveur REH sous Windows ; l'explorateur surveille donc chaque dossier déplié (non récursif). À réexaminer avec la version exacte du REH.
- **`ms-vscode.js-debug-companion`** n'est plus chargée : extension de type `ui`, elle exige un hôte d'extensions dans le WebView, que Design Code n'a pas.
- **Changer de dossier recharge le WebView** : les services VS Code ne s'initialisent qu'une fois par page.

## 11 ter. Constats de M3 (3 décembre 2026)

- **Terminal** : le shell est lancé par le pty host du serveur REH (backend distant fourni par le service), dans le dossier ouvert ; l'affichage est le terminal de VS Code monté dans le panneau bas. Les shells s'arrêtent avec l'application (Job Object, vérifié).
- **Recherche** : `ISearchService.textSearch` (ripgrep côté Extension Host), `.gitignore` respecté, `node_modules` et `.git` exclus, 2 000 résultats au plus.
- **Palette** (filtrée en 0.5.1) : seulement les commandes de Design Code, les actions de l'éditeur actif et les commandes déclarées par les extensions (conditions `when` de `menus.commandPalette` respectées). Les commandes internes de VS Code qui supposent son interface (ex. « Customize Layout… ») et celles du débogueur et de « Reference Search View » (pas d'interface de débogage ni de vues) ne sont plus proposées. Une commande d'extension peut encore supposer une vue : à surveiller.
- Raccourcis globaux interceptés avant l'éditeur et le terminal : Ctrl+Maj+P / F1, Ctrl+P, Ctrl+Maj+F, Ctrl+Maj+E, Ctrl+`.

## 11 quater. Constats de M4 (3 décembre 2026)

![Panneau Extensions : recherche Open VSX](images/m4-extensions.png)

- **Galerie** : Open VSX est déclaré côté client (`productConfiguration.extensionsGallery`) ; le serveur VSCodium, qui télécharge et installe, a déjà Open VSX dans son `product.json`. `installFromGallery` et `uninstall` passent par `IWorkbenchExtensionManagementService` (serveur distant uniquement : pas de serveur local ni d'hôte web utilisé). Vérifié : recherche « indent rainbow » (291 résultats), installation en ~4 s, extension active sans rechargement.
- **Désinstallation** : l'extension est retirée de la liste mais reste chargée dans l'Extension Host jusqu'au rechargement ; le panneau l'indique et propose « Recharger ».
- **`.vsix`** : le serveur tourne sur la même machine, le fichier choisi est donc passé tel quel (`vscode-remote://127.0.0.1:<port>/C:/…/x.vsix`). Avertissement de provenance et de licence avant installation. Vérifié avec un `.vsix` local (`source = vsix`). Le sélecteur de fichier natif lui-même n'a pas été piloté.
- **Compatibilité** (manifeste seul) : incompatible si `engines.vscode` n'accepte pas 1.142 ou si l'extension ne peut tourner que dans l'interface (`extensionKind` sans `workspace`, ou `browser` sans `main`) ; partielle si elle contribue des vues, panneaux, éditeurs personnalisés, notebooks, débogueurs ou guides. Les webviews créées par code ne sont pas détectables sans exécution.
- **Mode restreint** : l'état vient du service d'activation de VS Code (`DisabledByTrustRequirement`). Vérifié dans un dossier non approuvé : Error Lens et indent-rainbow « mode restreint », thème et YAML actifs.

## 11 quinquies. Constats de M5 (3 décembre 2026)

![Tableau des tâches](images/m5-taches.png)

- **Stockage** : `dc_core::tasks` sur `workspace.db` ; chaque modification écrit son événement (`created`, `updated`, `status_changed`, `linked`, `unlinked`, `started`, `deleted`) dans la même transaction. Suppression logique. Ordre dans une colonne par position réelle (milieu entre voisins).
- **Liens** : fichier, dossier (existence vérifiée via le service de fichiers) et branche. Un lien fichier ouvre l'onglet correspondant. Les autres types prévus par le schéma (symbole, commit, test…) sont ignorés à la lecture tant qu'ils ne sont pas gérés.
- **Démarrer** : `git switch -c feat/<titre-normalisé>` (ou `git switch` si la branche existe) avec le `git` de l'utilisateur, sans fenêtre console ; la tâche passe « En cours ». Refusé en mode restreint (`workspace.untrusted`). Attention : si le dossier ouvert est un sous-dossier d'un dépôt, c'est la branche de ce dépôt qui change (comportement de Git).
- Vérifié dans la fenêtre sur un dépôt jetable : création au clavier, refus en mode restreint, branche créée et active, liens, glisser-déposer vers « En revue », persistance après rechargement. 18 nouveaux tests Rust (tâches et Git sur dépôts temporaires).

## 11 sexies. Constats de M6 (3 décembre 2026)

![Aperçu web d'un projet Vite](images/m6-apercu.png)

- **Détection** (`dc_core::detect`, lecture seule) : `package.json` racine ; Next.js si dépendance `next`, Vite si dépendance `vite` (ou script `dev` qui commence par l'outil), sinon « script dev ». Gestionnaire : champ `packageManager`, puis `bun.lock(b)`, `pnpm-lock.yaml`, `yarn.lock`, sinon npm. Sous Windows, npm/pnpm/yarn sont lancés via leur `.cmd`.
- **Port** : port libre choisi par Design Code et imposé (Vite : `--port --strictPort --host 127.0.0.1` ; Next.js : `-p -H 127.0.0.1`) ; pour les autres outils, proposé via `PORT` et l'URL locale est lue dans la sortie. Hôte IPv4 explicite : avec Node récent, `localhost` peut ne répondre qu'en IPv6.
- **Processus** : un aperçu à la fois, rattaché à un Job Object (Windows) ; « Arrêter », changer ou fermer le dossier, fermer l'application tuent tout l'arbre (bun → vite → node). Vérifié, y compris après arrêt brutal de l'application. Sous Linux/macOS : groupe de processus (non testé).
- **Historique** : chaque lancement est enregistré dans la table `run` (commande affichée, début, fin, code). Après un arrêt brutal de l'application, la fin reste vide.
- **Sécurité** : refusé en mode restreint (`workspace.untrusted`) ; jamais d'installation automatique des dépendances (`preview.needs_install` invite à lancer l'installation dans le terminal).
- Vérifié dans la fenêtre : projet Vite lancé avec npm puis bun, page et JavaScript affichés dans le cadre, reprise après rechargement de la fenêtre, refus en mode restreint et sans `node_modules`. **Non vérifié en réel** : un projet Next.js (commande couverte par les tests unitaires seulement).

## 11 septies. Constats de M7 (4 décembre 2026)

- **Installeur** : `bun run tauri:bundle` prépare `src-tauri/ext-host-bundle` (copie du serveur sans les extensions de test, `webEndpointUrlTemplate` = `http://tauri.localhost/` déjà inscrit) puis construit un installeur NSIS **par utilisateur** (pas de droits administrateur), en français, via `tauri.bundle.conf.json` (ressources et cible NSIS séparées : les builds de développement ne copient pas les ~260 Mo du serveur). Taille : ~52 Mo compressés. **Non signé** : avertissement SmartScreen.
- **Résolution des dossiers** (`ExtHostDirs::resolve`) : serveur = `DESIGN_CODE_EXT_HOST_DIR`, sinon ressource `ext-host` en release, sinon `src-tauri/ext-host` ; extensions = `<données>/extensions` en release (hors du dossier d'installation, conservées entre mises à jour).
- Vérifié avec l'exécutable release (`target/release/design-code.exe`, mêmes ressources que l'installeur) : serveur lancé depuis la ressource, dossier d'extensions dans les données, connexion du WebView de production (origine `http://tauri.localhost`) acceptée par le serveur, aucun processus restant après arrêt brutal. **Non vérifié** : l'installation elle-même (installeur non exécuté), le rendu visuel de la version release, le workflow GitHub `release`.
- **Workflow `release`** : tag `vX.Y.Z` (sans suffixe) ou lancement manuel ; construit l'installeur et le joint à une release GitHub **en brouillon**. Aucun lien de téléchargement n'est publié sur le site tant qu'une release n'est pas publiée.
- **Mise à jour automatique reportée** : elle demande une paire de clés de signature (la clé privée et son mot de passe ne doivent vivre que dans les secrets GitHub, jamais dans le dépôt) et un point de publication (`latest.json` d'une release publiée). Décision à prendre : hébergement des releases et garde de la clé.

## 11 octies. Constats de M8 (4 décembre 2026)

- **Lanceurs** (`dc-core::testing`) : Vitest (dépendance `vitest` ou script `test` qui commence par `vitest`), Jest (idem), bun test (script `test` = `bun test …`), cargo test (`Cargo.toml` à la racine). Plusieurs peuvent coexister : l'interface propose de choisir. **pytest non pris en charge** : pas de Python avec pytest sur le poste de développement pour le vérifier.
- **Résultats lus dans un format machine**, jamais dans la sortie colorée : JSON Vitest/Jest (même format, `--reporter=json --outputFile.json=…` / `--json --outputFile=…`), JUnit XML pour bun (`--reporter=junit --reporter-outfile=…`, lu avec `quick-xml`), texte libtest pour cargo (le JSON de libtest n'est pas stable). Rapports dans le dossier temporaire du système, supprimés après lecture. Pour cargo, les cibles (`Running unittests src/lib.rs`) arrivent sur stderr et les résultats sur stdout : les blocs sont associés dans l'ordre.
- **Commande** : binaire local via le gestionnaire de paquets du projet (`npm exec -- vitest`, `pnpm exec`, `yarn`, `bun x`), avec `CI=1`, `NO_COLOR=1`. Dossier approuvé obligatoire ; `node_modules` absent → message « lancez … install », jamais d'installation automatique.
- **Emplacements** : la première position `fichier:ligne:colonne` d'un message d'échec qui désigne un fichier existant du projet (hors `node_modules`, `target`) devient un lien vers l'éditeur ; à défaut, la ligne de déclaration du test (bun). Les messages sont nettoyés : lignes de pile internes (dépendances, `node:internal`) retirées, chemins du projet raccourcis en chemins relatifs.
- **Processus** : même supervision que l'aperçu (module commun `sidecars/process.rs` : sans console, Job Object) ; une exécution à la fois ; arrêt, changement de dossier et fermeture de l'application tuent l'arbre ; reprise de l'affichage après rechargement du WebView (`tests_attach`) ; historique dans la table `run` (`kind = 'test'`).
- Vérifié dans l'application (WebView2 + CDP) sur quatre projets de test, chacun avec un test réussi, un en échec et un ignoré : bun test, Vitest (npm), Jest (npm), cargo test (deux cibles) → compteurs justes, message et ligne en cause ; clic sur l'emplacement → éditeur ouvert à la ligne 9 ; mode restreint refusé ; « Arrêter » pendant un test de 30 s → processus `bun test` tué ; rechargement de la fenêtre pendant l'exécution → « en cours… » puis résultats. **Non vérifié** : pnpm et yarn, un vrai projet de taille réelle, Linux/macOS.

![Panneau Tests](images/m8-tests.png)

## 11 nonies. Durcissement (4 décembre 2026, v0.10.1)

- **Content Security Policy** du WebView (`app.security.csp` dans `tauri.conf.json`) : pas de script en ligne ni d'`eval` (seul `wasm-unsafe-eval`, pour les grammaires TextMate) ; connexions limitées à l'IPC Tauri, au REH et à l'aperçu sur `127.0.0.1`, à Open VSX et à la liste de contrôle des extensions (`raw.githubusercontent.com`) ; cadres limités à l'aperçu local ; `object-src 'none'`, `form-action 'none'`. `devCsp` ajoute seulement ce dont Vite a besoin (script en ligne, WebSocket du rechargement à chaud). **Attention** : `tauri dev` (chargement depuis `devUrl`) n'applique pas la CSP ; elle ne s'applique qu'avec le protocole personnalisé (build de production ou `tauri build --debug`).
- Vérifié dans un build `tauri build --debug --no-bundle` (dist de production servi par `http://tauri.localhost`) : en-tête CSP présent, script en ligne injecté bloqué, aucune violation relevée pendant un parcours éditeur, recherche, galerie (recherche Open VSX), terminal, aperçu Vite (iframe), tests. **Limite connue** : un aperçu servi sur `[::1]` n'est pas autorisé (la CSP n'accepte pas d'adresse IPv6) ; les serveurs détectés écoutent sur `127.0.0.1` ou `localhost`.
- **Origine du WebView** pour le CORS du REH : choisie avec `tauri::is_dev()` (protocole personnalisé ou non) au lieu de `cfg!(debug_assertions)`, sinon un build de débogage avec protocole personnalisé était refusé.
- **Démarrer une tâche depuis un sous-dossier de dépôt** : `tasks::start` refuse (`git.subfolder`, avec la racine du dépôt) quand le dossier ouvert n'est pas la racine du dépôt Git ; l'interface demande alors confirmation, car la branche change pour tout le dépôt parent, puis relance avec `allowParentRepo`.
- **Coloration syntaxique** : JavaScript, HTML, CSS, Markdown, YAML, shell et XML n'avaient aucune grammaire ; ajout des extensions par défaut `@codingame/monaco-vscode-*-default-extension` correspondantes.

## 11 decies. Constats de M9 — éditeur visuel v1 (4 décembre 2026)

- **Périmètre** : projets **Vite** dont le script `dev` lance directement `vite` (sans `--config`, sans enchaînement de commandes), fichiers `.jsx`/`.tsx`, éléments HTML (balises en minuscules). Next.js, Vue, Svelte, composants et CSS classique : non pris en charge ; le bouton « Sélectionner » de l'aperçu indique pourquoi.
- **Instrumentation sans toucher au projet** : au lancement de l'aperçu, Design Code écrit `node_modules/.design-code/` (configuration Vite qui charge celle du projet avec `loadConfigFromFile` puis ajoute un plugin) et passe `--config` à Vite. Le plugin (`apply: "serve"`, jamais en build) ajoute `data-dc-loc="fichier:ligne:colonne"` aux balises HTML et injecte le script de sélection. L'analyse JSX est un petit analyseur sans dépendance (le projet n'a pas forcément Babel) : un fichier qu'il ne sait pas lire (générique TypeScript `<T extends …>` en `.tsx`, par exemple) est servi tel quel, avec un avertissement dans la sortie de Vite.
- **Dialogue page ↔ IDE** par `postMessage` (origines différentes) : l'IDE n'accepte que les messages de son cadre d'aperçu, à son origine ; la page n'accepte que ceux de sa fenêtre parente. Le script dessine les cadres de survol et de sélection avec des styles en ligne : ils vivent dans la page du projet, qui n'a pas nos classes Tailwind.
- **Modification** : `dc-core::visual` lit la balise ouvrante à la position donnée et réécrit son `className` seulement s'il est une chaîne littérale (`"…"`, `{"…"}`, gabarit sans `${}`) ; sinon (expression, `clsx(…)`) refus expliqué et lien vers le code. Classe absente → `className="…"` ajouté ; liste vide → attribut retiré. Caractères pouvant sortir de la chaîne (`"`, `{`, `<`…) refusés. Positions en UTF-16 (JavaScript, Monaco).
- **Écriture** par le modèle de l'éditeur (service de fichiers de VS Code) puis enregistrement : un onglet ouvert se met à jour, Ctrl+Z annule, les extensions voient le changement. Refus si le fichier a des modifications non enregistrées. Le diff (classes retirées / ajoutées) est affiché et validé avant toute écriture ; « Annuler la dernière écriture » rétablit les classes précédentes.
- **Aperçu temporaire** : les classes sont appliquées dans la page avant écriture ; seules celles que Tailwind a déjà générées (déjà utilisées dans le projet) s'affichent, les autres après l'écriture (rechargement à chaud). Un élément produit par une boucle est signalé (×N) : la modification porte sur le modèle, donc sur toutes les occurrences.
- Vérifié dans l'application (WebView2 + CDP, mode développement) sur un projet Vite 8 + React + Tailwind 4 : 9 éléments instrumentés ; sélection du titre → classes lues dans le source ; taille et marge modifiées, aperçu temporaire, écriture → fichier modifié et page mise à jour (48 px) ; annulation ; boucle (×3) ; expression refusée ; `className` ajouté sur un élément qui n'en avait pas ; fichier non enregistré dans l'éditeur → refus sans écriture ; reprise après rechargement de la fenêtre. Une fois sur deux lancements, le cadre s'est chargé avant que le serveur ne réponde (page d'erreur) : le panneau recharge maintenant le cadre une fois si le script de sélection ne s'est pas annoncé après 10 s. **Non vérifié** : build de production (CSP — `postMessage` n'en dépend pas, le cadre est autorisé par `frame-src`), pnpm/yarn, un vrai projet de taille réelle, Linux/macOS.

![Éditeur visuel](images/m9-editeur-visuel.png)

## 11 undecies. Constats de M10 — contrôle de source (4 décembre 2026)

- **Git de l'utilisateur** (`dc-core::scm`) : `git status --porcelain=v2 --branch -z` (chemins bruts, renommages, conflits, dépôt sans commit), `add -A`, `restore --staged` (ou `rm --cached` sans commit), `restore --worktree`, `show HEAD:` / `show :`, `commit -m`, `log -z`. Aucune opération réseau (push/pull : terminal).
- **Mode restreint** : toutes les commandes Git sont refusées tant que le dossier n'est pas approuvé, `git status` compris : la configuration d'un dépôt (`core.fsmonitor`, filtres, hooks) peut exécuter du code.
- **Chemins** relatifs à la racine du dépôt (le dossier ouvert peut en être un sous-dossier) ; refus des chemins absolus, `..`, `\`, `:` et de ceux qui commencent par `-`, puis `--` avant la liste.
- **Annuler des modifications** : fichiers suivis uniquement, après confirmation ; un fichier non suivi n'est jamais supprimé par le panneau.
- **Diff** : indexé = dernier commit ↔ index ; non indexé = index ↔ fichier, côté droit modifiable (même modèle que l'onglet de l'éditeur, Ctrl+S, extensions).
- **Rafraîchissement** : toutes les 3 s tant que la fenêtre a le focus, au retour du focus et après chaque opération.
- Vérifié dans l'application (WebView2 + CDP, mode développement) sur un dépôt de démonstration : mode restreint → « Git désactivé » ; après approbation, branche, 1 fichier indexé et 3 modifications (M, U, D) ; diff de `src/math.ts` (coloration TypeScript, ajouts surlignés) ; ajout d'un fichier puis « tout indexer » ; commit depuis le panneau → commit réel dans le dépôt (4 fichiers), historique mis à jour ; modification faite hors de l'IDE détectée. Tests `dc-core` : 8 scénarios (index, renommage, versions, annulation, commit, dépôt vide, sous-dossier, chemins refusés). **Non vérifié** : la confirmation native d'annulation (boîte de dialogue système, couverte par les tests côté Rust), Linux/macOS, gros dépôts.

## 11 duodecies. Refonte de l'interface (4 décembre 2026, v0.13.0)

- **Système visuel** (`apps/desktop/src/index.css`, tokens `@theme` uniquement) : couleurs existantes conservées (ink / signal / flare), polices locales via `@fontsource` (Instrument Sans, Mulish, Spline Sans Mono — la CSP n'autorise que `'self'`), échelle de texte (`title-sm`, `body-*`, `label-*`, `code-*`), espacements `gutter-*` (4 → 24 px), rayons 4/6/8/12 px. Icônes : `lucide-react`.
- **Coque** : barre supérieure de 40 px (projet et dossiers récents, branche, sélecteur de vue, palette, état de l'Extension Host, mode restreint, terminal), rail de navigation de 56 px, dock gauche de 288 px, inspecteurs à droite, barre d'état.
- **Git** : branches locales avec bascule (`git switch`, après confirmation, branche existante uniquement), fichiers indexés / non indexés, frise des 12 derniers commits, diff au centre.
- **Tâches** : vues Kanban et Liste, identifiant court `DC-XXXX`, inspecteur de la tâche à droite.
- **Tests** : barre de synthèse (total, réussis, échoués, ignorés, durée), une carte par fichier, inspecteur du test choisi (message, emplacement, « Aller à la source »).
- **Aperçu** : cadre de navigateur avec URL et rechargement, tailles Bureau / Tablette (768 px) / Mobile (390 px), fond pointillé, console du serveur repliable, inspecteur de l'éditeur visuel en dock droit.
- Éléments de la maquette **non repris** car sans fonctionnalité réelle derrière : assistant IA, notifications, profil, qualité / CI, fusion de PR, push, calendrier.
- Vérifié dans l'application (WebView2 + CDP) : Git (dépôt de démonstration), Tâches, Tests (Vitest : 1 réussi, 1 échoué, 1 ignoré, inspecteur sur l'échec), Aperçu (Vite, bascule Mobile, sélection d'un élément → inspecteur). Tests `dc-core` : branches et bascule.

## 11 terdecies. Logo « ruban plié », rail et explorateur (4 décembre 2026, v0.14.0)

- **Logo** : D et C formés d'un ruban replié (`docs/images/logo-dc.svg`, viewBox carré `0 -24 261 261`) ; icônes de l'application régénérées (`tauri icon` depuis un rendu 1024 px), favicon, icône Apple et image Open Graph du site.
- **Rail** : icônes seules (24 px), largeur 64 px, barre verticale signal sur la vue active ; libellés en infobulle et `aria-label`.
- **Explorateur** : rendu façon VS Code (lignes de 22 px, chevrons, guides d'indentation, racine repliable, actualiser / réduire) avec les icônes **Material Icon Theme** (paquet `material-icon-theme`, MIT, voir `apps/desktop/THIRD_PARTY_NOTICES.md`). Correspondances générées par `bun run icons:material` dans `src/features/explorer/material-icons.json` : nom exact, puis extension la plus longue, puis icône par défaut ; dossiers ouverts / fermés.

## 11 quattuordecies. Agent IA et prise en main (4 décembre 2026, v0.15.0)

- **Fournisseurs** (`dc-core::ai`) : tous via l'API « chat completions » d'OpenAI, en streaming SSE (`reqwest`, TLS du système). Sans clé : **Pollinations** (service en ligne gratuit, niveau anonyme ; streaming et appels d'outils vérifiés le 4 décembre 2026), **Ollama** et **LM Studio** (serveurs locaux, rien ne quitte la machine). Avec clé : OpenRouter (modèles `:free`), Groq, Gemini, Mistral, Cerebras, GitHub Models, Hugging Face (offres gratuites avec limites), DeepSeek, OpenAI, Anthropic, et toute API compatible OpenAI (adresse saisie, https ou boucle locale). Liste des modèles demandée au fournisseur ; gratuits repérés quand c'est connu (`:free`, prix nuls, niveau anonyme, local).
- **Clés** dans le trousseau du système (crate `keyring` : Gestionnaire d'identification Windows, Trousseau macOS, Secret Service) ; jamais renvoyées au WebView (seul `hasKey`). La clé du fournisseur personnalisé est rangée avec son adresse : elle n'est envoyée qu'à celle-ci.
- **Consentement** : avant le premier envoi à un fournisseur en ligne, le panneau indique que messages et fichiers lus lui sont envoyés.
- **Un modèle par tâche** (réglage du WebView, sans secret) : Agent, Discussion, Explication d'erreurs, Messages de commit. Par défaut : Pollinations.
- **Boucle de l'agent** dans le WebView (`features/ai/conversation.ts`), au plus 30 étapes. Outils : `list_dir`, `read_file`, `search_text`, `open_file` ; en mode Agent seulement `write_file`, `edit_file` (diff affiché, accord requis, écriture par le modèle de l'éditeur : Ctrl+Z annule) et `run_command` (accord requis, dossier approuvé, `cmd /C` ou `sh -c` à la racine, arrêt à 2 minutes, sortie limitée à 30 ko). Chemins limités au dossier ouvert. Modèle sans appels d'outils : nouvel essai sans outils, signalé.
- **Intégrations** : « Rédiger avec l'IA » (Git, diff indexé `git diff --cached` tronqué à 40 ko + style des derniers commits) ; « Expliquer avec l'IA » (test en échec → conversation Explication).
- **Prise en main** : premier lancement → « Je découvre » (visite guidée de 10 étapes, bulles placées en CSS à côté des éléments) ou « Je connais déjà » (nouveautés) ; nouveautés affichées à chaque changement de version ; menu Aide (?) en bas du rail.
- **Correction** : la vue active est mémorisée par dossier ; un rechargement de la page (confiance, extensions, premier chargement de Vite) ne ramène plus sur Fichiers.

## 11 quindecies. Mises à jour signées (4 décembre 2026, v0.16.0)

- **Principe** (`tauri-plugin-updater`) : chaque installeur publié est signé avec une clé **minisign** propre à Design Code ; l'application garde la clé publique (`plugins.updater.pubkey` de `tauri.conf.json`) et refuse tout fichier dont la signature ne correspond pas. Indépendant de la signature Authenticode / Apple (toujours absente : avertissement SmartScreen / Gatekeeper au premier téléchargement, voir question 2).
- **Clé privée** : générée par le mainteneur (`bun tauri signer generate`), protégée par mot de passe, conservée hors du dépôt ; seuls les secrets GitHub `TAURI_SIGNING_PRIVATE_KEY` et `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` la contiennent. Sa perte empêche de publier des mises à jour acceptées par les versions installées (il faudrait réinstaller à la main).
- **Publication** (`.github/workflows/release.yml`) : avec les secrets, `tauri build` reçoit `tauri.updater.conf.json` (`createUpdaterArtifacts`) et produit les `.sig` ; macOS construit aussi l'archive `.app.tar.gz` (renommée par architecture). `.github/scripts/latest-json.mjs` écrit le manifeste `latest.json` (version, date, adresse et signature par plateforme : `windows-x86_64` installeur NSIS, `linux-x86_64` AppImage, `darwin-aarch64` / `darwin-x86_64`). Les releases sont marquées **« dernière »** (plus « pré-version ») : l'application lit `releases/latest/download/latest.json`. Le site affiche toujours « bêta » pour les versions 0.x. Les paquets .deb et .rpm ne se mettent pas à jour seuls.
- **Dans l'application** : vérification 8 s après le démarrage puis toutes les 6 heures (silencieuse si hors ligne), ou depuis le menu Aide. La fenêtre attend la fin de l'accueil, des nouveautés et de la visite guidée ; « Plus tard » écarte la version jusqu'au prochain lancement. L'installation est refusée tant qu'un fichier ouvert n'est pas enregistré. Commandes Rust `update_check` / `update_install` (et non l'API JavaScript du plugin) : sous Windows le plugin lance l'installeur (mode `passive`) puis quitte par `exit(0)` sans `RunEvent::Exit` ; le crochet `on_before_exit` arrête d'abord l'Extension Host, l'aperçu et les tests.
- Vérifié en local (mode développement, clé de test, manifeste servi sur `127.0.0.1`) : version proposée au démarrage ; installeur altéré d'un octet → « la signature de l'installeur ne correspond pas », rien d'installé, application ouverte ; installeur correctement signé → téléchargé, vérifié, Extension Host arrêté, installeur lancé, application fermée ; « à jour » quand la version publiée est la même ; fichier non enregistré → installation refusée ; fenêtre retenue pendant les nouveautés. **Non vérifié** : une vraie mise à jour d'une version installée à la suivante (première possible : 0.16.0 → 0.16.1, les versions ≤ 0.15 n'ont pas le module), macOS et Linux (remplacement de l'application puis redémarrage).

## 11 sexdecies. Qualité du code et CI/CD (4 décembre 2026, v0.17.0)

- **Qualité** (`dc-core::quality`, sidecar `sidecars/quality.rs`) : analyseurs détectés dans le projet — ESLint (dépendance + fichier de configuration), TypeScript (dépendance + `tsconfig.json` ; pour un tsconfig « solution » `files: []` + `references`, un `tsc --noEmit -p` par référence), Clippy (`Cargo.toml`). Lancés par l'outil du gestionnaire de paquets du projet (`npm exec --`, `pnpm exec`, `yarn`, `bun x`), l'un après l'autre, supervisés comme les tests (Job Object, arrêt, reprise après rechargement, historique dans la table `run`, type `quality`). Sorties lues : rapport JSON d'ESLint (`--output-file`), texte de `tsc --pretty false`, messages JSON de cargo (dédoublonnés). Dossier approuvé requis ; dépendances absentes → message « installez les dépendances ».
- **Panneau Qualité** : résumé (erreurs, avertissements, fichiers), filtre par gravité, problèmes groupés par fichier, double-clic → ligne en cause ; inspecteur avec « Aller à la source » et « Corriger avec l'IA » (conversation Agent) ; sortie brute des analyseurs.
- **CI/CD** (`dc-core::ci`) : dépôt lu dans `git remote get-url origin` (GitHub, https ou ssh), API REST de GitHub via `reqwest`. Sans jeton : lecture des dépôts publics (60 requêtes par heure, restant affiché quand il devient bas). Jeton facultatif (compte `ci:github` du trousseau, jamais renvoyé au WebView) : dépôts privés, journal des jobs en échec (fin, 40 000 caractères), « Relancer les échecs ». Erreurs 401 / 403 / 404 / limite traduites. Rafraîchi toutes les 30 s (60 s sans jeton) seulement pendant une exécution en cours. « Expliquer avec l'IA » sur un job en échec.
- **Workflow proposé** : job Node (installation figée selon le gestionnaire, lint, vérification des types, tests, build ; chaque étape seulement si le projet l'a) et job Rust (`cargo clippy -D warnings`, `cargo test`). Branche : `origin/HEAD`, sinon `main` / `master` locale, sinon la branche courante. Écrit dans `.github/workflows/ci.yml` (ou `design-code-ci.yml` si un autre `ci.yml` existe) après diff et accord ; jamais poussé.
- **Corrections** : un chemin commençant par un point (`.github`, `.env`) perdait ce point dans les outils de l'agent ; une écriture sur un fichier dont le modèle en mémoire était en retard sur le disque n'était pas enregistrée.
- Vérifié en local sur un projet bun (ESLint 9 + tsconfig solution) : 3 erreurs et 1 avertissement attendus trouvés, « Aller à la source » ; exécutions réelles du dépôt Design-code listées sans jeton, jobs et étapes ; workflow créé puis remplacé, YAML valide ; projet cargo : `clippy::eq_op` (erreur) et `clippy::needless_return` (avertissement) aux bonnes lignes. **Non vérifié** : jeton enregistré, journal et relance (demandent un jeton).

## 12. Questions encore ouvertes

1. **Plateforme du MVP** : Windows d'abord (hypothèse retenue dans ce document, M7) ou les trois ?
2. **Signature des installeurs** : Authenticode (Windows) et notarisation Apple restent à décider (certificat payant, ou programme gratuit pour projets open source). ~~Clé updater et hébergement~~ : tranché en v0.16.0 — clé gardée par le mainteneur et dans les secrets GitHub, releases publiées sur GitHub (voir §11 quindecies).
3. ~~**IA par défaut**~~ : tranché en v0.15.0 — fournisseur gratuit sans clé par défaut, choix libre de l'utilisateur (voir §11 quattuordecies).
