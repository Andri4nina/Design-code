/**
 * Palette de commandes de Design Code.
 *
 * La palette de VS Code liste toutes les commandes enregistrées, y compris celles qui supposent son
 * interface (vues, disposition…) et n'ont aucun effet ici. Celle-ci ne propose que :
 *  - les commandes de Design Code (shell) ;
 *  - les actions de l'éditeur actif (Monaco : formater, renommer, aller à…) ;
 *  - les commandes déclarées par les extensions chargées, en respectant leurs conditions d'affichage.
 */
import { getService, ICommandService, IExtensionService, IQuickInputService } from "@codingame/monaco-vscode-api/services";
import { ContextKeyExpr } from "@codingame/monaco-vscode-api/vscode/vs/platform/contextkey/common/contextkey";
import { IContextKeyService } from "@codingame/monaco-vscode-api/vscode/vs/platform/contextkey/common/contextkey.service";
import type * as monaco from "monaco-editor";

export type ShellCommand = { id: string; label: string; run: () => void | Promise<unknown> };

type Item = { label: string; description?: string; run: () => unknown };

type CommandContribution = { command: string; title: string | { value: string }; category?: string | { value: string } };
type PaletteMenu = { command: string; when?: string };

/**
 * Extensions intégrées dont les commandes supposent une interface absente de Design Code
 * (débogueur, vues arborescentes) : elles ne sont pas proposées dans la palette.
 */
const UNSUPPORTED_UI_EXTENSIONS = new Set([
  "ms-vscode.js-debug",
  "ms-vscode.js-debug-companion",
  "ms-vscode.vscode-js-profile-table",
  "vscode.references-view",
  "vscode.debug-auto-launch",
  "vscode.debug-server-ready",
]);

const text = (v: string | { value: string } | undefined) => (typeof v === "string" ? v : (v?.value ?? ""));

export async function showPalette(shell: ShellCommand[], editor: monaco.editor.IStandaloneCodeEditor | undefined) {
  const [quickInput, commands, extensions] = await Promise.all([
    getService(IQuickInputService),
    getService(ICommandService),
    getService(IExtensionService),
  ]);

  // Contexte d'évaluation des conditions `when` : celui de l'éditeur s'il a un fichier ouvert.
  // (`invokeWithinContext` existe sur l'éditeur Monaco mais n'est pas dans ses types publics.)
  type ContextKeys = { contextMatchesRules(rules: ReturnType<typeof ContextKeyExpr.deserialize>): boolean };
  type WithContext = { invokeWithinContext<T>(fn: (accessor: { get(id: unknown): unknown }) => T): T };
  const contextKeys = (
    editor?.getModel() != null
      ? (editor as unknown as WithContext).invokeWithinContext((a) => a.get(IContextKeyService))
      : await getService(IContextKeyService)
  ) as ContextKeys;
  const visible = (when: string | undefined) => {
    if (!when) return true;
    try {
      return contextKeys.contextMatchesRules(ContextKeyExpr.deserialize(when));
    } catch {
      return false;
    }
  };

  const items: Item[] = shell.map((c) => ({ label: c.label, description: "Design Code", run: c.run }));

  if (editor?.getModel()) {
    for (const action of editor.getSupportedActions()) {
      if (!action.label || !action.isSupported()) continue;
      items.push({ label: action.label, description: "Éditeur", run: () => action.run() });
    }
  }

  const seen = new Set(items.map((i) => i.label));
  for (const ext of extensions.extensions) {
    if (UNSUPPORTED_UI_EXTENSIONS.has(ext.identifier.value.toLowerCase())) continue;
    const contributes = ext.contributes as
      | { commands?: CommandContribution | CommandContribution[]; menus?: { commandPalette?: PaletteMenu[] } }
      | undefined;
    if (!contributes?.commands) continue;
    const declared = Array.isArray(contributes.commands) ? contributes.commands : [contributes.commands];
    const paletteRules = new Map((contributes.menus?.commandPalette ?? []).map((m) => [m.command, m.when]));
    for (const c of declared) {
      const title = text(c.title);
      if (!title || title.startsWith("%")) continue; // titre non traduit : manifeste incomplet
      if (paletteRules.has(c.command) && !visible(paletteRules.get(c.command))) continue;
      const category = text(c.category);
      const label = category ? `${category}: ${title}` : title;
      if (seen.has(label)) continue;
      seen.add(label);
      items.push({ label, description: ext.displayName ?? ext.name, run: () => commands.executeCommand(c.command) });
    }
  }

  items.sort((a, b) => a.label.localeCompare(b.label));
  const picked = await quickInput.pick(items, {
    placeHolder: "Commande…",
    matchOnDescription: true,
  });
  if (picked) await picked.run();
}
