import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import type * as monaco from "monaco-editor";

import { closeFolder, openFolderDialog, setTrust } from "../app/actions";
import { quickOpen } from "../editor/commands";
import { showPalette, type ShellCommand } from "../editor/palette";
import { setupEditor, type EditorSession } from "../editor/setup";
import { TabsController, type OpenOptions } from "../editor/tabs";
import { EditorArea } from "../features/editor/EditorArea";
import { Explorer } from "../features/explorer/Explorer";
import { ExtensionsPanel } from "../features/extensions/ExtensionsPanel";
import { PreviewPanel } from "../features/preview/PreviewPanel";
import { DiffView, type DiffTarget } from "../features/scm/DiffView";
import { ScmPanel } from "../features/scm/ScmPanel";
import { useScm } from "../features/scm/useScm";
import { SearchPanel } from "../features/search/SearchPanel";
import { TaskBoard } from "../features/tasks/TaskBoard";
import { TerminalPanel } from "../features/terminal/TerminalPanel";
import { TestsPanel } from "../features/tests/TestsPanel";
import { errorMessage, type ExtHostInfo, type Workspace } from "../ipc";
import { Button, Logo, Tag } from "./ui";

type SideView = "explorer" | "search" | "scm";
/** Zone centrale : éditeur, tâches, aperçu, tests ou diff Git (tous montés sauf les tâches et le diff). */
type CenterView = "editor" | "tasks" | "preview" | "tests" | "diff";

/** Raccourcis globaux, interceptés avant l'éditeur et le terminal. */
type Shortcut = { match: (e: KeyboardEvent) => boolean; run: () => void };

const ctrl = (e: KeyboardEvent) => e.ctrlKey || e.metaKey;

/** Interface principale d'un dossier ouvert. */
export function Workbench({ workspace, extHost }: { workspace: Workspace; extHost: ExtHostInfo & { workspace: string } }) {
  const [session, setSession] = useState<EditorSession | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tabs] = useState(() => new TabsController());
  const { active } = useSyncExternalStore(tabs.subscribe, tabs.getSnapshot);
  const [side, setSide] = useState<SideView>("explorer");
  const [searchFocus, setSearchFocus] = useState(0);
  const [terminalOpen, setTerminalOpen] = useState(false);
  const [center, setCenter] = useState<CenterView>("editor");
  const [diff, setDiff] = useState<DiffTarget | null>(null);
  const scm = useScm(workspace.trusted);
  const showDiff = (target: DiffTarget) => {
    setDiff(target);
    setCenter("diff");
  };
  const closeDiff = () => {
    setDiff(null);
    setCenter("editor");
  };

  useEffect(() => {
    setupEditor({
      port: extHost.port,
      token: extHost.token,
      workspacePath: extHost.workspace,
      trusted: workspace.trusted,
    })
      .then(setSession)
      .catch((e: unknown) => setError(errorMessage(e)));
  }, [extHost, workspace.trusted]);

  const onError = useCallback((message: string) => setError(message), []);
  const run = useCallback(
    (action: () => Promise<unknown>) => void action().catch((e: unknown) => setError(errorMessage(e))),
    [],
  );
  const openFile = (uri: monaco.Uri, options?: OpenOptions) => {
    setCenter("editor");
    run(() => tabs.open(uri, options));
  };

  const shellCommands = (): ShellCommand[] => [
    { id: "dc.openFolder", label: "Ouvrir un dossier…", run: openFolderDialog },
    { id: "dc.closeFolder", label: "Fermer le dossier", run: closeFolder },
    { id: "dc.quickOpen", label: "Ouvrir un fichier… (Ctrl+P)", run: quickOpen },
    {
      id: "dc.search",
      label: "Rechercher dans les fichiers (Ctrl+Maj+F)",
      run: () => {
        setSide("search");
        setSearchFocus((n) => n + 1);
      },
    },
    { id: "dc.explorer", label: "Afficher l'explorateur (Ctrl+Maj+E)", run: () => setSide("explorer") },
    { id: "dc.scm", label: "Afficher le contrôle de source Git (Ctrl+Maj+G)", run: () => setSide("scm") },
    {
      id: "dc.tasks",
      label: "Afficher / masquer les tâches",
      run: () => setCenter((c) => (c === "tasks" ? "editor" : "tasks")),
    },
    {
      id: "dc.preview",
      label: "Afficher / masquer l'aperçu web",
      run: () => setCenter((c) => (c === "preview" ? "editor" : "preview")),
    },
    {
      id: "dc.tests",
      label: "Afficher / masquer les tests",
      run: () => setCenter((c) => (c === "tests" ? "editor" : "tests")),
    },
    { id: "dc.terminal", label: "Afficher / masquer le terminal (Ctrl+`)", run: () => setTerminalOpen((o) => !o) },
    { id: "dc.save", label: "Enregistrer le fichier (Ctrl+S)", run: () => tabs.save() },
    {
      id: "dc.closeTab",
      label: "Fermer l'onglet (Ctrl+W)",
      run: () => {
        const key = tabs.getSnapshot().active;
        return key ? tabs.close(key) : undefined;
      },
    },
    workspace.trusted
      ? { id: "dc.untrust", label: "Repasser le dossier en mode restreint", run: () => setTrust(workspace.id, false) }
      : { id: "dc.trust", label: "Faire confiance à ce dossier", run: () => setTrust(workspace.id, true) },
  ];
  const palette = () => run(() => showPalette(shellCommands(), tabs.editorInstance));

  useEffect(() => {
    if (!session) return;
    const shortcuts: Shortcut[] = [
      { match: (e) => (ctrl(e) && e.shiftKey && e.code === "KeyP") || e.key === "F1", run: palette },
      { match: (e) => ctrl(e) && !e.shiftKey && e.code === "KeyP", run: () => run(quickOpen) },
      {
        match: (e) => ctrl(e) && e.shiftKey && e.code === "KeyF",
        run: () => {
          setSide("search");
          setSearchFocus((n) => n + 1);
        },
      },
      { match: (e) => ctrl(e) && e.shiftKey && e.code === "KeyE", run: () => setSide("explorer") },
      { match: (e) => ctrl(e) && e.shiftKey && e.code === "KeyG", run: () => setSide("scm") },
      { match: (e) => ctrl(e) && e.code === "Backquote", run: () => setTerminalOpen((o) => !o) },
    ];
    const onKey = (e: KeyboardEvent) => {
      const s = shortcuts.find((sc) => sc.match(e));
      if (!s) return;
      e.preventDefault();
      e.stopPropagation();
      s.run();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [session, run]);

  const sideTab = (view: SideView, label: string, hint: string) => (
    <button
      type="button"
      title={hint}
      aria-pressed={side === view}
      onClick={() => {
        setSide(view);
        if (view === "search") setSearchFocus((n) => n + 1);
      }}
      className={`font-mono text-[11px] tracking-[0.2em] ${side === view ? "text-ink-100" : "text-ink-500 hover:text-ink-300"}`}
    >
      {label}
    </button>
  );

  return (
    <div className="flex h-screen flex-col bg-ink-950 text-ink-100 scheme-dark">
      <header className="flex h-11 shrink-0 items-center justify-between gap-4 border-b border-ink-800 px-4">
        <div className="flex min-w-0 items-center gap-3">
          <Logo />
          <span className="truncate text-sm text-ink-300" title={workspace.path}>
            {workspace.name}
          </span>
          {workspace.trusted ? <Tag tone="ok">approuvé</Tag> : <Tag tone="warn">mode restreint</Tag>}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {session ? (
            <Tag tone="ok" title="Extension Host Node (serveur VSCodium)">
              extension host · {session.authority}
            </Tag>
          ) : (
            !error && <Tag tone="info">connexion…</Tag>
          )}
          {session && (
            <>
              <Button onClick={palette} title="Palette de commandes (Ctrl+Maj+P)">
                Commandes
              </Button>
              <Button
                onClick={() => setCenter((c) => (c === "tasks" ? "editor" : "tasks"))}
                variant={center === "tasks" ? "primary" : "ghost"}
                title="Tableau des tâches du dossier"
              >
                Tâches
              </Button>
              <Button
                onClick={() => setCenter((c) => (c === "preview" ? "editor" : "preview"))}
                variant={center === "preview" ? "primary" : "ghost"}
                title="Aperçu web du projet (script dev)"
              >
                Aperçu
              </Button>
              <Button
                onClick={() => setCenter((c) => (c === "tests" ? "editor" : "tests"))}
                variant={center === "tests" ? "primary" : "ghost"}
                title="Tests du projet (Vitest, Jest, bun test, cargo test)"
              >
                Tests
              </Button>
              <Button onClick={() => setTerminalOpen((o) => !o)} title="Afficher / masquer le terminal (Ctrl+`)">
                Terminal
              </Button>
            </>
          )}
          <Button onClick={() => run(openFolderDialog)}>Ouvrir…</Button>
          <Button onClick={() => run(closeFolder)}>Fermer le dossier</Button>
        </div>
      </header>

      {!workspace.trusted && (
        <div className="flex shrink-0 items-center justify-between gap-4 border-b border-flare-400/30 bg-flare-400/10 px-4 py-2 text-xs text-ink-100">
          <p>
            <strong className="font-semibold text-flare-400">Mode restreint.</strong> Les extensions qui ne déclarent pas
            fonctionner sans confiance sont désactivées pour ce dossier. N&apos;approuvez que les dossiers dont vous
            connaissez la provenance.
          </p>
          <Button variant="primary" onClick={() => run(() => setTrust(workspace.id, true))}>
            Faire confiance à ce dossier
          </Button>
        </div>
      )}

      {error && (
        <div role="alert" className="flex shrink-0 items-start justify-between gap-4 border-b border-flare-400/40 bg-flare-400/10 px-4 py-2">
          <pre className="max-h-32 overflow-auto text-xs whitespace-pre-wrap text-flare-400">{error}</pre>
          <button type="button" onClick={() => setError(null)} className="text-xs text-ink-300 hover:text-ink-100">
            Fermer
          </button>
        </div>
      )}

      {session ? (
        <div className="flex min-h-0 flex-1">
          <section className="flex w-72 shrink-0 flex-col border-r border-ink-800">
            <div className="flex items-center gap-4 border-b border-ink-800 px-4 py-2.5">
              {sideTab("explorer", "EXPLORATEUR", "Explorateur (Ctrl+Maj+E)")}
              {sideTab("search", "RECHERCHE", "Rechercher dans les fichiers (Ctrl+Maj+F)")}
              {sideTab("scm", "GIT", "Contrôle de source (Ctrl+Maj+G)")}
              {side === "explorer" && workspace.trusted && (
                <button
                  type="button"
                  onClick={() => run(() => setTrust(workspace.id, false))}
                  className="ml-auto text-[11px] whitespace-nowrap text-ink-500 hover:text-ink-300"
                  title="Repasser ce dossier en mode restreint"
                >
                  retirer la confiance
                </button>
              )}
            </div>
            {/* Les deux vues restent montées : l'arborescence et la recherche gardent leur état. */}
            <div className={side === "explorer" ? "flex min-h-0 flex-1 flex-col" : "hidden"}>
              <Explorer root={session.root} activeKey={active} onOpen={(uri) => openFile(uri)} />
            </div>
            <div className={side === "search" ? "flex min-h-0 flex-1 flex-col" : "hidden"}>
              <SearchPanel root={session.root} onOpen={openFile} focusSignal={searchFocus} />
            </div>
            <div className={side === "scm" ? "flex min-h-0 flex-1 flex-col" : "hidden"}>
              <ScmPanel
                scm={scm}
                trusted={workspace.trusted}
                visible={side === "scm"}
                selected={center === "diff" && diff ? { path: diff.change.path, staged: diff.staged } : null}
                onDiff={(change, staged) => showDiff({ change, staged })}
              />
            </div>
          </section>
          <div className="flex min-w-0 flex-1 flex-col">
            <div className={center === "editor" ? "flex min-h-0 flex-1 flex-col" : "hidden"}>
              <EditorArea tabs={tabs} onError={onError} />
            </div>
            {/* Toujours monté : le serveur et ses journaux restent quand on revient à l'éditeur. */}
            <div className={center === "preview" ? "flex min-h-0 flex-1 flex-col" : "hidden"}>
              <PreviewPanel root={session.root} trusted={workspace.trusted} visible={center === "preview"} onOpen={openFile} onError={onError} />
            </div>
            <div className={center === "tests" ? "flex min-h-0 flex-1 flex-col" : "hidden"}>
              <TestsPanel
                root={session.root}
                trusted={workspace.trusted}
                visible={center === "tests"}
                onOpen={openFile}
                onError={onError}
              />
            </div>
            {center === "diff" && diff && scm.status && (
              <DiffView
                key={`${diff.staged}-${diff.change.path}`}
                workspaceRoot={session.root}
                repoRoot={scm.status.root}
                target={diff}
                onOpenFile={(uri) => openFile(uri)}
                onClose={closeDiff}
                onError={onError}
              />
            )}
            {center === "tasks" && (
              <TaskBoard
                root={session.root}
                trusted={workspace.trusted}
                activeKey={active}
                onOpen={(uri) => openFile(uri)}
                onError={onError}
              />
            )}
            <div className={terminalOpen ? "h-72 shrink-0 border-t border-ink-800" : "hidden"}>
              <TerminalPanel root={session.root} visible={terminalOpen} onError={onError} />
            </div>
          </div>
          {/* Masqué (pas démonté) pendant l'affichage des tâches, qui ont besoin de la largeur. */}
          <div className={center === "editor" ? "flex" : "hidden"}>
            <ExtensionsPanel authority={session.authority} trusted={workspace.trusted} />
          </div>
        </div>
      ) : (
        <div className="flex flex-1 items-center justify-center text-sm text-ink-500">
          {error ? "L'éditeur n'a pas pu démarrer." : "Connexion à l'Extension Host…"}
        </div>
      )}

      <footer className="flex h-6 shrink-0 items-center gap-4 border-t border-ink-800 px-3 font-mono text-[11px] text-ink-500">
        {scm.status && (
          <button
            type="button"
            onClick={() => setSide("scm")}
            title={`Dépôt : ${scm.status.root} — contrôle de source (Ctrl+Maj+G)`}
            className="flex items-center gap-1.5 hover:text-ink-100"
          >
            <span className="text-signal-400">⎇</span>
            {scm.status.branch ?? "HEAD détachée"}
            {scm.status.changes.length > 0 && <span>· {scm.status.changes.length} modif.</span>}
            {scm.status.ahead > 0 && <span>↑{scm.status.ahead}</span>}
            {scm.status.behind > 0 && <span>↓{scm.status.behind}</span>}
          </button>
        )}
        {!workspace.trusted && <span>Git désactivé (mode restreint)</span>}
        <span className="ml-auto truncate" title={workspace.path}>
          {workspace.path}
        </span>
      </footer>
    </div>
  );
}
