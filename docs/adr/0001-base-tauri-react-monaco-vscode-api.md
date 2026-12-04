# 0001 — Tauri 2 + React + monaco-vscode-api

**Statut** : Acceptée — 3 décembre 2026

## Contexte
La spec exige un IDE léger, construit avec Tauri, qui ne soit pas « un autre VS Code », mais compatible avec ses extensions. Options étudiées : fork de Code OSS, Eclipse Theia, Tauri + React + services VS Code réutilisés ([étude §1](../phase-1-etude-technique.md#1-base-technique--code-oss-vs-eclipse-theia-vs-tauri)).

## Décision
Application **Tauri 2** ; interface **React + Vite** écrite par nous ; éditeur **Monaco** avec les services VS Code de **`@codingame/monaco-vscode-api`** (thèmes, langages, extensions, fichiers, terminal, recherche). Les paquets `views`/`workbench`, qui reproduisent l'interface de VS Code, ne sont pas utilisés.

## Conséquences
- ➕ Empreinte légère (WebView système), liberté totale d'interface, licences MIT.
- ➕ Réutilisation du code VS Code là où il est mature.
- ➖ Les vues contribuées par les extensions (arbres, webviews) devront être rendues par notre shell.
- ➖ Dépendance forte à monaco-vscode-api (versions alignées sur VS Code) : versions figées et montées volontairement.
- Plan B en cas d'échec : plugin host de Theia. Non nécessaire à ce jour (prototype réussi sur Windows).
