# 0002 — Extension Host : serveur REH de VSCodium

**Statut** : Acceptée — 3 décembre 2026 (validée par le [prototype](../prototype-extension-host.md) sur Windows)

## Contexte
Exécuter des extensions VS Code exige un Extension Host Node.js et le protocole RPC de VS Code. Le serveur VS Code de Microsoft est sous une licence réservée à ses produits.

## Décision
Utiliser le **serveur REH (Remote Extension Host) de VSCodium** (MIT), lancé par Rust en sidecar :
- `127.0.0.1`, port libre, jeton de connexion aléatoire par session ;
- origine du WebView déclarée dans `product.json` (`webEndpointUrlTemplate`) pour le CORS ;
- rattaché à un Job Object (Windows) pour mourir avec l'application ;
- le client se connecte comme à un « serveur distant » (`vscode-remote://`).

Le REH fournit aussi le système de fichiers, le terminal (pty) et la recherche à l'éditeur.

## Conséquences
- ➕ Compatibilité réelle : thème, extension LSP et extension d'interface validés.
- ➖ ≈ 80 Mo de plus dans l'installeur (Node inclus).
- ➖ Le client et le serveur doivent viser le même commit VS Code. Aujourd'hui : client 1.142 / serveur 1.143, commit réécrit dans `product.json`. **À faire** : compiler le REH VSCodium à la version exacte du client en CI.
- ➖ Arrêt garanti du sidecar à implémenter pour Linux (`PR_SET_PDEATHSIG`) et macOS.
