// Commandes VS Code utilisées par le shell (palette, ouverture rapide).
import { getService, ICommandService } from "@codingame/monaco-vscode-api/services";

async function run(id: string) {
  const commands = await getService(ICommandService);
  await commands.executeCommand(id);
}

/** Palette de commandes (Ctrl+Maj+P). */
export const showCommands = () => run("workbench.action.showCommands");

/** Ouverture rapide d'un fichier du dossier (Ctrl+P). */
export const quickOpen = () => run("workbench.action.quickOpen");
