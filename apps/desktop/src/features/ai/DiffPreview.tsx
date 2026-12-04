import { useEffect, useRef } from "react";
import * as monaco from "monaco-editor";

let seq = 0;

/** Diff en ligne (lecture seule) d'une écriture proposée par l'agent. */
export function DiffPreview({ path, before, after }: { path: string; before: string | null; after: string }) {
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!box.current) return;
    const n = ++seq;
    const original = monaco.editor.createModel(
      before ?? "",
      undefined,
      monaco.Uri.from({ scheme: "dc-ai", path: `/${path}`, query: `a${n}` }),
    );
    const modified = monaco.editor.createModel(after, undefined, monaco.Uri.from({ scheme: "dc-ai", path: `/${path}`, query: `b${n}` }));
    const diff = monaco.editor.createDiffEditor(box.current, {
      automaticLayout: true,
      readOnly: true,
      renderSideBySide: false,
      minimap: { enabled: false },
      scrollBeyondLastLine: false,
      lineNumbers: "off",
      folding: false,
      glyphMargin: false,
      renderOverviewRuler: false,
      hideUnchangedRegions: { enabled: true, contextLineCount: 2, minimumLineCount: 3 },
    });
    diff.setModel({ original, modified });
    return () => {
      diff.dispose();
      original.dispose();
      modified.dispose();
    };
  }, [path, before, after]);

  return <div ref={box} className="h-56 w-full border-y border-ink-800" />;
}
