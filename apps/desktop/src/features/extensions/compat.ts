/**
 * Compatibilité d'une extension avec Design Code.
 *
 * Design Code fournit l'API `vscode` d'un Extension Host Node (serveur VSCodium) mais pas toute
 * l'interface de VS Code : pas de vues latérales contribuées, pas de webviews, pas de débogueur,
 * pas d'hôte d'extensions web. L'analyse repose uniquement sur le manifeste (`package.json`).
 */
import { isEngineValid } from "@codingame/monaco-vscode-api/vscode/vs/platform/extensions/common/extensionValidator";

export type CompatLevel = "ok" | "partial" | "unsupported";
export type Compat = { level: CompatLevel; notes: string[] };

/** Sous-ensemble du manifeste utilisé ici. */
export type Manifest = {
  engines?: { vscode?: string };
  main?: string;
  browser?: string;
  extensionKind?: string | string[];
  contributes?: Record<string, unknown>;
};

/** Contributions affichées par l'interface de VS Code mais absentes de Design Code. */
const PARTIAL: [key: string, note: string][] = [
  ["viewsContainers", "Panneaux latéraux contribués non affichés."],
  ["views", "Vues arborescentes contribuées non affichées."],
  ["viewsWelcome", "Contenus d'accueil des vues non affichés."],
  ["customEditors", "Éditeurs personnalisés (webview) non pris en charge."],
  ["notebooks", "Notebooks non pris en charge."],
  ["debuggers", "Débogueur non pris en charge."],
  ["walkthroughs", "Guides pas à pas non affichés."],
];

export function compatibility(manifest: Manifest, productVersion: string, productDate?: string): Compat {
  const notes: string[] = [];
  let level: CompatLevel = "ok";

  const engine = manifest.engines?.vscode;
  if (!engine || !isEngineValid(engine, productVersion, productDate)) {
    return {
      level: "unsupported",
      notes: [`Demande VS Code ${engine ?? "(non déclaré)"} ; Design Code fournit l'API ${productVersion}.`],
    };
  }

  const kinds = manifest.extensionKind === undefined ? [] : [manifest.extensionKind].flat();
  const webOnly = !manifest.main && Boolean(manifest.browser);
  if (webOnly || (kinds.length > 0 && !kinds.includes("workspace"))) {
    return {
      level: "unsupported",
      notes: ["S'exécute dans l'interface (hôte d'extensions web), absent de Design Code."],
    };
  }

  for (const [key, note] of PARTIAL) {
    if (manifest.contributes?.[key] !== undefined) {
      level = "partial";
      notes.push(note);
    }
  }
  return { level, notes };
}

/** `E:\dossier\ext.vsix` → chemin d'URI `/E:/dossier/ext.vsix` (même règle que `dc_core::ext_host::uri_path`). */
export function uriPath(path: string): string {
  const p = path.replace(/\\/g, "/");
  return p.startsWith("/") ? p : `/${p}`;
}
