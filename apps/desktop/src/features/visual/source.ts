/**
 * Lecture et écriture des classes d'un élément dans son fichier source.
 *
 * Le texte passe par le modèle de l'éditeur (service de fichiers de VS Code) : un onglet ouvert
 * sur le fichier se met à jour, Ctrl+Z annule, et les extensions voient la modification.
 * Le calcul de la modification est fait en Rust (`dc-core::visual`).
 */
import * as monaco from "monaco-editor";

import { ipc, type ElementSource, type VisualTarget } from "../../ipc";

export type ElementInfo = { target: VisualTarget; uri: monaco.Uri; source: ElementSource };

async function withModel<T>(uri: monaco.Uri, f: (ref: Awaited<ReturnType<typeof monaco.editor.createModelReference>>) => Promise<T>) {
  const ref = await monaco.editor.createModelReference(uri);
  try {
    return await f(ref);
  } finally {
    ref.dispose();
  }
}

/** Fichier, balise et classes de l'élément `loc` (`fichier:ligne:colonne`). */
export async function readElement(root: monaco.Uri, loc: string): Promise<ElementInfo> {
  const target = await ipc.visualLocate(loc);
  const uri = monaco.Uri.joinPath(root, target.relative);
  const source = await withModel(uri, (ref) =>
    ipc.visualInspect(ref.object.textEditorModel!.getValue(), target.line, target.column),
  );
  return { target, uri, source };
}

/** Donne `classes` à l'élément et enregistre le fichier ; `false` si rien n'a changé. */
export async function writeClasses(info: ElementInfo, classes: string): Promise<boolean> {
  return withModel(info.uri, async (ref) => {
    if (ref.object.isDirty()) {
      throw new Error(`${info.target.relative} a des modifications non enregistrées : enregistrez-le d'abord (Ctrl+S).`);
    }
    const model = ref.object.textEditorModel!;
    const text = model.getValue();
    const edit = await ipc.visualSetClasses(text, info.target.line, info.target.column, classes);
    if (!edit) return false;
    if (model.getValue() !== text) throw new Error("Le fichier a changé pendant la modification : réessayez.");
    const range = monaco.Range.fromPositions(model.getPositionAt(edit.start), model.getPositionAt(edit.end));
    model.pushEditOperations([], [{ range, text: edit.text }], () => null);
    await ref.object.save();
    return true;
  });
}
