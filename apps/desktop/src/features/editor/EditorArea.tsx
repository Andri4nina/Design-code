import { useEffect, useRef, useSyncExternalStore } from "react";
import * as monaco from "monaco-editor";

import { setOpenEditorHandler } from "../../editor/bridge";
import type { OpenOptions, TabsController } from "../../editor/tabs";

/** Barre d'onglets + éditeur Monaco unique. */
export function EditorArea({ tabs, onError }: { tabs: TabsController; onError: (message: string) => void }) {
  const container = useRef<HTMLDivElement>(null);
  const { tabs: list, active } = useSyncExternalStore(tabs.subscribe, tabs.getSnapshot);

  useEffect(() => {
    if (!container.current) return;
    const editor = monaco.editor.create(container.current, { automaticLayout: true, model: null });
    tabs.attach(editor);
    if (import.meta.env.DEV) Object.assign(window, { __dc: { monaco, editor, tabs } });

    const report = (e: unknown) => onError(e instanceof Error ? e.message : String(e));
    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => void tabs.save().catch(report));
    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyW, () => {
      const key = tabs.getSnapshot().active;
      if (key) void tabs.close(key).catch(report);
    });

    // Ouvertures demandées par VS Code / les extensions (aller à la définition…)
    const unregister = setOpenEditorHandler(async (modelRef, options) => {
      // `options` est en pratique un ITextEditorOptions (avec `selection`).
      const selection = (options as { selection?: OpenOptions["selection"] } | undefined)?.selection;
      await tabs.open(modelRef.object.textEditorModel.uri, { ref: modelRef as never, selection });
      return editor;
    });

    return () => {
      unregister();
      tabs.dispose();
      editor.dispose();
    };
  }, [tabs, onError]);

  const report = (e: unknown) => onError(e instanceof Error ? e.message : String(e));

  return (
    <main className="flex min-w-0 flex-1 flex-col">
      <div role="tablist" className="flex h-9 shrink-0 items-end gap-0.5 overflow-x-auto border-b border-ink-800 px-1">
        {list.map((tab) => (
          <div
            key={tab.key}
            role="tab"
            aria-selected={tab.key === active}
            className={`group flex shrink-0 items-center gap-1 rounded-t-md pr-1 font-mono text-xs ${
              tab.key === active ? "bg-ink-800 text-ink-100" : "text-ink-500 hover:text-ink-300"
            }`}
          >
            <button type="button" title={tab.uri.path} onClick={() => tabs.activate(tab.key)} className="py-1.5 pl-3">
              {tab.label}
            </button>
            <button
              type="button"
              aria-label={`Fermer ${tab.label}`}
              onClick={() => void tabs.close(tab.key).catch(report)}
              className="flex size-5 items-center justify-center rounded text-ink-500 hover:bg-ink-700 hover:text-ink-100"
            >
              {tab.dirty ? <span className="size-2 rounded-full bg-ink-300 group-hover:hidden" /> : null}
              <span className={tab.dirty ? "hidden group-hover:inline" : ""}>×</span>
            </button>
          </div>
        ))}
      </div>
      <div className="relative min-h-0 flex-1">
        <div ref={container} className="absolute inset-0" />
        {list.length === 0 && (
          <p className="pointer-events-none absolute inset-0 flex items-center justify-center text-sm text-ink-500">
            Choisissez un fichier dans l&apos;explorateur.
          </p>
        )}
      </div>
    </main>
  );
}
