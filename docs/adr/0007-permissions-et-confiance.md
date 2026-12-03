# 0007 — Confiance du workspace et permissions allow/ask/deny

**Statut** : Acceptée — 3 décembre 2026 (confiance du workspace en place en M2 ; politique allow/ask/deny à venir)

## Contexte
Design Code exécute du code qui n'est pas le sien : extensions, scripts du projet, agent IA. La spec interdit toute écriture ou tout déploiement sans validation.

## Décision
1. **Confiance du workspace** demandée à la première ouverture. Dossier non approuvé : édition possible, extensions de code désactivées, pas de lancement du projet, pas d'action de l'IA.
2. **Politique** `(sujet, action, portée) → allow | ask | deny`, stockée par workspace. Sujets : `ai`, `visual_editor`, `ci_builder`, `user_script`. Actions : `fs.write`, `process.run`, `net`, `git.push`, `deploy`.
3. Défaut : tout en `ask`. `deploy` vers la production ne peut jamais passer en `allow`.
4. `ask` affiche le **diff** ou la **commande exacte** avant toute exécution.
5. Les gestes directs de l'utilisateur (taper dans le terminal, enregistrer un fichier) ne sont pas soumis à la politique.

## Conséquences
- ➕ Une seule porte (`perms::check` dans `dc-core`) pour toutes les actions automatisées.
- ➖ Les extensions VS Code s'exécutent dans le REH et ne passent pas par cette porte : seule la confiance du workspace les limite (comme dans VS Code).
