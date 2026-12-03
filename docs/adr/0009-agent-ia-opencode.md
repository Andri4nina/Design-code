# 0009 — Agent IA : OpenCode derrière `AiAgentProvider`

**Statut** : Proposée — 3 décembre 2026 (mise en œuvre en Phase 4)

## Contexte
OpenCode (MIT) fournit un serveur headless (`opencode serve`, API OpenAPI 3.1) multi-fournisseurs. Sa version 2.0 a cassé l'API 1.x.

## Décision
- OpenCode en sidecar local, version figée.
- Accès uniquement via une interface interne **`AiAgentProvider`** (démarrer une session, envoyer un message, recevoir les modifications proposées) pour pouvoir changer de moteur.
- Toute écriture, commande ou action réseau de l'agent passe par la politique de permissions ([0007](0007-permissions-et-confiance.md)) et est présentée en diff.

## Question ouverte
Fournisseur par défaut : modèles locaux (Ollama) ou fournisseur cloud avec clé de l'utilisateur.
