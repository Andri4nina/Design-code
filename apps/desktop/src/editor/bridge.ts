/**
 * Pont entre le service d'éditeurs de VS Code et les onglets de Design Code.
 *
 * Quand VS Code ou une extension demande l'ouverture d'un fichier (aller à la définition, clic sur un
 * diagnostic…), le service appelle `openEditorFromService` ; la zone d'édition y répond en ouvrant un onglet.
 */
import type { OpenEditor } from "@codingame/monaco-vscode-editor-service-override";

let handler: OpenEditor | undefined;

/** Enregistré par la zone d'édition ; renvoie une fonction de désinscription. */
export function setOpenEditorHandler(h: OpenEditor): () => void {
  handler = h;
  return () => {
    if (handler === h) handler = undefined;
  };
}

export const openEditorFromService: OpenEditor = async (modelRef, options, sideBySide) => {
  if (!handler) {
    modelRef.dispose();
    return undefined;
  }
  return handler(modelRef, options, sideBySide);
};
