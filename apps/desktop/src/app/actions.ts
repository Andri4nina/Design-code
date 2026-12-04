// Actions sur le workspace. Changer de dossier recharge la page : les services VS Code
// ne s'initialisent qu'une fois et l'éditeur doit se reconnecter au nouveau dossier.
import { open } from "@tauri-apps/plugin-dialog";

import { ipc } from "../ipc";

export async function openFolderDialog(): Promise<boolean> {
  const path = await open({ directory: true, multiple: false, title: "Ouvrir un dossier" });
  if (typeof path !== "string") return false;
  await openFolder(path);
  return true;
}

export async function openFolder(path: string) {
  await ipc.workspaceOpen(path);
  location.reload();
}

export async function closeFolder() {
  await ipc.workspaceClose();
  location.reload();
}

export async function setTrust(id: string, trusted: boolean) {
  await ipc.workspaceSetTrust(id, trusted);
  location.reload();
}

/** Ouvre une page web dans le navigateur du système (https uniquement, cf. capabilities). */
export async function openExternal(url: string) {
  if (!url.startsWith("https://")) return;
  const { openUrl } = await import("@tauri-apps/plugin-opener");
  await openUrl(url);
}
