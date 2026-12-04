/**
 * Initialisation des services VS Code (monaco-vscode-api).
 *
 * L'éditeur est connecté à l'Extension Host Node.js (serveur VSCodium) lancé en sidecar par Rust,
 * sur 127.0.0.1 avec un jeton aléatoire. Le dossier ouvert est servi par ce serveur
 * (`vscode-remote://127.0.0.1:<port>/<chemin>`) : éditeur, explorateur et extensions voient les mêmes fichiers.
 */
import "@codingame/monaco-vscode-theme-defaults-default-extension";
import "@codingame/monaco-vscode-typescript-basics-default-extension";
import "@codingame/monaco-vscode-json-default-extension";
import "@codingame/monaco-vscode-python-default-extension";
import "@codingame/monaco-vscode-rust-default-extension";
import "@codingame/monaco-vscode-javascript-default-extension";
import "@codingame/monaco-vscode-html-default-extension";
import "@codingame/monaco-vscode-css-default-extension";
import "@codingame/monaco-vscode-markdown-basics-default-extension";
import "@codingame/monaco-vscode-yaml-default-extension";
import "@codingame/monaco-vscode-shellscript-default-extension";
import "@codingame/monaco-vscode-xml-default-extension";

import { initialize } from "@codingame/monaco-vscode-api";
import { getService, IWorkspaceTrustManagementService } from "@codingame/monaco-vscode-api/services";
import getConfigurationServiceOverride, {
  updateUserConfiguration,
} from "@codingame/monaco-vscode-configuration-service-override";
import getEditorServiceOverride from "@codingame/monaco-vscode-editor-service-override";
import getExtensionGalleryServiceOverride from "@codingame/monaco-vscode-extension-gallery-service-override";
import getKeybindingsServiceOverride from "@codingame/monaco-vscode-keybindings-service-override";
import getLanguagesServiceOverride from "@codingame/monaco-vscode-languages-service-override";
import getModelServiceOverride from "@codingame/monaco-vscode-model-service-override";
import getRemoteAgentServiceOverride from "@codingame/monaco-vscode-remote-agent-service-override";
import getQuickAccessServiceOverride from "@codingame/monaco-vscode-quickaccess-service-override";
import getSearchServiceOverride from "@codingame/monaco-vscode-search-service-override";
import getStorageServiceOverride from "@codingame/monaco-vscode-storage-service-override";
import getTerminalServiceOverride from "@codingame/monaco-vscode-terminal-service-override";
import getTextMateServiceOverride from "@codingame/monaco-vscode-textmate-service-override";
import getThemeServiceOverride from "@codingame/monaco-vscode-theme-service-override";
import getWorkspaceTrustServiceOverride from "@codingame/monaco-vscode-workspace-trust-service-override";
import * as monaco from "monaco-editor";

import { openEditorFromService } from "./bridge";

export type EditorSession = {
  /** `127.0.0.1:<port>` */
  authority: string;
  /** Racine du dossier ouvert, servie par l'Extension Host. */
  root: monaco.Uri;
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

/** Open VSX (Eclipse Foundation), tel que configuré dans le `product.json` de VSCodium. */
const OPEN_VSX = {
  serviceUrl: "https://open-vsx.org/vscode/gallery",
  itemUrl: "https://open-vsx.org/vscode/item",
  latestUrlTemplate: "https://open-vsx.org/vscode/gallery/{publisher}/{name}/latest",
  extensionUrlTemplate: "https://open-vsx.org/vscode/gallery/{publisher}/{name}/latest",
  resourceUrlTemplate: "https://open-vsx.org/vscode/unpkg/{publisher}/{name}/{version}/{path}",
  nlsBaseUrl: "",
  // Liste d'extensions signalées (malveillantes, obsolètes) maintenue par la fondation Eclipse
  controlUrl:
    "https://raw.githubusercontent.com/EclipseFdn/publish-extensions/refs/heads/master/extension-control/extensions.json",
};

type SetupOptions = {
  port: number;
  token: string;
  /** Chemin d'URI du dossier (`/E:/dossier`). */
  workspacePath: string;
  /** Confiance accordée au dossier (base Design Code), appliquée au service VS Code. */
  trusted: boolean;
};

let setupPromise: Promise<EditorSession> | undefined;

/** Initialise les services une seule fois par chargement de page (changer de dossier recharge la page). */
export function setupEditor(options: SetupOptions): Promise<EditorSession> {
  setupPromise ??= doSetup(options);
  return setupPromise;
}

async function doSetup({ port, token, workspacePath, trusted }: SetupOptions): Promise<EditorSession> {
  const authority = `127.0.0.1:${port}`;
  const root = monaco.Uri.from({ scheme: "vscode-remote", authority, path: workspacePath });

  await initialize(
    {
      ...getConfigurationServiceOverride(),
      // Rend les éditeurs visibles aux extensions ; une ouverture demandée par VS Code
      // (aller à la définition, lien de diagnostic…) est confiée aux onglets de Design Code.
      ...getEditorServiceOverride(openEditorFromService),
      ...getKeybindingsServiceOverride(),
      ...getLanguagesServiceOverride(),
      ...getModelServiceOverride(),
      // État des extensions (globalState/workspaceState), persisté dans IndexedDB du WebView
      ...getStorageServiceOverride(),
      ...getTextMateServiceOverride(),
      ...getThemeServiceOverride(),
      // Mode restreint de VS Code : extensions non compatibles désactivées si le dossier n'est pas approuvé
      ...getWorkspaceTrustServiceOverride(),
      // Gestion des extensions (galerie Open VSX, installation, activation) : apporte aussi
      // le service qui les désactive en mode restreint.
      ...getExtensionGalleryServiceOverride({ webOnly: false }),
      ...getRemoteAgentServiceOverride({ scanRemoteExtensions: true }),
      // Terminal : le pty tourne dans le serveur REH (backend distant enregistré par le service).
      ...getTerminalServiceOverride(),
      // Recherche dans les fichiers (ripgrep, exécuté par l'Extension Host).
      ...getSearchServiceOverride(),
      // Palette de commandes (Ctrl+Maj+P) et ouverture rapide de fichiers (Ctrl+P).
      ...getQuickAccessServiceOverride({ shouldUseGlobalPicker: () => true }),
    },
    undefined,
    {
      remoteAuthority: authority,
      connectionToken: token,
      // Sans cette option, VS Code (version web) considère tout dossier comme approuvé.
      enableWorkspaceTrust: true,
      // Registre d'extensions : Open VSX, jamais le Visual Studio Marketplace (ADR 0003).
      // Même configuration que le serveur VSCodium, qui télécharge et installe les extensions.
      productConfiguration: {
        extensionsGallery: OPEN_VSX,
      },
      workspaceProvider: {
        trusted,
        async open() {
          return false;
        },
        workspace: { folderUri: root },
      },
    },
  );

  // La confiance est décidée par Design Code (base SQLite) et imposée au service VS Code.
  const trust = await getService(IWorkspaceTrustManagementService);
  await trust.workspaceTrustInitialized;
  if (trust.isWorkspaceTrusted() !== trusted) await trust.setWorkspaceTrust(trusted);

  await updateUserConfiguration(
    JSON.stringify({
      "workbench.colorTheme": "Default Dark Modern",
      "editor.fontFamily": "Geist Mono, Cascadia Code, Consolas, monospace",
      "editor.fontSize": 14,
      "editor.minimap.enabled": false,
      "terminal.integrated.fontFamily": "Geist Mono, Cascadia Code, Consolas, monospace",
      "terminal.integrated.fontSize": 13,
      // La confiance est demandée par l'interface de Design Code, pas par VS Code.
      "security.workspace.trust.startupPrompt": "never",
      "security.workspace.trust.emptyWindow": false,
    }),
  );

  if (import.meta.env.DEV) Object.assign(window, { __dcConfig: updateUserConfiguration });

  return { authority, root };
}
