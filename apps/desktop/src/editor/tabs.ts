/**
 * Onglets de la zone d'édition : un éditeur Monaco unique, un modèle (fichier) par onglet.
 *
 * Les fichiers sont lus et écrits par le service de fichiers de VS Code (donc par l'Extension Host) :
 * les extensions voient exactement le même contenu que l'utilisateur.
 */
import type { ITextEditorSelection } from "@codingame/monaco-vscode-api/vscode/vs/platform/editor/common/editor";
import { ask } from "@tauri-apps/plugin-dialog";
import * as monaco from "monaco-editor";

type ModelRef = Awaited<ReturnType<typeof monaco.editor.createModelReference>>;

export type Tab = {
  key: string;
  uri: monaco.Uri;
  label: string;
  dirty: boolean;
};

type Entry = {
  ref: ModelRef;
  viewState: monaco.editor.ICodeEditorViewState | null;
  dirtySub: monaco.IDisposable;
};

export type OpenOptions = {
  selection?: ITextEditorSelection;
  /** Référence déjà résolue (fournie par le service d'éditeurs de VS Code). */
  ref?: ModelRef;
};

export class TabsController {
  private editor?: monaco.editor.IStandaloneCodeEditor;
  private readonly entries = new Map<string, Entry>();
  private readonly listeners = new Set<() => void>();
  private snapshot: { tabs: Tab[]; active: string | null } = { tabs: [], active: null };

  attach(editor: monaco.editor.IStandaloneCodeEditor) {
    this.editor = editor;
  }

  get editorInstance() {
    return this.editor;
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getSnapshot = () => this.snapshot;

  private emit(patch: Partial<typeof this.snapshot>) {
    this.snapshot = { ...this.snapshot, ...patch };
    this.listeners.forEach((l) => l());
  }

  /** Numéro de la dernière ouverture demandée : seule celle-ci prend le focus. */
  private openSeq = 0;

  async open(uri: monaco.Uri, options: OpenOptions = {}) {
    const seq = ++this.openSeq;
    const key = uri.toString();
    if (this.entries.has(key)) {
      options.ref?.dispose();
    } else {
      const ref = options.ref ?? (await monaco.editor.createModelReference(uri));
      if (this.entries.has(key)) {
        ref.dispose(); // ouvert entre-temps
      } else {
        const dirtySub = ref.object.onDidChangeDirty(() => this.updateDirty(key));
        this.entries.set(key, { ref, viewState: null, dirtySub });
        const label = uri.path.split("/").pop() || uri.path;
        this.emit({ tabs: [...this.snapshot.tabs, { key, uri, label, dirty: ref.object.isDirty() }] });
      }
    }
    // Un fichier long à charger ne doit pas reprendre le focus à un fichier demandé après lui.
    if (seq !== this.openSeq) return;
    this.activate(key);
    if (options.selection) this.reveal(options.selection);
  }

  activate(key: string) {
    const entry = this.entries.get(key);
    const editor = this.editor;
    if (!entry || !editor) return;
    const current = this.snapshot.active ? this.entries.get(this.snapshot.active) : undefined;
    if (current && this.snapshot.active !== key) current.viewState = editor.saveViewState();
    const model = entry.ref.object.textEditorModel;
    if (model && editor.getModel() !== model) {
      editor.setModel(model);
      if (entry.viewState) editor.restoreViewState(entry.viewState);
    }
    editor.focus();
    if (this.snapshot.active !== key) this.emit({ active: key });
  }

  private reveal(sel: ITextEditorSelection) {
    const editor = this.editor;
    if (!editor) return;
    const range = new monaco.Range(
      sel.startLineNumber,
      sel.startColumn,
      sel.endLineNumber ?? sel.startLineNumber,
      sel.endColumn ?? sel.startColumn,
    );
    editor.setSelection(range);
    editor.revealRangeInCenterIfOutsideViewport(range);
  }

  async close(key: string) {
    const entry = this.entries.get(key);
    if (!entry) return;
    if (entry.ref.object.isDirty()) {
      const label = this.snapshot.tabs.find((t) => t.key === key)?.label ?? key;
      const discard = await ask(`« ${label} » contient des modifications non enregistrées. Fermer sans enregistrer ?`, {
        title: "Design Code",
        kind: "warning",
        okLabel: "Fermer sans enregistrer",
        cancelLabel: "Annuler",
      });
      if (!discard) return;
      await entry.ref.object.revert();
    }
    const index = this.snapshot.tabs.findIndex((t) => t.key === key);
    const tabs = this.snapshot.tabs.filter((t) => t.key !== key);
    let active = this.snapshot.active;
    if (active === key) {
      active = tabs[Math.min(index, tabs.length - 1)]?.key ?? null;
      if (!active) this.editor?.setModel(null);
    }
    entry.dirtySub.dispose();
    entry.ref.dispose();
    this.entries.delete(key);
    this.emit({ tabs, active });
    if (active) this.activate(active);
  }

  /** Enregistre l'onglet actif (ou celui indiqué). */
  async save(key = this.snapshot.active) {
    if (!key) return;
    await this.entries.get(key)?.ref.object.save();
  }

  private updateDirty(key: string) {
    const entry = this.entries.get(key);
    if (!entry) return;
    const dirty = entry.ref.object.isDirty();
    this.emit({ tabs: this.snapshot.tabs.map((t) => (t.key === key ? { ...t, dirty } : t)) });
  }

  dispose() {
    for (const entry of this.entries.values()) {
      entry.dirtySub.dispose();
      entry.ref.dispose();
    }
    this.entries.clear();
    this.emit({ tabs: [], active: null });
  }
}
