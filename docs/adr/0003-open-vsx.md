# 0003 — Registre d'extensions : Open VSX

**Statut** : Acceptée — 3 décembre 2026

## Contexte
Les conditions du Visual Studio Marketplace réservent son usage aux produits Microsoft ; certaines extensions Microsoft (C# Dev Kit, Pylance, Remote-SSH, Live Share, Copilot) ont des licences limitées à VS Code.

## Décision
- Registre par défaut : **Open VSX** (`https://open-vsx.org`), URL configurable (instance privée possible).
- Jamais d'accès au Visual Studio Marketplace.
- Installation depuis un `.vsix` possible, avec avertissement : la licence de l'extension relève de l'utilisateur.
- Les extensions propriétaires Microsoft ne sont jamais proposées ; des alternatives libres sont suggérées (basedpyright, csharp-ls…).

## Conséquences
- ➕ Aucun risque juridique.
- ➖ Certaines extensions populaires sont absentes ou en retard sur Open VSX.
