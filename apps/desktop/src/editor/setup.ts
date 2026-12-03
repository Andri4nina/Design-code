/**
 * Initialisation des services VS Code (monaco-vscode-api) — prototype Extension Host.
 *
 * Deux modes :
 *  - local : thèmes, grammaires TextMate et langages VS Code dans le WebView (aucun Node.js) ;
 *  - distant : en plus, connexion à l'Extension Host Node.js (serveur VSCodium) lancé en sidecar
 *    par le moteur Rust, sur 127.0.0.1 avec un jeton aléatoire.
 */
import "@codingame/monaco-vscode-theme-defaults-default-extension";
import "@codingame/monaco-vscode-typescript-basics-default-extension";
import "@codingame/monaco-vscode-json-default-extension";
import "@codingame/monaco-vscode-python-default-extension";
import "@codingame/monaco-vscode-rust-default-extension";

import { initialize } from "@codingame/monaco-vscode-api";
import getConfigurationServiceOverride, {
  updateUserConfiguration,
} from "@codingame/monaco-vscode-configuration-service-override";
import getEditorServiceOverride from "@codingame/monaco-vscode-editor-service-override";
import getKeybindingsServiceOverride from "@codingame/monaco-vscode-keybindings-service-override";
import getLanguagesServiceOverride from "@codingame/monaco-vscode-languages-service-override";
import getModelServiceOverride from "@codingame/monaco-vscode-model-service-override";
import getStorageServiceOverride from "@codingame/monaco-vscode-storage-service-override";
import getTextMateServiceOverride from "@codingame/monaco-vscode-textmate-service-override";
import getThemeServiceOverride from "@codingame/monaco-vscode-theme-service-override";
import * as monaco from "monaco-editor";
import { invoke } from "@tauri-apps/api/core";

export type ExtHostInfo = {
  port: number;
  token: string;
  workspace: string;
};

export type SetupResult = {
  mode: "local" | "remote";
  remote?: ExtHostInfo;
  error?: string;
};

type WorkerLoader = () => Worker;
const workerLoaders: Record<string, WorkerLoader> = {
  TextEditorWorker: () =>
    new Worker(new URL("monaco-editor/esm/vs/editor/editor.worker.js", import.meta.url), {
      type: "module",
    }),
  TextMateWorker: () =>
    new Worker(
      new URL("@codingame/monaco-vscode-textmate-service-override/worker", import.meta.url),
      { type: "module" },
    ),
};

window.MonacoEnvironment = {
  getWorker(_moduleId, label) {
    // Le worker d'édition porte des libellés différents selon les versions/contextes
    // (« TextEditorWorker », « editorWorkerService ») : c'est le worker par défaut.
    const loader = workerLoaders[label] ?? workerLoaders.TextEditorWorker;
    return loader();
  },
};

async function resolveExtHost(): Promise<ExtHostInfo | undefined> {
  // Développement hors Tauri : ?extHostPort=…&extHostToken=…&workspace=…
  if (import.meta.env.DEV) {
    const q = new URLSearchParams(location.search);
    const port = Number(q.get("extHostPort"));
    const token = q.get("extHostToken");
    const workspace = q.get("workspace");
    if (port && token && workspace) return { port, token, workspace };
  }
  try {
    return await invoke<ExtHostInfo>("ext_host_info");
  } catch {
    return undefined; // hors Tauri (navigateur) ou sidecar absent
  }
}

let setupPromise: Promise<SetupResult> | undefined;

export function setupServices(): Promise<SetupResult> {
  setupPromise ??= doSetup();
  return setupPromise;
}

async function doSetup(): Promise<SetupResult> {
  const remote = await resolveExtHost();
  const remoteAuthority = remote ? `127.0.0.1:${remote.port}` : undefined;

  // Chargé uniquement en mode distant : le module enregistre des contributions dès son import.
  const remoteOverride = remote
    ? (await import("@codingame/monaco-vscode-remote-agent-service-override")).default({
        scanRemoteExtensions: true,
      })
    : {};

  await initialize(
    {
      ...getConfigurationServiceOverride(),
      // Rend les éditeurs visibles aux extensions (window.visibleTextEditors, décorations…).
      // Ouverture d'un autre fichier demandée par une extension : non gérée dans le prototype.
      ...getEditorServiceOverride(async () => undefined),
      ...getKeybindingsServiceOverride(),
      ...getLanguagesServiceOverride(),
      ...getModelServiceOverride(),
      // État des extensions (globalState/workspaceState), persisté dans IndexedDB du WebView
      ...getStorageServiceOverride(),
      ...getTextMateServiceOverride(),
      ...getThemeServiceOverride(),
      ...remoteOverride,
    },
    undefined,
    remote
      ? {
          remoteAuthority,
          connectionToken: remote.token,
          workspaceProvider: {
            trusted: true,
            async open() {
              return false;
            },
            workspace: {
              folderUri: monaco.Uri.from({
                scheme: "vscode-remote",
                authority: remoteAuthority,
                path: remote.workspace,
              }),
            },
          },
        }
      : undefined,
  );

  await updateUserConfiguration(
    JSON.stringify({
      "workbench.colorTheme": "Default Dark Modern",
      "editor.fontFamily": "Geist Mono, Cascadia Code, Consolas, monospace",
      "editor.fontSize": 14,
      "editor.minimap.enabled": false,
    }),
  );

  if (import.meta.env.DEV) Object.assign(window, { __dcConfig: updateUserConfiguration });

  return remote ? { mode: "remote", remote } : { mode: "local" };
}
