/**
 * Demandes adressées au panneau de l'agent depuis le reste de l'application
 * (« Expliquer avec l'IA » dans les tests, raccourci Ctrl+L…).
 */
import type { AiTask } from "./settings";

export type AgentRequest = { task: AiTask; prompt: string; title?: string };

type Listener = (r: AgentRequest | null) => void;
const listeners = new Set<Listener>();

export const agentBus = {
  /** Ouvre le panneau et lance une nouvelle conversation avec `prompt`. */
  ask(request: AgentRequest) {
    listeners.forEach((l) => l(request));
  },
  /** Ouvre (ou ferme) le panneau sans rien envoyer. */
  toggle() {
    listeners.forEach((l) => l(null));
  },
  subscribe(l: Listener) {
    listeners.add(l);
    return () => void listeners.delete(l);
  },
};
