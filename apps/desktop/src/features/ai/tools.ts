/**
 * Outils de l'agent, limités au dossier ouvert.
 *
 * Lecture et recherche passent par les services de VS Code (comme l'explorateur et la recherche) ;
 * les écritures passent par le modèle de l'éditeur : un onglet ouvert se met à jour et Ctrl+Z annule.
 * Toute écriture et toute commande attend l'accord de l'utilisateur (`approve`).
 */
import { getService, IFileService, ISearchService } from "@codingame/monaco-vscode-api/services";
import { VSBuffer } from "@codingame/monaco-vscode-api/vscode/vs/base/common/buffer";
import { CancellationTokenSource } from "@codingame/monaco-vscode-api/vscode/vs/base/common/cancellation";
import { QueryType } from "@codingame/monaco-vscode-api/vscode/vs/workbench/services/search/common/search";
import * as monaco from "monaco-editor";

import { errorMessage, ipc } from "../../ipc";

/** Demande d'accord affichée dans la conversation. */
export type Approval = { kind: "write"; path: string; before: string | null; after: string } | { kind: "command"; command: string };

export type ToolContext = {
  root: monaco.Uri;
  trusted: boolean;
  /** Résout `true` si l'utilisateur accepte. */
  approve: (a: Approval) => Promise<boolean>;
  /** Ouvre un fichier dans l'éditeur. */
  open: (uri: monaco.Uri, line?: number) => void;
};

type Tool = {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
  /** Peut modifier le projet (mode Agent seulement). */
  writes?: boolean;
  /** Libellé court pour la conversation. */
  label: (args: Args) => string;
  run: (args: Args, ctx: ToolContext) => Promise<string>;
};

type Args = Record<string, unknown>;

const HIDDEN = new Set([".git", "node_modules", "target", "dist", ".next", ".turbo"]);
const MAX_READ_LINES = 600;
const MAX_CHARS = 60_000;

const str = (v: unknown) => (typeof v === "string" ? v : "");
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? Math.floor(v) : undefined);

/** Chemin relatif au dossier ouvert → URI ; refuse tout ce qui en sort. */
export function resolvePath(root: monaco.Uri, path: string): monaco.Uri {
  const clean = path
    .replace(/\\/g, "/")
    .replace(/^\.(\/|$)/, "")
    .trim();
  if (/^([a-zA-Z]:|\/)/.test(clean)) throw new Error(`Chemin absolu refusé : utilisez un chemin relatif au projet (${path}).`);
  const parts: string[] = [];
  for (const p of clean.split("/")) {
    if (!p || p === ".") continue;
    if (p === "..") {
      if (!parts.length) throw new Error(`Chemin hors du projet refusé : ${path}`);
      parts.pop();
    } else parts.push(p);
  }
  return parts.length ? monaco.Uri.joinPath(root, ...parts) : root;
}

export function relativePath(root: monaco.Uri, uri: monaco.Uri): string {
  const base = root.path.endsWith("/") ? root.path : `${root.path}/`;
  return uri.path.startsWith(base) ? uri.path.slice(base.length) : uri.path;
}

async function readText(uri: monaco.Uri): Promise<string | null> {
  const files = await getService(IFileService);
  try {
    const content = await files.readFile(uri as never);
    return content.value.toString();
  } catch {
    return null;
  }
}

/** Écrit `text` (crée le fichier s'il n'existe pas) ; refuse si l'éditeur a des modifications non enregistrées. */
export async function writeText(uri: monaco.Uri, text: string, exists: boolean) {
  if (!exists) {
    const files = await getService(IFileService);
    await files.createFile(uri as never, VSBuffer.fromString(text), { overwrite: false });
    return;
  }
  const ref = await monaco.editor.createModelReference(uri);
  try {
    if (ref.object.isDirty()) throw new Error("Le fichier a des modifications non enregistrées : enregistrez-le d'abord (Ctrl+S).");
    // Le modèle gardé en mémoire peut être en retard sur le disque (fichier modifié ailleurs) :
    // relu d'abord, sinon un contenu identique au modèle ne serait jamais enregistré.
    await ref.object.resolve({ forceReadFromFile: true } as never);
    const model = ref.object.textEditorModel!;
    // Par le modèle de l'éditeur : Ctrl+Z annule la modification.
    model.pushEditOperations([], [{ range: model.getFullModelRange(), text }], () => null);
    if (ref.object.isDirty()) await ref.object.save();
  } finally {
    ref.dispose();
  }
}

const TOOLS: Tool[] = [
  {
    name: "list_dir",
    description: "Liste le contenu d'un dossier du projet (dossiers suivis de /). Chemin relatif à la racine, « . » pour la racine.",
    parameters: { type: "object", properties: { path: { type: "string" } }, required: ["path"] },
    label: (a) => `Liste ${str(a.path) || "."}`,
    async run(a, ctx) {
      const files = await getService(IFileService);
      const stat = await files.resolve(resolvePath(ctx.root, str(a.path) || ".") as never);
      if (!stat.isDirectory) return `${str(a.path)} est un fichier.`;
      const names = (stat.children ?? [])
        .filter((c) => !HIDDEN.has(c.name))
        .map((c) => (c.isDirectory ? `${c.name}/` : c.name))
        .sort((x, y) => Number(y.endsWith("/")) - Number(x.endsWith("/")) || x.localeCompare(y));
      return names.length ? names.join("\n") : "(dossier vide)";
    },
  },
  {
    name: "read_file",
    description: `Lit un fichier texte du projet, avec les numéros de ligne. Au plus ${MAX_READ_LINES} lignes par appel : utilisez start_line / end_line pour les gros fichiers.`,
    parameters: {
      type: "object",
      properties: { path: { type: "string" }, start_line: { type: "number" }, end_line: { type: "number" } },
      required: ["path"],
    },
    label: (a) => `Lit ${str(a.path)}`,
    async run(a, ctx) {
      const text = await readText(resolvePath(ctx.root, str(a.path)));
      if (text === null) return `Fichier introuvable : ${str(a.path)}`;
      const lines = text.split(/\r?\n/);
      const start = Math.max(1, num(a.start_line) ?? 1);
      const end = Math.min(lines.length, num(a.end_line) ?? start + MAX_READ_LINES - 1, start + MAX_READ_LINES - 1);
      let out = lines
        .slice(start - 1, end)
        .map((l, i) => `${start + i}\t${l}`)
        .join("\n");
      if (out.length > MAX_CHARS) out = `${out.slice(0, MAX_CHARS)}\n… (tronqué)`;
      const more = end < lines.length ? `\n… ${lines.length - end} ligne(s) de plus (fichier de ${lines.length} lignes)` : "";
      return out + more;
    },
  },
  {
    name: "search_text",
    description: "Cherche un texte (ou une expression régulière) dans les fichiers du projet. Renvoie chemin:ligne: extrait.",
    parameters: {
      type: "object",
      properties: { query: { type: "string" }, is_regex: { type: "boolean" } },
      required: ["query"],
    },
    label: (a) => `Cherche « ${str(a.query)} »`,
    async run(a, ctx) {
      const search = await getService(ISearchService);
      const cts = new CancellationTokenSource();
      const res = await search.textSearch(
        {
          type: QueryType.Text,
          folderQueries: [{ folder: ctx.root as never, excludePattern: [{ pattern: { "**/node_modules": true, "**/.git": true } }] }],
          contentPattern: { pattern: str(a.query), isRegExp: a.is_regex === true },
          maxResults: 100,
          previewOptions: { matchLines: 1, charsPerLine: 160 },
        },
        cts.token,
      );
      const lines: string[] = [];
      for (const file of res.results) {
        const rel = relativePath(ctx.root, file.resource as unknown as monaco.Uri);
        for (const m of file.results ?? []) {
          if (!("previewText" in m)) continue;
          for (const r of m.rangeLocations) lines.push(`${rel}:${r.source.startLineNumber + 1}: ${m.previewText.trim()}`);
        }
      }
      return lines.length ? lines.slice(0, 100).join("\n") + (res.limitHit ? "\n… (limite de 100 résultats)" : "") : "Aucun résultat.";
    },
  },
  {
    name: "write_file",
    description: "Crée un fichier ou remplace tout son contenu. Préférez edit_file pour modifier une partie d'un fichier existant.",
    parameters: {
      type: "object",
      properties: { path: { type: "string" }, content: { type: "string" } },
      required: ["path", "content"],
    },
    writes: true,
    label: (a) => `Écrit ${str(a.path)}`,
    async run(a, ctx) {
      const uri = resolvePath(ctx.root, str(a.path));
      const before = await readText(uri);
      const after = str(a.content);
      if (before === after) return "Aucun changement : le fichier a déjà ce contenu.";
      if (!(await ctx.approve({ kind: "write", path: relativePath(ctx.root, uri), before, after }))) {
        return "L'utilisateur a refusé cette modification. Demandez-lui ce qu'il souhaite avant de réessayer.";
      }
      await writeText(uri, after, before !== null);
      return before === null ? `Fichier créé : ${str(a.path)}` : `Fichier modifié : ${str(a.path)}`;
    },
  },
  {
    name: "edit_file",
    description:
      "Remplace un passage exact d'un fichier existant. old_string doit apparaître une seule fois (ajoutez du contexte sinon) ; respectez l'indentation exacte.",
    parameters: {
      type: "object",
      properties: { path: { type: "string" }, old_string: { type: "string" }, new_string: { type: "string" } },
      required: ["path", "old_string", "new_string"],
    },
    writes: true,
    label: (a) => `Modifie ${str(a.path)}`,
    async run(a, ctx) {
      const uri = resolvePath(ctx.root, str(a.path));
      const before = await readText(uri);
      if (before === null) return `Fichier introuvable : ${str(a.path)} (utilisez write_file pour le créer).`;
      const eol = before.includes("\r\n") ? "\r\n" : "\n";
      const oldS = str(a.old_string).replace(/\r?\n/g, eol);
      const newS = str(a.new_string).replace(/\r?\n/g, eol);
      if (!oldS) return "old_string est vide.";
      const first = before.indexOf(oldS);
      if (first < 0) return "old_string introuvable : relisez le fichier (read_file) et copiez le passage exact.";
      if (before.indexOf(oldS, first + 1) >= 0)
        return "old_string apparaît plusieurs fois : ajoutez des lignes de contexte pour qu'il soit unique.";
      const after = before.slice(0, first) + newS + before.slice(first + oldS.length);
      if (!(await ctx.approve({ kind: "write", path: relativePath(ctx.root, uri), before, after }))) {
        return "L'utilisateur a refusé cette modification. Demandez-lui ce qu'il souhaite avant de réessayer.";
      }
      await writeText(uri, after, true);
      return `Fichier modifié : ${str(a.path)}`;
    },
  },
  {
    name: "run_command",
    description:
      "Lance une commande shell à la racine du projet (cmd sous Windows, sh ailleurs), après accord de l'utilisateur. Arrêtée au bout de 2 minutes : pas de serveur de développement ni de commande interactive.",
    parameters: { type: "object", properties: { command: { type: "string" } }, required: ["command"] },
    writes: true,
    label: (a) => `$ ${str(a.command)}`,
    async run(a, ctx) {
      const command = str(a.command).trim();
      if (!command) return "Commande vide.";
      if (!ctx.trusted) return "Dossier en mode restreint : l'agent ne peut pas lancer de commande.";
      if (!(await ctx.approve({ kind: "command", command }))) return "L'utilisateur a refusé cette commande.";
      const r = await ipc.aiRunCommand(command);
      const head = r.timedOut ? "Arrêtée au bout de 2 minutes." : `Code de sortie : ${r.exitCode ?? "inconnu"}`;
      return `${head}${r.truncated ? " (début de la sortie tronqué)" : ""}\n${r.output || "(aucune sortie)"}`;
    },
  },
  {
    name: "open_file",
    description: "Ouvre un fichier du projet dans l'éditeur de l'utilisateur, éventuellement à une ligne.",
    parameters: { type: "object", properties: { path: { type: "string" }, line: { type: "number" } }, required: ["path"] },
    label: (a) => `Ouvre ${str(a.path)}`,
    async run(a, ctx) {
      ctx.open(resolvePath(ctx.root, str(a.path)), num(a.line));
      return "Fichier ouvert dans l'éditeur.";
    },
  },
];

/** Définitions envoyées au modèle (format OpenAI). */
export function toolDefinitions(canWrite: boolean) {
  return TOOLS.filter((t) => canWrite || !t.writes).map((t) => ({
    type: "function",
    function: { name: t.name, description: t.description, parameters: t.parameters },
  }));
}

export function toolLabel(name: string, rawArgs: string): string {
  const tool = TOOLS.find((t) => t.name === name);
  try {
    return tool ? tool.label(JSON.parse(rawArgs || "{}") as Args) : name;
  } catch {
    return name;
  }
}

/** Exécute un appel d'outil ; les erreurs deviennent un texte renvoyé au modèle. */
export async function runTool(
  name: string,
  rawArgs: string,
  canWrite: boolean,
  ctx: ToolContext,
): Promise<{ ok: boolean; output: string }> {
  const tool = TOOLS.find((t) => t.name === name);
  if (!tool || (tool.writes && !canWrite)) return { ok: false, output: `Outil indisponible : ${name}` };
  let args: Args;
  try {
    args = JSON.parse(rawArgs || "{}") as Args;
  } catch {
    return { ok: false, output: `Arguments JSON invalides pour ${name} : ${rawArgs.slice(0, 200)}` };
  }
  try {
    return { ok: true, output: await tool.run(args, ctx) };
  } catch (e) {
    return { ok: false, output: `Erreur : ${errorMessage(e)}` };
  }
}
