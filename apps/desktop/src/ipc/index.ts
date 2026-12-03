// Client typé des commandes Rust (src-tauri/src/commands).
// Les types viennent de `./generated`, produits par `cargo test -p dc-core` : ne pas les écrire à la main.
import { invoke } from "@tauri-apps/api/core";

import type { ExtHostInfo } from "./generated/ExtHostInfo";
import type { IpcError } from "./generated/IpcError";
import type { Workspace } from "./generated/Workspace";

export type { ExtHostInfo, IpcError, Workspace };

/** Vrai si l'erreur vient d'une commande Rust (forme `{ code, message }`). */
export function isIpcError(e: unknown): e is IpcError {
  return (
    typeof e === "object" &&
    e !== null &&
    typeof (e as IpcError).code === "string" &&
    typeof (e as IpcError).message === "string"
  );
}

export const ipc = {
  extHostInfo: () => invoke<ExtHostInfo>("ext_host_info"),
  workspaceCurrent: () => invoke<Workspace | null>("workspace_current"),
  workspaceOpen: (path: string) => invoke<Workspace>("workspace_open", { path }),
  workspaceClose: () => invoke<void>("workspace_close"),
  workspaceRecent: (limit = 20) => invoke<Workspace[]>("workspace_recent", { limit }),
  workspaceSetTrust: (id: string, trusted: boolean) =>
    invoke<Workspace>("workspace_set_trust", { id, trusted }),
};

/** Message lisible d'une erreur quelconque (commande Rust, exception JS…). */
export function errorMessage(e: unknown): string {
  if (isIpcError(e)) return e.message;
  if (e instanceof Error) return e.message;
  return String(e);
}
