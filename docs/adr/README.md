# ADR — Architecture Decision Records

Une décision = un fichier `NNNN-titre.md`, jamais réécrit : une décision remplacée reçoit le statut **Remplacée par NNNN** et une nouvelle ADR est créée.

Format : Contexte · Décision · Conséquences · Statut.

| # | Décision | Statut |
| --- | --- | --- |
| [0001](0001-base-tauri-react-monaco-vscode-api.md) | Tauri 2 + React + monaco-vscode-api, shell écrit par nous | Acceptée |
| [0002](0002-extension-host-reh-vscodium.md) | Extension Host = serveur REH de VSCodium en sidecar | Acceptée |
| [0003](0003-open-vsx.md) | Open VSX, jamais le Visual Studio Marketplace | Acceptée |
| [0004](0004-bun.md) | bun comme gestionnaire de paquets | Acceptée |
| [0005](0005-sqlite-et-trousseau.md) | SQLite pour les données, trousseau de l'OS pour les secrets | Acceptée |
| [0006](0006-core-rust-sans-tauri.md) | Logique métier dans une crate `dc-core` indépendante de Tauri | Acceptée |
| [0007](0007-permissions-et-confiance.md) | Confiance du workspace + politique allow/ask/deny | Proposée |
| [0008](0008-tailwind-uniquement.md) | Tailwind CSS uniquement | Acceptée |
| [0009](0009-agent-ia-opencode.md) | Agent IA OpenCode derrière une interface `AiAgentProvider` | Proposée |
| [0010](0010-branches-et-versions.md) | Branches, fusion directe sans PR, tags SemVer | Acceptée |
