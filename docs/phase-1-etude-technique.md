# Design Code — Phase 1 : Étude technique

> Statut : **brouillon v1** — 3 décembre 2026
> Objet : choisir la base technique, identifier les contraintes (techniques, juridiques), les risques et les dépendances avant toute écriture de code de l'IDE.
> Les points marqués **[À VÉRIFIER]** n'ont pas pu être confirmés par une source primaire et doivent l'être avant la décision finale.

---

## 0. Synthèse des recommandations

| Sujet | Recommandation | Confiance |
| --- | --- | --- |
| Base de l'application | **Tauri 2 + React/TypeScript (Vite)**, shell d'interface écrit par nous. Pas de fork de Code OSS, pas de Theia comme shell. | Élevée |
| Éditeur | **Monaco** via **`@codingame/monaco-vscode-api`** (services VS Code réutilisables hors de VS Code). | Moyenne — prototype requis |
| Extensions VS Code | **Extension Host Node.js en sidecar local** (modèle « serveur distant » de VS Code exécuté sur `localhost`). | Moyenne — risque n°1 du projet |
| Registre d'extensions | **Open VSX** par défaut. **Pas** de Visual Studio Marketplace (conditions d'utilisation). | Élevée |
| Moteur central | **Rust** (dans le process Tauri) : fichiers, processus, Git, SQLite, détection de projet, sécurité. | Élevée |
| Analyse syntaxique | **Tree-sitter** côté Rust (analyse rapide, outline, liens tâches ↔ symboles). LSP pour l'intelligence de langage. | Élevée |
| Agent IA | **OpenCode** en sidecar (`opencode serve`, API OpenAPI), multi-fournisseurs. | Moyenne — API v2 récente |
| Données locales | **SQLite** (crate `rusqlite` ou `sqlx`), un fichier par workspace + un global. | Élevée |
| Secrets | Trousseau de l'OS (crate `keyring`), jamais en SQLite en clair. | Élevée |
| Qualité | Hybride : linters/Tree-sitter locaux en continu + **API Web SonarQube** à la demande. | Élevée |
| Distribution | **tauri-action** (GitHub Actions) + plugin **updater** signé. | Élevée |

**Décision structurante** : la compatibilité réelle avec les extensions VS Code impose d'embarquer un runtime **Node.js** à côté de Rust. C'est accepté : Rust reste le moteur, Node n'héberge que les extensions (et éventuellement l'agent IA).

---

## 1. Base technique : Code OSS vs Eclipse Theia vs Tauri

### 1.1 Options

| Critère | A. Fork de Code OSS | B. Eclipse Theia | C. Tauri 2 + React + monaco-vscode-api |
| --- | --- | --- | --- |
| Licence | MIT | EPL-2.0 (+ GPL-2.0 secondaire) | MIT/Apache (Tauri), MIT (Monaco, monaco-vscode-api) |
| Compatibilité extensions | Native (c'est VS Code) | Très bonne, par niveau d'API ; certaines parties seulement « stubbées » | Bonne en théorie (réutilise le code VS Code), à prouver par prototype |
| Runtime desktop | Electron (Chromium + Node embarqués) | Electron ou navigateur | WebView système + Rust |
| Mémoire / taille | Lourd (~300–500 Mo RAM à vide, ~100 Mo+ d'installeur) | Lourd (Electron) | Léger (pas de Chromium embarqué) |
| Liberté d'interface | Faible : le workbench VS Code impose sa structure ; diverger = coût de maintenance énorme à chaque merge amont | Moyenne : shell Lumino, très personnalisable mais structure d'IDE classique | Totale : interface spatiale/modulaire conçue par nous |
| Respect de la spec (« pas un autre VS Code », Tauri, machines modestes) | ❌ | ⚠️ | ✅ |
| Coût de développement | Faible au départ, très élevé ensuite (rebases) | Moyen | Élevé au départ |

### 1.2 Recommandation

**Option C.** Le cahier des charges exclut explicitement de reproduire VS Code et demande Tauri et une empreinte légère. Un fork de Code OSS (approche Cursor/Windsurf) contredit ces trois exigences ; Theia reste un shell Electron à l'ergonomie d'IDE classique.

On **réutilise** plutôt que réécrire :
- Monaco (éditeur) ;
- les services VS Code empaquetés par `@codingame/monaco-vscode-api` (thèmes, grammaires TextMate, snippets, configuration, keybindings, extension host) — paquet actif en 2026 (v30.x) ;
- le protocole d'extension host de VS Code via le **serveur REH de VSCodium** (MIT) — le serveur VS Code de Microsoft est sous licence restreinte.

**Plan B** si le prototype d'extension host échoue (§2.5) : intégrer le *plugin host* de Theia (`@theia/plugin-ext`) en sidecar. Plus de travail d'adaptation, mais compatibilité déjà éprouvée.

---

## 2. Compatibilité VS Code

### 2.1 Ce que « compatible » veut dire

Télécharger un `.vsix` est trivial (c'est un zip). **L'exécuter** exige :
1. un **Extension Host** : process Node.js qui charge le `main` de l'extension et lui fournit le module `vscode` ;
2. côté interface, l'implémentation de chaque service appelé (« main thread ») : éditeurs, décorations, webviews, arbres, commandes, terminal, SCM, débogage, tests, notebooks… ;
3. un protocole RPC entre les deux.

Le point 2 est la vraie difficulté : chaque API non implémentée = extension partiellement cassée. C'est pourquoi on réutilise le code VS Code plutôt que de le réécrire.

### 2.2 Types d'extensions et faisabilité

| Type | Exécution | Faisabilité |
| --- | --- | --- |
| Thèmes, icônes, grammaires, snippets, keymaps | Déclaratif (`package.json`), pas de code | ✅ Facile, dès le MVP |
| Extensions de langage via LSP | Le serveur LSP est un process lancé par l'extension | ✅ Avec l'extension host |
| Extensions « UI » (arbres, commandes, décorations, status bar) | Extension host + services | ⚠️ Dépend de la couverture de l'API |
| Webviews (ex. GitLens, Markdown preview) | iframe dans notre interface | ⚠️ Faisable, attention CSP/sécurité |
| Débogueurs | Debug Adapter Protocol (DAP) | ⚠️ Nécessite un panneau de débogage complet |
| Extensions propriétaires Microsoft (C# Dev Kit, Pylance, Remote-SSH, Live Share, Copilot) | — | ❌ **Licence limitée aux produits Microsoft**. Ne pas les proposer. Alternatives : basedpyright/Pyright, csharp-ls/OmniSharp, etc. |

### 2.3 Marketplace : contrainte juridique

- Les conditions du Visual Studio Marketplace réservent les extensions aux « In-Scope Products and Services » (produits Microsoft). La licence de C# Dev Kit, par exemple, limite l'usage à VS Code, vscode.dev et Codespaces.
- **Décision : Design Code n'accède pas au Visual Studio Marketplace.** On utilise **Open VSX** (Eclipse Foundation, neutre, utilisé par VSCodium, Theia, Gitpod…).
- Fonction « Installer depuis un VSIX » pour les extensions absentes d'Open VSX, avec un avertissement : l'utilisateur est responsable de la licence de l'extension.
- Registre configurable (URL), pour une instance Open VSX privée d'entreprise.

### 2.4 Gestion des incompatibilités

- Lire `engines.vscode` de chaque extension et le comparer au niveau d'API supporté.
- Journaliser les appels à des API non implémentées → page « compatibilité » par extension (« fonctionne / partiel / non supporté »).
- Extension host isolé : un crash d'extension ne fait jamais tomber l'IDE ; redémarrage automatique.

### 2.5 Prototype obligatoire (début de Phase 2)

Avant de figer l'architecture : Tauri + React + Monaco (monaco-vscode-api) + extension host sidecar, et faire fonctionner :
1. un thème et une grammaire ;
2. une extension LSP (ex. `rust-analyzer` ou une extension Python) ;
3. une extension UI simple (ex. *Error Lens* ou *Todo Tree*).

Critère de succès : les trois fonctionnent sur Windows **et** Linux (WebKitGTK, voir §3.3). Sinon → plan B (Theia plugin host).

> **Résultat (3 décembre 2026)** : ✅ réussi sur Windows avec le serveur REH de VSCodium — voir [prototype-extension-host.md](prototype-extension-host.md). Linux et macOS restent à valider.

---

## 3. Rust et Tauri 2

### 3.1 Architecture des processus

```
┌──────────────────────── Process Tauri (Rust) — Core Engine ────────────────────────┐
│ fichiers · watcher · processus · Git · SQLite · détection projet · permissions     │
│ secrets (keyring) · Tree-sitter · orchestration des sidecars                        │
└───────┬──────────────────────┬──────────────────────┬──────────────────────┬────────┘
        │ IPC (commands/events/channels)               │                      │
┌───────▼────────┐   ┌─────────▼─────────┐   ┌────────▼────────┐   ┌─────────▼────────┐
│ WebView        │   │ Sidecar Node.js   │   │ Sidecar         │   │ Processus projet │
│ React + Monaco │◄─►│ Extension Host    │   │ OpenCode (IA)   │   │ dev server, tests│
│ (interface)    │ WS│ (+ serveurs LSP)  │   │ API HTTP locale │   │ builds (isolés)  │
└────────────────┘   └───────────────────┘   └─────────────────┘   └──────────────────┘
```

- **Commands** Tauri pour les requêtes/réponses, **events** pour les notifications, **channels** pour les flux (logs, sortie de processus).
- Le WebView parle à l'extension host via WebSocket local authentifié par jeton aléatoire (pas d'exposition réseau : `127.0.0.1` uniquement).
- Les capacités Tauri 2 (*capabilities/permissions*) restreignent ce que le WebView peut appeler.

### 3.2 Node.js embarqué

Les sidecars sont déclarés dans `bundle.externalBin`. Options :
- embarquer un binaire Node officiel (le plus fiable pour l'extension host, qui doit charger du code arbitraire) ;
- ou un exécutable autonome (`@yao-pkg/pkg`, Node SEA) pour OpenCode si nécessaire.

Impact : +40–60 Mo sur l'installeur. Acceptable et toujours bien en dessous d'Electron.

### 3.3 Risque WebView par plateforme

| OS | Moteur | Risque |
| --- | --- | --- |
| Windows | WebView2 (Chromium) | Faible |
| macOS | WKWebView (WebKit) | Moyen : différences de comportement avec Chromium |
| Linux | WebKitGTK | **Élevé** : performances plus faibles, Monaco et le preview Web peuvent souffrir |

Mesure : tests de performance Monaco sur les trois OS dès le prototype. Le preview Web de l'utilisateur peut, si besoin, s'ouvrir dans le navigateur système en plus du panneau intégré.

### 3.4 Version

Tauri 2.x stable (2.11 au 1ᵉʳ juillet 2026, une 2.12 annoncée **[À VÉRIFIER]**). On fixe la version mineure au démarrage de Phase 3.

---

## 4. Visual Preview Engine

### 4.1 Détection

Pipeline en Rust, par **adaptateurs** déclaratifs (un par écosystème) :

| Indice | Déduction |
| --- | --- |
| `package.json` → dépendances + scripts | Framework (Vite, Next, Nuxt, Angular, SvelteKit, Astro…) et commande (`dev`, `start`) |
| `bun.lock`, `pnpm-lock.yaml`, `yarn.lock`, `package-lock.json` | Gestionnaire de paquets |
| `Cargo.toml` (+ `tauri.conf.json`, `[[bin]]`) | `cargo run`, app Tauri, binaire |
| `pyproject.toml`, `requirements.txt`, `manage.py`, `app.py` | Django / Flask / FastAPI, venv |
| `pubspec.yaml` | Flutter (preview web via `flutter run -d web-server`) |
| `go.mod`, `pom.xml`, `build.gradle`, `*.csproj`, `composer.json` | Go, Java, .NET, PHP |

Chaque adaptateur déclare ses capacités : `edit`, `analyze`, `build`, `run`, `debug`, `test`, `preview(web|desktop|mobile)`.

### 4.2 Exécution

- Installation des dépendances **uniquement après confirmation** si le dossier `node_modules`/venv est absent.
- Ports : choisir un port libre, le passer via `PORT`/argument quand le framework le permet ; sinon lire le port dans la sortie du processus.
- Arbre de processus suivi (Job Objects sous Windows, groupes de processus sous Unix) pour tout arrêter proprement.
- Variables d'environnement par profil ; secrets injectés sans apparaître dans les logs.

### 4.3 Types de preview

- **Web** : MVP. Panneau intégré (WebView/iframe) sur `localhost`.
- **Desktop / mobile / graphique** : Phase 4. Lancement de la fenêtre native, émulateur ou capture ; pas d'édition visuelle.

---

## 5. Synchronisation Code ↔ Preview (Visual Editor)

C'est la fonction la plus innovante et la plus risquée après les extensions.

### 5.1 Principe

1. **Instrumentation au build** (mode dev uniquement) : un plugin Vite/Babel/SWC ajoute à chaque élément JSX/Vue un attribut `data-dc-loc="fichier:ligne:colonne"`.
2. **Script d'inspection** injecté dans le preview : survol, sélection, mesure, poignées de redimensionnement, envoi de l'élément sélectionné à l'IDE.
3. **Transformation AST** côté IDE : la modification visuelle devient une modification de l'AST du fichier source (ex. `ts-morph`/`recast` pour conserver le formatage), puis un **diff**.
4. **Confirmation** : aperçu temporaire → proposition de diff → validation → écriture. Historique Undo/Redo.

### 5.2 Styles

Le projet cible Tailwind en priorité : modifier une marge = remplacer une classe (`p-4` → `p-6`). C'est fiable et réversible. Pour le CSS classique / CSS-in-JS : édition de la règle si elle est localisable, sinon proposition de classe/attribut.

### 5.3 Limites à assumer (et afficher)

- Éléments générés dynamiquement (boucles, `map`) : la modification s'applique au template, donc à toutes les occurrences — l'interface doit le dire.
- Classes calculées (`clsx(cond && "…")`) : édition proposée, pas automatique.
- Composants de bibliothèques tierces : modification des props au point d'usage uniquement.
- Frameworks hors JSX/Vue/Svelte/HTML : pas d'édition visuelle au MVP.

---

## 6. AI Workspace

- **OpenCode** (MIT) : `opencode serve` démarre un serveur headless avec une spécification **OpenAPI 3.1** (`/doc`), un SDK JS officiel `@opencode-ai/sdk`, une authentification HTTP basique (`OPENCODE_SERVER_PASSWORD`). Multi-fournisseurs (dont modèles locaux via Ollama/LM Studio et compatibles OpenAI).
- **Attention** : OpenCode 2.0 a cassé la compatibilité des plugins et de l'API serveur 1.x. Fixer la version et isoler l'intégration derrière une interface `AiAgentProvider` interne pour pouvoir changer de moteur.
- **Permissions** : toute écriture de fichier, commande shell ou action réseau passe par le système de permissions de Design Code (allow/ask/deny par outil et par workspace), et toute modification est présentée en diff.
- **Contexte** : l'IDE fournit à l'agent la tâche courante, les fichiers liés, les erreurs du preview, les résultats de tests et les issues SonarQube (via des outils MCP exposés par le Core Engine).

---

## 7. Google Stitch

- Google propose un **serveur MCP distant** (`https://stitch.googleapis.com/mcp`, clé API via l'en-tête `X-Goog-Api-Key`) et un SDK officiel `google-labs-code/stitch-sdk` **[À VÉRIFIER sur la documentation Google]**.
- Exports disponibles : HTML/CSS, Figma, MCP. Conversion en composants React/Tailwind à faire par l'agent IA, avec diff et validation.
- **Phase 4** comme prévu : service expérimental (Google Labs) susceptible de changer.

---

## 8. Qualité du code — SonarQube

### 8.1 Stratégie hybride

| Niveau | Outil | Fréquence |
| --- | --- | --- |
| Immédiat | Tree-sitter (erreurs de syntaxe, complexité), diagnostics LSP, linters (ESLint, Ruff, Clippy…) | À chaque modification (debounce) |
| Serveur | SonarQube Server / SonarQube Cloud via `sonar-scanner` + API Web | À la demande, au commit, en CI |

On n'affirme jamais qu'une analyse SonarQube a eu lieu sans résultat réel de l'API.

### 8.2 API

- Endpoints historiques : `api/issues/search`, `api/measures/component`, `api/qualitygates/project_status`, `api/hotspots/search`.
- **Évolution** : sur SonarQube Cloud, les métriques par type (`bugs`, `vulnerabilities`, `code_smells`) et les champs `type`/`severity` sont dépréciés au profit des métriques « software quality » (`software_quality_reliability_issues`, `…_security_issues`, `…_maintainability_issues`). Des endpoints `api/measures/*`, `api/issues/*` sont listés dans les dépréciations Cloud. → Couche d'adaptation par version de serveur ; API v2 **[À VÉRIFIER]**.
- Authentification par jeton utilisateur stocké dans le trousseau de l'OS.
- Licences : SonarQube Community Build (LGPL) gratuit ; analyse de branches/PR = éditions payantes ou SonarQube Cloud (gratuit pour projets publics).

### 8.3 Option complémentaire

L'extension **SonarQube for IDE** (ex-SonarLint) en « connected mode » pourrait fournir l'analyse locale Sonar. **[À VÉRIFIER]** : sa licence et sa disponibilité sur Open VSX.

---

## 9. Tests automatisés

- Détection par adaptateur (configs `vitest.config.*`, `jest.config.*`, `playwright.config.*`, `pytest.ini`/`pyproject`, `Cargo.toml`, `pom.xml`…).
- **Format pivot des résultats** : JUnit XML (supporté par Vitest, Jest, Pytest, Playwright, JUnit, NUnit, Google Test ; `cargo test` via `cargo-nextest` ou conversion). Reporters JSON natifs quand ils sont plus riches.
- **Couverture** : LCOV et Cobertura comme formats pivots → affichage dans Monaco (décorations de lignes).
- Exécution isolée (processus enfant, timeout, annulation). Un test n'est marqué réussi que s'il a été exécuté et a renvoyé un résultat.
- Alternative à étudier : la **Testing API** des extensions VS Code (beaucoup d'extensions de test existent déjà) — gratuite si l'extension host fonctionne.

---

## 10. CI/CD et AutoDevOps

- **Modèle interne commun** (étapes, dépendances, conditions, cache, secrets) → générateurs/lecteurs par plateforme : GitHub Actions, GitLab CI, Azure Pipelines, Bitbucket, Jenkinsfile (déclaratif).
- **Synchronisation YAML** : bibliothèque qui conserve commentaires et formatage (`yaml` de eemeli en mode Document/CST). Les constructions non représentables dans le builder visuel restent éditables en texte et sont marquées comme telles.
- **Exécutions** : API REST GitHub Actions, API GitLab Pipelines, API Jenkins, Azure DevOps ; logs par étape ; jetons dans le trousseau.
- **Local** : `act` (GitHub Actions) et `gitlab-ci-local` pour tester sans pousser — à évaluer.
- **Docker** : API Docker Engine (socket / named pipe) via la crate `bollard`.
- Règle : aucune écriture de fichier de pipeline ni déploiement sans diff + confirmation ; production toujours confirmée explicitement.

---

## 11. Gestionnaire de tâches

- Stockage SQLite local ; schéma prévu pour la synchronisation future (identifiants UUID v7, horodatages, journal d'événements).
- Liens typés `task_links(task_id, kind, target)` avec `kind ∈ {file, folder, symbol, branch, commit, test, sonar_issue, pipeline_run, preview_element}`.
- Symboles résolus par Tree-sitter (robustes aux déplacements de lignes) plutôt que par numéro de ligne seul.
- **Start Task** orchestré par le Core Engine (statut → branche `feat/…` → fichiers → contexte IA → preview → tests).

---

## 12. Distribution multiplateforme

| OS | Formats Tauri | Signature |
| --- | --- | --- |
| Windows | NSIS `.exe`, MSI ; x64 et ARM64 | Authenticode (certificat payant ou Azure Trusted Signing). Sans signature : alerte SmartScreen. |
| macOS | `.dmg`, `.app` ; Apple Silicon et Intel (ou universel) | Compte Apple Developer payant (99 $/an) requis pour signer et notariser. |
| Linux | AppImage, `.deb`, `.rpm` | Signature GPG optionnelle |

- CI : **tauri-action** sur GitHub Actions (matrice Windows/macOS/Linux) → brouillon de GitHub Release.
- Mises à jour : **plugin updater** de Tauri, signé par une clé privée stockée en secret GitHub ; la clé publique est intégrée à l'application.
- Le site officiel lit les GitHub Releases pour afficher version, taille, date, sommes de contrôle — aucun lien si aucun fichier n'existe.

---

## 13. Licences

| Composant | Licence | Remarque |
| --- | --- | --- |
| Design Code | MIT | Dépôt actuel |
| Tauri | MIT / Apache-2.0 | |
| Monaco, Code OSS, monaco-vscode-api | MIT | Ne pas réutiliser la marque ni les icônes VS Code |
| Eclipse Theia (si plan B) | EPL-2.0 | Compatible avec un usage comme dépendance ; les fichiers Theia modifiés restent sous EPL |
| Tree-sitter | MIT | Grammaires : licences individuelles (majoritairement MIT) |
| OpenCode | MIT | |
| SQLite | Domaine public | |
| SonarQube Community Build | LGPL-3.0 | Utilisé via son API, pas embarqué |
| Extensions | Licence propre à chacune | Les extensions Microsoft propriétaires sont exclues |

---

## 14. Risques et dépendances (par ordre de criticité)

| # | Risque | Impact | Mitigation |
| --- | --- | --- | --- |
| 1 | Extension host hors VS Code incomplet | Élevé — exigence fondamentale | Prototype §2.5 en tout premier ; plan B Theia |
| 2 | Performance WebKitGTK (Linux) | Moyen à élevé | Mesures dès le prototype ; preview externe possible |
| 3 | Synchronisation visuelle → code sur cas réels | Élevé (fonction phare) | Commencer par React + Tailwind + Vite uniquement ; limites affichées |
| 4 | Ampleur du périmètre (15 modules) pour un développeur seul | Très élevé | MVP strictement séquencé ; chaque module livrable seul |
| 5 | Ruptures d'API externes (OpenCode 2.x, SonarQube Cloud, Stitch) | Moyen | Interfaces d'adaptation internes, versions figées |
| 6 | Coûts de signature (Apple, Windows) | Moyen | Builds non signés en pré-version, signature avant 1.0 |
| 7 | Sécurité : exécution de code de projet et d'extensions | Élevé | Workspace trust (mode restreint pour les dossiers non approuvés), permissions, isolation des processus |

---

## 15. Questions ouvertes (à trancher par le porteur du projet)

1. **Plateforme prioritaire** pour le MVP : Windows seul d'abord, ou les trois dès le départ ?
2. **Gestionnaire de paquets** du monorepo : **bun** (décidé le 3 décembre 2026).
3. **Signature** : budget prévu pour Apple Developer / certificat Windows, ou builds non signés au départ ?
4. **Fournisseurs IA** par défaut : modèles locaux (Ollama) en premier, ou fournisseurs cloud avec clé utilisateur ?

---

## 16. Prochaine étape — Phase 2

1. Prototype technique d'extension host (§2.5) sur une branche `feat/prototype-extension-host`.
2. Document d'architecture : modules, contrats IPC Rust ↔ React, schéma SQLite, modèle de permissions → [phase-2-architecture.md](phase-2-architecture.md).
3. ADR (Architecture Decision Records) → [docs/adr](adr/README.md).

---

## Sources

- Theia — installation des extensions VS Code et niveau d'API : https://theia-ide.org/docs/user_install_vscode_extensions/
- Comparateur d'API VS Code / Theia : https://github.com/eclipse-theia/vscode-theia-comparator
- « Why Cursor, Windsurf and co fork VS Code, but shouldn't » (Eclipse) : https://blogs.eclipse.org/post/thomas-froment/why-cursor-windsurf-and-co-fork-vs-code-shouldnt
- Conditions du Visual Studio Marketplace : https://www-1.nuget.org/policies/Terms
- Licence C# Dev Kit : https://marketplace.visualstudio.com/items/ms-dotnettools.csdevkit/license
- Open VSX : https://en.wikipedia.org/wiki/Open_VSX
- monaco-vscode-api : https://www.npmjs.com/package/@codingame/monaco-vscode-api
- Tauri — versions : https://v2.tauri.app/release/
- OpenCode — serveur : https://opencode.ai/docs/server
- OpenCode 2.0 (The New Stack) : https://thenewstack.io/?p=22840157
- Stitch SDK : https://github.com/google-labs-code/stitch-sdk
- Guide Stitch MCP (source secondaire) : https://aiidelist.com/blog/stitch-mcp-server-guide.md
- SonarQube Cloud — dépréciations : https://docs.sonarsource.com/sonarqube-cloud/deprecations-and-removals/
- SonarQube Server — définitions des métriques : https://docs.sonarsource.com/sonarqube-server/user-guide/code-metrics/metrics-definition
