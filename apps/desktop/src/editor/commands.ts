// Commandes VS Code utilisées par le shell.
import { getService, ICommandService } from "@codingame/monaco-vscode-api/services";

async function run(id: string) {
  const commands = await getService(ICommandService);
  await commands.executeCommand(id);
}

/** Ouverture rapide d'un fichier du dossier (Ctrl+P). */
export const quickOpen = () => run("workbench.action.quickOpen");
