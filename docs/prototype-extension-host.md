# Prototype — Extension Host (Phase 2, étape 1)

> Branche : `feat/prototype-extension-host` · Code : `apps/desktop` · Testé le 3 décembre 2026 sur Windows 10 (WebView2)
> Objectif (cf. [étude technique §2.5](phase-1-etude-technique.md#25-prototype-obligatoire-début-de-phase-2)) : prouver qu'une application Tauri 2 + React peut exécuter de vraies extensions VS Code.

## Verdict

**Réussi sur Windows.** L'option C de l'étude technique (Tauri + React + monaco-vscode-api + Extension Host Node en sidecar) est viable : les trois catégories d'extensions testées fonctionnent dans la vraie fenêtre Tauri. Le plan B (Theia) n'est pas nécessaire à ce stade. Linux et macOS restent à tester.

![Prototype dans la fenêtre Tauri](images/prototype-extension-host-tauri.png)

## Architecture du prototype

```
Tauri (Rust)  ── lance ──►  node.exe out/server-main.js   (serveur VSCodium REH, MIT)
   │  Job Object Windows        --host 127.0.0.1 --port <libre> --connection-token <aléatoire>
   │ commande ext_host_info                  ▲
   ▼                                         │ WebSocket (protocole remote de VS Code)
WebView React ── monaco-vscode-api v38 ──────┘  + /vscode-remote-resource (CORS : origine du WebView)
```

- `src-tauri/src/ext_host.rs` : démarrage du serveur, port libre, jeton UUID, origine autorisée, sortie du serveur → journal, attente du port, Job Object, arrêt à la fermeture.
- `src/editor/setup.ts` : services VS Code (configuration, éditeurs, raccourcis, langages, modèles, stockage, TextMate, thèmes) ; en mode distant, *remote agent* + dossier `vscode-remote://127.0.0.1:<port>/…`.
- `src/App.tsx` : éditeur + panneau listant les extensions réellement chargées (intégrées / installées, exécutées dans Node, activées, erreurs).
- `scripts/fetch-ext-host.mjs` : téléchargement du serveur VSCodium, vérification SHA-256, alignement du commit, installation des extensions de test depuis Open VSX.

## Résultats

| Test | Résultat | Vérifié dans |
| --- | --- | --- |
| Monaco + services VS Code dans le WebView | ✅ | Navigateur et fenêtre Tauri |
| Thème et grammaires intégrés (Python, TS, Rust, JSON) | ✅ | Navigateur |
| Démarrage du sidecar par Rust (port libre, jeton) | ✅ ~1 s (40 s pendant une compilation Rust en parallèle) | Fenêtre Tauri (journal) |
| Connexion à l'Extension Host Node | ✅ 41 extensions (3 installées + 38 intégrées à VSCodium) | Fenêtre Tauri |
| Lecture des fichiers du disque via le serveur | ✅ `vscode-remote://…/prototype-fixtures/*.{py,ts,rs,yaml}` | Fenêtre Tauri |
| **Thème Open VSX** `zhuangtongfa.material-theme` | ✅ « One Dark Pro » appliqué | Fenêtre Tauri (capture) |
| **Extension LSP** `redhat.vscode-yaml` | ✅ coloration YAML + diagnostic « Map keys must be unique » (l.7) | Fenêtre Tauri (capture) |
| **Extension d'interface** `usernamehw.errorlens` | ✅ message de l'erreur affiché en ligne | Fenêtre Tauri (capture) |
| Arrêt brutal de l'application | ✅ aucun serveur orphelin (Job Object) | Windows |
| Linux (WebKitGTK), macOS (WKWebView) | ⏳ non testé (pas de machine) | — |

## Problèmes rencontrés et solutions

| # | Problème | Solution |
| --- | --- | --- |
| 1 | La doc de monaco-vscode-api utilise le serveur VS Code de Microsoft, dont la licence le réserve aux produits Microsoft. | Serveur **REH de VSCodium** (MIT). |
| 2 | Le serveur refuse un client dont le commit VS Code diffère. Aucune version de monaco-vscode-api ne correspond au dernier VSCodium (1.143). | monaco-vscode-api **v38** (VS Code 1.142.0) + VSCodium **1.143.17232**, commit du serveur aligné sur le client dans `product.json`. **Risque** : écart d'une version mineure ; à terme, compiler le REH à la version exacte. |
| 3 | Vite 8 (Rolldown) : le plugin esbuild de monaco-vscode-api ne fonctionne plus. | Paquets `@codingame/*`, `monaco-editor`, `vscode` exclus de la pré-optimisation. |
| 4 | CORS : le WebView ne pouvait pas lire grammaires/thèmes des extensions servis par le serveur. | Le serveur autorise l'origine dérivée de `webEndpointUrlTemplate` ; Rust y écrit l'origine du WebView avant chaque lancement. |
| 5 | Error Lens actif mais invisible : les extensions ne « voyaient » pas l'éditeur. | Ajout de l'*editor service override*. |
| 6 | Erreur `ExtensionStorageService` (état des extensions). | Ajout du *storage service override*. |
| 7 | Arrêt brutal de l'app → serveur Node orphelin. | **Job Object** Windows « kill on close » rattaché dès le lancement. Linux/macOS : à faire (`PR_SET_PDEATHSIG` / surveillance du parent). |
| 8 | Le libellé du worker d'édition diffère selon le contexte. | Worker d'édition par défaut pour tout libellé inconnu. |

## Limites connues (à traiter en Phase 3)

- Ouverture d'un autre fichier à la demande d'une extension (ex. « aller à la définition » vers un autre fichier) : non gérée (`openEditor` renvoie `undefined`).
- Avertissement `vscode://schemas-associations/` de `vscode.json-language-features` (schéma non pris en charge par le service de fichiers).
- En dev, si la fenêtre s'ouvre pendant l'optimisation des dépendances par Vite, la page reste vide : recharger.
- Le prototype ouvre le dossier `prototype-fixtures` (variable `DESIGN_CODE_WORKSPACE` pour en choisir un autre).
- Production : le serveur VSCodium devra être embarqué comme ressource Tauri (≈ 80 Mo) et son chemin résolu via le dossier des ressources.

## Lancer le prototype

```powershell
cd apps/desktop; npm install
```

```powershell
npm run ext-host:fetch
```

```powershell
npm run tauri dev
```

Sans `ext-host:fetch`, l'application démarre en **mode local** (éditeur et thèmes, sans extensions Node). `npm run tauri:debug` active en plus le débogage distant du WebView (port 9223).
