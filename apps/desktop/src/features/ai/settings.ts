/**
 * Réglages de l'IA propres à l'interface (rien de secret : les clés sont dans le trousseau, côté Rust).
 *
 * Chaque tâche a son propre modèle : un petit modèle rapide pour les messages de commit, un modèle plus
 * fort pour l'agent qui modifie le code, etc.
 */
import { useSyncExternalStore } from "react";

export type AiTask = "chat" | "agent" | "commit" | "explain";

export const AI_TASKS: { id: AiTask; label: string; description: string }[] = [
  { id: "agent", label: "Agent", description: "Lit, modifie les fichiers et lance des commandes (avec votre accord)" },
  { id: "chat", label: "Discussion", description: "Répond aux questions sur le code, sans rien modifier" },
  { id: "explain", label: "Explication d'erreurs", description: "Explique un test en échec ou une erreur" },
  { id: "commit", label: "Messages de commit", description: "Rédige le message à partir des fichiers indexés" },
];

export type Assignment = { provider: string; model: string };

type Settings = {
  tasks: Record<AiTask, Assignment>;
  /** Fournisseurs en ligne acceptés (le code envoyé quitte l'ordinateur). */
  consent: Record<string, boolean>;
};

/** Par défaut : Pollinations, gratuit sans compte ni clé. */
const NATIVE: Assignment = { provider: "pollinations", model: "openai" };

const KEY = "dc.ai.settings";
const listeners = new Set<() => void>();

function load(): Settings {
  const base: Settings = {
    tasks: { chat: NATIVE, agent: NATIVE, commit: NATIVE, explain: NATIVE },
    consent: {},
  };
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "null") as Partial<Settings> | null;
    if (!saved) return base;
    return { tasks: { ...base.tasks, ...saved.tasks }, consent: { ...saved.consent } };
  } catch {
    return base;
  }
}

let current = load();

function save(next: Settings) {
  current = next;
  localStorage.setItem(KEY, JSON.stringify(next));
  listeners.forEach((l) => l());
}

export const aiSettings = {
  get: () => current,
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  setTask(task: AiTask, assignment: Assignment) {
    save({ ...current, tasks: { ...current.tasks, [task]: assignment } });
  },
  setConsent(provider: string) {
    save({ ...current, consent: { ...current.consent, [provider]: true } });
  },
};

export function useAiSettings() {
  return useSyncExternalStore(aiSettings.subscribe, aiSettings.get);
}
