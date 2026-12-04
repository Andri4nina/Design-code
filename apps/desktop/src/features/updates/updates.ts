/**
 * Mises à jour de l'application : vérification au démarrage puis toutes les 6 heures, ou à la
 * demande (menu Aide). Le téléchargement, la vérification de la signature et l'installation sont
 * faits côté Rust ; rien n'est installé sans le clic de l'utilisateur.
 */
import { useSyncExternalStore } from "react";

import { errorMessage, ipc, type UpdateInfo } from "../../ipc";

export type UpdateState =
  | { kind: "idle" }
  | { kind: "checking" }
  | { kind: "upToDate" }
  | { kind: "available"; info: UpdateInfo; problem?: string }
  | { kind: "installing"; info: UpdateInfo; received: number; total: number | null; verified: boolean }
  | { kind: "error"; message: string };

const FIRST_CHECK_MS = 8_000;
const EVERY_MS = 6 * 60 * 60 * 1000;

let state: UpdateState = { kind: "idle" };
/** La vérification a été demandée par l'utilisateur : afficher aussi « à jour » et les erreurs. */
let manual = false;
/** Version écartée avec « Plus tard » : pas reproposée avant le prochain lancement. */
let dismissed: string | null = null;
/** Nombre de fichiers ouverts non enregistrés (fourni par l'espace de travail, s'il est ouvert). */
let unsavedProbe: () => number = () => 0;
/** Une autre fenêtre (accueil, nouveautés, visite guidée) est ouverte : la nôtre attend. */
let held = false;
const listeners = new Set<() => void>();

function set(next: UpdateState) {
  state = next;
  listeners.forEach((l) => l());
}

export const updates = {
  get: () => state,
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  isHeld: () => held,
  setHeld(value: boolean) {
    if (held === value) return;
    held = value;
    listeners.forEach((l) => l());
  },
  setUnsavedProbe(probe: () => number) {
    unsavedProbe = probe;
    return () => {
      if (unsavedProbe === probe) unsavedProbe = () => 0;
    };
  },

  async check(byUser: boolean) {
    if (state.kind === "checking" || state.kind === "installing") return;
    manual = byUser;
    if (byUser) set({ kind: "checking" });
    try {
      const info = await ipc.updateCheck();
      if (info && (byUser || info.version !== dismissed)) set({ kind: "available", info });
      else set(byUser ? { kind: "upToDate" } : { kind: "idle" });
    } catch (e) {
      // Vérification automatique hors ligne ou sans release : silencieux.
      set(manual ? { kind: "error", message: errorMessage(e) } : { kind: "idle" });
    }
  },

  async install() {
    if (state.kind !== "available") return;
    const info = state.info;
    const unsaved = unsavedProbe();
    if (unsaved > 0) {
      set({
        kind: "available",
        info,
        problem:
          unsaved > 1
            ? `${unsaved} fichiers ouverts ne sont pas enregistrés : enregistrez-les (Ctrl+S) ou fermez-les avant d'installer.`
            : "Un fichier ouvert n'est pas enregistré : enregistrez-le (Ctrl+S) ou fermez-le avant d'installer.",
      });
      return;
    }
    set({ kind: "installing", info, received: 0, total: null, verified: false });
    try {
      // En cas de succès l'application redémarre : la promesse ne se résout pas.
      await ipc.updateInstall((p) => {
        if (state.kind !== "installing") return;
        if (p.kind === "download") set({ ...state, received: p.received, total: p.total });
        else set({ ...state, verified: true });
      });
    } catch (e) {
      set({ kind: "available", info, problem: `Installation impossible : ${errorMessage(e)}` });
    }
  },

  /** Ferme la fenêtre ; « Plus tard » écarte la version jusqu'au prochain lancement. */
  close() {
    if (state.kind === "installing") return;
    if (state.kind === "available") dismissed = state.info.version;
    set({ kind: "idle" });
  },

  /** Vérifications automatiques ; renvoie la fonction d'arrêt. */
  schedule() {
    const first = window.setTimeout(() => void updates.check(false), FIRST_CHECK_MS);
    const every = window.setInterval(() => void updates.check(false), EVERY_MS);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(every);
    };
  },
};

export function useUpdates() {
  return useSyncExternalStore(updates.subscribe, updates.get);
}

export function useUpdatesHeld() {
  return useSyncExternalStore(updates.subscribe, updates.isHeld);
}
