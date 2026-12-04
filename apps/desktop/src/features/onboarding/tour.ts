/**
 * Prise en main : visite guidée (pas à pas sur l'interface), écran de bienvenue au premier lancement
 * et nouveautés à chaque mise à jour.
 */
import { useSyncExternalStore } from "react";

export type TourStep = {
  /** Élément ciblé (attribut `id` de `TourSpot`). */
  target: string;
  title: string;
  text: string;
};

export const TOUR: TourStep[] = [
  {
    target: "rail.files",
    title: "Fichiers",
    text: "L'explorateur et l'éditeur du projet. Ctrl+P ouvre un fichier par son nom, Ctrl+S enregistre.",
  },
  { target: "rail.search", title: "Recherche", text: "Cherchez un texte dans tout le projet (Ctrl+Maj+F). Le .gitignore est respecté." },
  {
    target: "rail.preview",
    title: "Aperçu et éditeur visuel",
    text: "Lancez le site du projet ici, puis cliquez sur un élément de la page pour modifier ses classes Tailwind sans chercher dans le code.",
  },
  {
    target: "rail.tasks",
    title: "Tâches",
    text: "Un tableau Kanban lié au projet : chaque tâche peut créer sa branche Git et pointer vers des fichiers.",
  },
  {
    target: "rail.git",
    title: "Git",
    text: "Fichiers modifiés, diff côte à côte, commit et historique (Ctrl+Maj+G). L'IA peut rédiger le message de commit.",
  },
  {
    target: "rail.tests",
    title: "Tests",
    text: "Vitest, Jest, bun test ou cargo test : lancez-les et allez directement à la ligne qui échoue.",
  },
  {
    target: "rail.quality",
    title: "Qualité du code",
    text: "Lance les analyseurs déjà configurés dans le projet (ESLint, TypeScript, cargo clippy) et liste les problèmes par fichier. L'IA peut proposer la correction.",
  },
  {
    target: "rail.ci",
    title: "CI/CD",
    text: "Suivez les exécutions GitHub Actions du dépôt, relancez les jobs en échec, ou créez un workflow adapté au projet.",
  },
  {
    target: "rail.extensions",
    title: "Extensions",
    text: "Les extensions VS Code du registre Open VSX : thèmes, langages, outils (Ctrl+Maj+X).",
  },
  {
    target: "header.agent",
    title: "Agent IA",
    text: "Discutez avec un agent de code qui lit le projet, propose des modifications et lance des commandes, toujours avec votre accord (Ctrl+L). Des modèles gratuits marchent sans clé ; vous pouvez ajouter les vôtres.",
  },
  {
    target: "header.palette",
    title: "Toutes les commandes",
    text: "Ctrl+Maj+P (ou F1) : toutes les actions de Design Code et des extensions, au clavier.",
  },
  {
    target: "rail.help",
    title: "Aide",
    text: "Relancez cette visite, revoyez les nouveautés ou les raccourcis clavier à tout moment depuis ce bouton.",
  },
];

const KEY_ONBOARDED = "dc.onboarding.done";
const KEY_VERSION = "dc.lastVersion";

let step: number | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export const tour = {
  start() {
    step = 0;
    emit();
  },
  next() {
    if (step === null) return;
    step = step + 1 < TOUR.length ? step + 1 : null;
    if (step === null) localStorage.setItem(KEY_ONBOARDED, "1");
    emit();
  },
  previous() {
    if (step !== null && step > 0) {
      step -= 1;
      emit();
    }
  },
  stop() {
    step = null;
    localStorage.setItem(KEY_ONBOARDED, "1");
    emit();
  },
  subscribe(l: () => void) {
    listeners.add(l);
    return () => void listeners.delete(l);
  },
  get: () => step,
};

export function useTourStep() {
  return useSyncExternalStore(tour.subscribe, tour.get);
}

/** Ce qu'il faut montrer au démarrage. */
export function startupScreen(): "welcome" | "whatsNew" | null {
  const last = localStorage.getItem(KEY_VERSION);
  if (!localStorage.getItem(KEY_ONBOARDED)) return "welcome";
  if (last !== __APP_VERSION__ && WHATS_NEW.some((n) => n.version === __APP_VERSION__)) return "whatsNew";
  return null;
}

/** À appeler une fois l'écran de démarrage fermé. */
export function markSeen(onboarded: boolean) {
  localStorage.setItem(KEY_VERSION, __APP_VERSION__);
  if (onboarded) localStorage.setItem(KEY_ONBOARDED, "1");
}

/** Nouveautés par version (la plus récente d'abord). Uniquement ce qui existe vraiment dans l'application. */
export const WHATS_NEW: { version: string; items: { title: string; text: string }[] }[] = [
  {
    version: "0.17.0",
    items: [
      {
        title: "Qualité du code",
        text: "Nouvelle vue Qualité : ESLint, TypeScript et cargo clippy, déjà configurés dans le projet, sont lancés en un clic. Les problèmes sont regroupés par fichier, filtrables par gravité, et « Corriger avec l'IA » propose la correction.",
      },
      {
        title: "CI/CD avec GitHub Actions",
        text: "Nouvelle vue CI/CD : exécutions du dépôt, jobs et étapes en échec, journal, relance des échecs. « Créer un workflow » prépare un fichier adapté au projet (installation, lint, types, tests, build), montré en diff avant écriture.",
      },
    ],
  },
  {
    version: "0.16.0",
    items: [
      {
        title: "Mises à jour automatiques",
        text: "Design Code vérifie au démarrage (puis toutes les 6 heures) si une nouvelle version existe et vous la propose. L'installeur est signé : sa signature est vérifiée avant l'installation, puis l'application redémarre.",
      },
      {
        title: "Rechercher des mises à jour",
        text: "À tout moment depuis le menu Aide (?) en bas du rail. L'installation attend que vos fichiers ouverts soient enregistrés.",
      },
    ],
  },
  {
    version: "0.15.0",
    items: [
      {
        title: "Agent IA",
        text: "Un panneau de discussion à droite (Ctrl+L) : en mode Agent il lit et modifie le projet et lance des commandes, chaque action étant soumise à votre accord ; en mode Discussion il répond sans rien modifier.",
      },
      {
        title: "Modèles gratuits, sans clé",
        text: "Pollinations marche sans compte ; Ollama et LM Studio font tourner les modèles sur votre ordinateur. Groq, OpenRouter, Gemini, Mistral, Cerebras, GitHub Models et Hugging Face ont des offres gratuites avec une clé ; OpenAI, Anthropic, DeepSeek ou toute API compatible OpenAI avec la vôtre.",
      },
      {
        title: "Un modèle par tâche",
        text: "Choisissez un modèle différent pour l'agent, la discussion, l'explication des erreurs et les messages de commit.",
      },
      {
        title: "L'IA dans Git et les tests",
        text: "« Rédiger avec l'IA » propose le message de commit ; « Expliquer avec l'IA » analyse un test en échec.",
      },
      {
        title: "Prise en main",
        text: "Visite guidée de l'interface et cette page des nouveautés, disponibles à tout moment dans le menu Aide (?).",
      },
      {
        title: "Correction",
        text: "La vue choisie (Git, Tests, Aperçu…) est conservée quand la fenêtre se recharge, au lieu de revenir sur Fichiers.",
      },
    ],
  },
];
