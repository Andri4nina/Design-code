import { useEffect, useState } from "react";
import { getService, IExtensionService } from "@codingame/monaco-vscode-api/services";

import { Tag } from "../../shell/ui";

type ExtRow = {
  id: string;
  builtin: boolean;
  remote: boolean;
  activated: boolean;
  errors: number;
};

/** Extensions réellement chargées par VS Code (intégrées et installées), avec leur état. */
export function ExtensionsPanel() {
  const [rows, setRows] = useState<ExtRow[]>([]);

  useEffect(() => {
    let disposed = false;
    const subs: { dispose(): void }[] = [];
    void getService(IExtensionService).then((ext) => {
      if (disposed) return;
      const refresh = () => {
        const status = ext.getExtensionsStatus();
        setRows(
          ext.extensions
            .map((d) => {
              const s = status[d.identifier.value];
              return {
                id: d.identifier.value,
                builtin: d.isBuiltin,
                remote: d.extensionLocation.scheme === "vscode-remote",
                activated: Boolean(s?.activationStarted),
                errors: s?.runtimeErrors.length ?? 0,
              };
            })
            .sort((a, b) => Number(a.builtin) - Number(b.builtin) || a.id.localeCompare(b.id)),
        );
      };
      refresh();
      subs.push(ext.onDidChangeExtensions(refresh), ext.onDidChangeExtensionsStatus(refresh));
    });
    return () => {
      disposed = true;
      subs.forEach((s) => s.dispose());
    };
  }, []);

  const installed = rows.filter((r) => !r.builtin).length;

  return (
    <aside className="flex w-72 shrink-0 flex-col border-l border-ink-800">
      <h2 className="border-b border-ink-800 px-4 py-2.5 font-mono text-[11px] tracking-[0.2em] text-ink-500">
        EXTENSIONS ({installed} installées · {rows.length - installed} intégrées)
      </h2>
      <ul className="min-h-0 flex-1 overflow-auto py-1 font-mono text-[11px]">
        {rows.map((e) => (
          <li key={e.id} className="flex items-center justify-between gap-2 px-4 py-1">
            <span className={`truncate ${e.builtin ? "text-ink-500" : "text-ink-100"}`}>{e.id}</span>
            <span className="flex shrink-0 gap-1.5">
              {e.remote && <Tag tone="info">node</Tag>}
              {e.activated && <Tag tone="ok">actif</Tag>}
              {e.errors > 0 && <Tag tone="err">{e.errors} err</Tag>}
            </span>
          </li>
        ))}
      </ul>
    </aside>
  );
}
