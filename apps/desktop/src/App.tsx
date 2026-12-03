import { useEffect, useRef, useState } from "react";
import * as monaco from "monaco-editor";
import { getService, IExtensionService } from "@codingame/monaco-vscode-api/services";
import { setupServices, type SetupResult } from "./editor/setup";
import { ipc, type Workspace } from "./ipc";

type ExtRow = {
  id: string;
  builtin: boolean;
  location: string;
  activated: boolean;
  errors: number;
};

const SAMPLE_FILES = {
  "main.py": 'def greet(name: str) -> str:\n    return f"Bonjour {name}"\n\nprint(greet("Design Code"))\n',
  "index.ts": 'export function sum(a: number, b: number): number {\n  return a + b;\n}\n\nconsole.log(sum(2, 3));\n',
  "config.yaml": "name: design-code\nfeatures:\n  - preview\nname: cle-en-double\n",
  "main.rs": 'fn main() {\n    let name = "Design Code";\n    println!("Bonjour {name}");\n}\n',
} as const;
type SampleName = keyof typeof SAMPLE_FILES;

export default function App() {
  const container = useRef<HTMLDivElement>(null);
  const editorRef = useRef<monaco.editor.IStandaloneCodeEditor | null>(null);
  const [setup, setSetup] = useState<SetupResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [file, setFile] = useState<SampleName>("main.py");
  const [extensions, setExtensions] = useState<ExtRow[]>([]);
  const [workspace, setWorkspace] = useState<Workspace | null>(null);

  // Workspace enregistré par le moteur Rust (base SQLite globale)
  useEffect(() => {
    ipc
      .workspaceCurrent()
      .then(setWorkspace)
      .catch(() => setWorkspace(null)); // hors Tauri (navigateur)
  }, []);

  // Initialisation unique des services VS Code + création de l'éditeur
  useEffect(() => {
    let disposed = false;
    setupServices()
      .then(async (result) => {
        if (disposed || !container.current) return;
        setSetup(result);
        editorRef.current ??= monaco.editor.create(container.current, {
          automaticLayout: true,
        });
        if (import.meta.env.DEV) Object.assign(window, { __dc: { monaco, editor: editorRef.current } });
        const ext = await getService(IExtensionService);
        const refresh = () => {
          const status = ext.getExtensionsStatus();
          setExtensions(
            ext.extensions
              .map((d) => {
                const s = status[d.identifier.value];
                return {
                  id: d.identifier.value,
                  builtin: d.isBuiltin,
                  location: d.extensionLocation.scheme,
                  activated: Boolean(s?.activationStarted),
                  errors: s?.runtimeErrors.length ?? 0,
                };
              })
              .sort((a, b) => Number(a.builtin) - Number(b.builtin) || a.id.localeCompare(b.id)),
          );
        };
        refresh();
        ext.onDidChangeExtensions(refresh);
        ext.onDidChangeExtensionsStatus(refresh);
      })
      .catch((e: unknown) => setError(e instanceof Error ? `${e.message}\n${e.stack}` : String(e)));
    return () => {
      disposed = true;
    };
  }, []);

  // Ouverture du fichier sélectionné (sur le disque via l'Extension Host, sinon en mémoire)
  useEffect(() => {
    const editor = editorRef.current;
    if (!setup || !editor) return;
    let ref: Awaited<ReturnType<typeof monaco.editor.createModelReference>> | undefined;
    let cancelled = false;
    const uri =
      setup.mode === "remote" && setup.remote
        ? monaco.Uri.from({
            scheme: "vscode-remote",
            authority: `127.0.0.1:${setup.remote.port}`,
            path: `${setup.remote.workspace}/${file}`,
          })
        : monaco.Uri.file(`/sandbox/${file}`);
    monaco.editor
      .createModelReference(uri, setup.mode === "local" ? SAMPLE_FILES[file] : undefined)
      .then((r) => {
        if (cancelled) return r.dispose();
        ref = r;
        editor.setModel(r.object.textEditorModel);
      })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)));
    return () => {
      cancelled = true;
      ref?.dispose();
    };
  }, [setup, file]);

  const userExts = extensions.filter((e) => !e.builtin);

  return (
    <div className="flex h-screen flex-col bg-ink-950 text-ink-100">
      <header className="flex h-11 shrink-0 items-center justify-between border-b border-ink-800 px-4">
        <div className="flex items-center gap-2.5 font-mono text-xs tracking-[0.2em]">
          <span className="size-2 bg-signal-400" aria-hidden />
          DESIGN CODE
          <span className="tracking-normal text-ink-500">· prototype extension host</span>
          {workspace && (
            <span className="tracking-normal text-ink-300" title={workspace.path}>
              · {workspace.name}
            </span>
          )}
        </div>
        <ModeBadge setup={setup} error={error} />
      </header>

      <div className="flex min-h-0 flex-1">
        <main className="flex min-w-0 flex-1 flex-col">
          <nav className="flex h-9 shrink-0 items-end gap-1 border-b border-ink-800 px-2">
            {(Object.keys(SAMPLE_FILES) as SampleName[]).map((name) => (
              <button
                key={name}
                type="button"
                onClick={() => setFile(name)}
                className={`rounded-t-md px-3 py-1.5 font-mono text-xs transition-colors ${
                  file === name ? "bg-ink-800 text-ink-100" : "text-ink-500 hover:text-ink-300"
                }`}
              >
                {name}
              </button>
            ))}
          </nav>
          <div ref={container} className="min-h-0 flex-1" />
        </main>

        <aside className="flex w-80 shrink-0 flex-col border-l border-ink-800">
          <h2 className="border-b border-ink-800 px-4 py-2.5 font-mono text-[11px] tracking-[0.2em] text-ink-500">
            EXTENSIONS ({userExts.length} installées · {extensions.length - userExts.length} intégrées)
          </h2>
          {error && (
            <pre className="max-h-48 overflow-auto border-b border-ink-800 bg-flare-400/10 p-3 text-[11px] whitespace-pre-wrap text-flare-400">
              {error}
            </pre>
          )}
          <ul className="min-h-0 flex-1 overflow-auto py-1 font-mono text-[11px]">
            {extensions.map((e) => (
              <li key={e.id} className="flex items-center justify-between gap-2 px-4 py-1">
                <span className={`truncate ${e.builtin ? "text-ink-500" : "text-ink-100"}`}>{e.id}</span>
                <span className="flex shrink-0 gap-1.5">
                  {e.location === "vscode-remote" && <Tag tone="info">node</Tag>}
                  {e.activated && <Tag tone="ok">actif</Tag>}
                  {e.errors > 0 && <Tag tone="err">{e.errors} err</Tag>}
                </span>
              </li>
            ))}
          </ul>
        </aside>
      </div>
    </div>
  );
}

function ModeBadge({ setup, error }: { setup: SetupResult | null; error: string | null }) {
  if (error) return <Tag tone="err">erreur d&apos;initialisation</Tag>;
  if (!setup) return <Tag tone="info">initialisation…</Tag>;
  return setup.mode === "remote" ? (
    <Tag tone="ok">extension host Node · 127.0.0.1:{setup.remote?.port}</Tag>
  ) : (
    <Tag tone="info">mode local (sans extension host Node)</Tag>
  );
}

function Tag({ tone, children }: { tone: "ok" | "info" | "err"; children: React.ReactNode }) {
  const tones = {
    ok: "border-signal-400/40 text-signal-400",
    info: "border-ink-700 text-ink-300",
    err: "border-flare-400/50 text-flare-400",
  };
  return <span className={`rounded border px-1.5 py-0.5 font-mono text-[10px] ${tones[tone]}`}>{children}</span>;
}
