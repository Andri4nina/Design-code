import { useEffect, useRef, useState } from "react";
import * as monaco from "monaco-editor";

import { errorMessage, ipc, type ScmChange } from "../../ipc";
import { repoFileUri } from "./useScm";

export type DiffTarget = { change: ScmChange; staged: boolean };

let seq = 0;
/** Modèle en lecture seule d'une version Git ; l'extension du chemin donne le langage. */
function snapshotModel(text: string, path: string, rev: string) {
  const uri = monaco.Uri.from({ scheme: "dc-git", path: `/${path}`, query: `${rev}-${++seq}` });
  return monaco.editor.createModel(text, undefined, uri);
}

/**
 * Diff d'un fichier modifié :
 * - indexé : dernier commit ↔ index ;
 * - non indexé : index ↔ fichier sur le disque, modifiable (même modèle que l'onglet de l'éditeur).
 */
export function DiffView({
  workspaceRoot,
  repoRoot,
  target,
  onOpenFile,
  onClose,
  onError,
}: {
  workspaceRoot: monaco.Uri;
  repoRoot: string;
  target: DiffTarget;
  onOpenFile: (uri: monaco.Uri) => void;
  onClose: () => void;
  onError: (message: string) => void;
}) {
  const container = useRef<HTMLDivElement>(null);
  const editor = useRef<monaco.editor.IStandaloneDiffEditor | null>(null);
  const [loading, setLoading] = useState(true);
  const { change, staged } = target;
  const fileUri = repoFileUri(workspaceRoot, repoRoot, change.path);
  const deletedOnDisk = !staged && change.unstaged === "deleted";

  useEffect(() => {
    if (!container.current) return;
    editor.current = monaco.editor.createDiffEditor(container.current, {
      automaticLayout: true,
      originalEditable: false,
      renderSideBySide: true,
      ignoreTrimWhitespace: false,
    });
    return () => {
      editor.current?.dispose();
      editor.current = null;
    };
  }, []);

  useEffect(() => {
    const diff = editor.current;
    if (!diff) return;
    let alive = true;
    const disposables: monaco.IDisposable[] = [];
    setLoading(true);
    (async () => {
      const from = staged ? (change.origPath ?? change.path) : change.path;
      const original = (await ipc.scmShow(from, staged ? "head" : "index")) ?? "";
      let modified: monaco.editor.ITextModel;
      let editable = false;
      if (staged) {
        modified = snapshotModel((await ipc.scmShow(change.path, "index")) ?? "", change.path, "index");
        disposables.push(modified);
      } else if (deletedOnDisk) {
        modified = snapshotModel("", change.path, "deleted");
        disposables.push(modified);
      } else {
        const ref = await monaco.editor.createModelReference(fileUri);
        disposables.push(ref);
        modified = ref.object.textEditorModel!;
        editable = true;
      }
      const originalModel = snapshotModel(original, from, staged ? "head" : "index");
      disposables.push(originalModel);
      if (!alive) return;
      diff.setModel({ original: originalModel, modified });
      diff.getModifiedEditor().updateOptions({ readOnly: !editable });
      setLoading(false);
    })().catch((e: unknown) => {
      if (alive) onError(errorMessage(e));
    });
    return () => {
      alive = false;
      // Détacher les modèles avant de les libérer.
      diff.setModel(null);
      disposables.forEach((d) => d.dispose());
    };
    // `fileUri` dérive de `change.path` et des racines, qui ne changent pas pendant l'affichage.
  }, [change.path, change.origPath, staged, deletedOnDisk, onError]);

  const side = staged ? "dernier commit ↔ index" : deletedOnDisk ? "supprimé du disque" : "index ↔ fichier (modifiable)";

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="flex h-9 shrink-0 items-center justify-between gap-gutter-md border-b border-ink-800 px-gutter-lg font-mono text-code-sm">
        <p className="min-w-0 truncate">
          <span className="text-ink-100">{change.path}</span>
          {change.origPath && <span className="text-ink-500"> ← {change.origPath}</span>}
          <span className="ml-gutter-sm text-ink-500">{side}</span>
        </p>
        <span className="flex shrink-0 items-center gap-gutter-md">
          {loading && <span className="text-ink-500">chargement…</span>}
          {!deletedOnDisk && (
            <button type="button" onClick={() => onOpenFile(fileUri)} className="text-signal-400 hover:underline">
              Ouvrir le fichier
            </button>
          )}
          <button type="button" onClick={onClose} className="text-ink-300 hover:text-ink-100">
            Fermer
          </button>
        </span>
      </div>
      <div className="relative min-h-0 flex-1">
        <div ref={container} className="absolute inset-0" />
      </div>
    </div>
  );
}
