import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import type * as monaco from "monaco-editor";
import {
  Blocks,
  ChevronDown,
  ChevronsUpDown,
  CircleHelp,
  FlaskConical,
  Gauge,
  Files,
  GitBranch,
  GitCommitHorizontal,
  Keyboard,
  LayoutTemplate,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  SquareKanban,
  SquareTerminal,
  Workflow,
  type LucideIcon,
} from "lucide-react";

import { closeFolder, openFolder, openFolderDialog, setTrust } from "../app/actions";
import { quickOpen } from "../editor/commands";
import { showPalette, type ShellCommand } from "../editor/palette";
import { setupEditor, type EditorSession } from "../editor/setup";
import { TabsController, type OpenOptions } from "../editor/tabs";
import { AgentPanel } from "../features/ai/AgentPanel";
import { agentBus } from "../features/ai/bus";
import type { ConversationContext } from "../features/ai/conversation";
import { relativePath } from "../features/ai/tools";
import { EditorArea } from "../features/editor/EditorArea";
import { Explorer } from "../features/explorer/Explorer";
import { ExtensionsPanel } from "../features/extensions/ExtensionsPanel";
import { TourBackdrop, TourSpot, WelcomeDialog, WhatsNewDialog } from "../features/onboarding/Onboarding";
import { updates } from "../features/updates/updates";
import { startupScreen, tour, useTourStep } from "../features/onboarding/tour";
import { PreviewPanel } from "../features/preview/PreviewPanel";
import { GitWorkspace } from "../features/scm/GitWorkspace";
import { type DiffTarget } from "../features/scm/DiffView";
import { ScmPanel } from "../features/scm/ScmPanel";
import { useScm } from "../features/scm/useScm";
import { SearchPanel } from "../features/search/SearchPanel";
import { TaskBoard } from "../features/tasks/TaskBoard";
import { TerminalPanel } from "../features/terminal/TerminalPanel";
import { TestsPanel } from "../features/tests/TestsPanel";
import { QualityPanel } from "../features/quality/QualityPanel";
import { CiPanel } from "../features/ci/CiPanel";
import { errorMessage, ipc, type ExtHostInfo, type Workspace } from "../ipc";
import { LogoMark } from "./logo-mark";
import { Menu, type MenuItem } from "./Menu";
import { Button } from "./ui";

/** Espaces de travail du rail de navigation. */
type View = "files" | "search" | "preview" | "tasks" | "git" | "tests" | "quality" | "ci" | "extensions";

const VIEWS: { id: View; label: string; title: string; icon: LucideIcon; shortcut?: string }[] = [
  { id: "files", label: "Files", title: "Fichiers et éditeur", icon: Files, shortcut: "Ctrl+Maj+E" },
  { id: "search", label: "Search", title: "Rechercher dans les fichiers", icon: Search, shortcut: "Ctrl+Maj+F" },
  { id: "preview", label: "Preview", title: "Aperçu web et éditeur visuel", icon: LayoutTemplate },
  { id: "tasks", label: "Tasks", title: "Tableau des tâches", icon: SquareKanban },
  { id: "git", label: "Git", title: "Contrôle de source", icon: GitBranch, shortcut: "Ctrl+Maj+G" },
  { id: "tests", label: "Tests", title: "Tests du projet", icon: FlaskConical },
  { id: "quality", label: "Qualité", title: "Qualité du code (ESLint, TypeScript, Clippy)", icon: Gauge },
  { id: "ci", label: "CI/CD", title: "CI/CD (GitHub Actions)", icon: Workflow },
  { id: "extensions", label: "Ext.", title: "Extensions (Open VSX)", icon: Blocks, shortcut: "Ctrl+Maj+X" },
];

const SHORTCUTS: [string, string][] = [
  ["Ctrl+Maj+P / F1", "Palette de commandes"],
  ["Ctrl+P", "Ouvrir un fichier"],
  ["Ctrl+Maj+E", "Fichiers"],
  ["Ctrl+Maj+F", "Rechercher dans les fichiers"],
  ["Ctrl+Maj+G", "Git"],
  ["Ctrl+Maj+X", "Extensions"],
  ["Ctrl+`", "Terminal"],
  ["Ctrl+L", "Agent IA"],
  ["Ctrl+S", "Enregistrer"],
  ["Ctrl+W", "Fermer l'onglet"],
  ["Ctrl+Entrée", "Valider (panneau Git)"],
];

const viewKey = (workspaceId: string) => `dc.view.${workspaceId}`;

function storedView(workspaceId: string): View {
  const saved = localStorage.getItem(viewKey(workspaceId));
  return VIEWS.some((v) => v.id === saved) ? (saved as View) : "files";
}

/** Raccourcis globaux, interceptés avant l'éditeur et le terminal. */
type Shortcut = { match: (e: KeyboardEvent) => boolean; run: () => void };

const ctrl = (e: KeyboardEvent) => e.ctrlKey || e.metaKey;

/** Interface principale d'un dossier ouvert : barre globale, rail de navigation, espace de la vue. */
export function Workbench({ workspace, extHost }: { workspace: Workspace; extHost: ExtHostInfo & { workspace: string } }) {
  const [session, setSession] = useState<EditorSession | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tabs] = useState(() => new TabsController());
  // L'installation d'une mise à jour redémarre l'application : refusée tant qu'un fichier n'est pas enregistré.
  useEffect(() => updates.setUnsavedProbe(() => tabs.getSnapshot().tabs.filter((t) => t.dirty).length), [tabs]);
  const { active } = useSyncExternalStore(tabs.subscribe, tabs.getSnapshot);
  // Mémorisée par dossier : la page se recharge (confiance, extensions, rechargement de Vite au
  // premier lancement) et la vue revenait alors sur Fichiers.
  const [view, setView] = useState<View>(() => storedView(workspace.id));
  useEffect(() => localStorage.setItem(viewKey(workspace.id), view), [view, workspace.id]);
  const [searchFocus, setSearchFocus] = useState(0);
  const [terminalOpen, setTerminalOpen] = useState(false);
  const [agentOpen, setAgentOpen] = useState(() => localStorage.getItem("dc.agent.open") === "1");
  useEffect(() => localStorage.setItem("dc.agent.open", agentOpen ? "1" : "0"), [agentOpen]);
  const [diff, setDiff] = useState<DiffTarget | null>(null);
  const [intro, setIntro] = useState(startupScreen);
  const tourStep = useTourStep();
  // La fenêtre de mise à jour attend la fin de l'accueil, des nouveautés ou de la visite guidée.
  useEffect(() => {
    updates.setHeld(intro !== null || tourStep !== null);
    return () => updates.setHeld(false);
  }, [intro, tourStep]);
  const [recent, setRecent] = useState<Workspace[]>([]);
  const scm = useScm(workspace.trusted);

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

  useEffect(() => {
    ipc.workspaceRecent(8).then(
      (list) => setRecent(list.filter((w) => w.id !== workspace.id)),
      () => setRecent([]),
    );
  }, [workspace.id]);

  const onError = useCallback((message: string) => setError(message), []);
  const run = useCallback((action: () => Promise<unknown>) => void action().catch((e: unknown) => setError(errorMessage(e))), []);
  const openFile = (uri: monaco.Uri, options?: OpenOptions) => {
    setView((v) => (v === "files" || v === "search" || v === "extensions" ? v : "files"));
    run(() => tabs.open(uri, options));
  };
  // Le panneau s'ouvre aussi quand une autre vue lui envoie une demande (« Expliquer avec l'IA »).
  useEffect(() => agentBus.subscribe((r) => (r ? setAgentOpen(true) : setAgentOpen((o) => !o))), []);

  // Contexte stable de l'agent : lit l'état courant via des références.
  const openRef = useRef<(uri: monaco.Uri, line?: number) => void>(() => {});
  openRef.current = (uri, line) => openFile(uri, line ? { selection: { startLineNumber: line, startColumn: 1 } } : undefined);
  const agentContext = useMemo<ConversationContext | null>(() => {
    if (!session) return null;
    return {
      root: session.root,
      trusted: workspace.trusted,
      projectName: workspace.name,
      open: (uri, line) => openRef.current(uri, line),
      activeFile: () => {
        const key = tabs.getSnapshot().active;
        const tab = tabs.getSnapshot().tabs.find((t) => t.key === key);
        return tab ? relativePath(session.root, tab.uri) : null;
      },
    };
  }, [session, workspace.trusted, workspace.name, tabs]);

  const show = useCallback((v: View) => {
    setView(v);
    if (v === "search") setSearchFocus((n) => n + 1);
  }, []);

  const shellCommands = (): ShellCommand[] => [
    { id: "dc.openFolder", label: "Ouvrir un dossier…", run: openFolderDialog },
    { id: "dc.closeFolder", label: "Fermer le dossier", run: closeFolder },
    { id: "dc.quickOpen", label: "Ouvrir un fichier… (Ctrl+P)", run: quickOpen },
    ...VIEWS.map((v) => ({
      id: `dc.view.${v.id}`,
      label: `Afficher : ${v.title}${v.shortcut ? ` (${v.shortcut})` : ""}`,
      run: () => show(v.id),
    })),
    { id: "dc.terminal", label: "Afficher / masquer le terminal (Ctrl+`)", run: () => setTerminalOpen((o) => !o) },
    { id: "dc.agent", label: "Afficher / masquer l'agent IA (Ctrl+L)", run: () => setAgentOpen((o) => !o) },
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
      { match: (e) => ctrl(e) && e.shiftKey && e.code === "KeyF", run: () => show("search") },
      { match: (e) => ctrl(e) && e.shiftKey && e.code === "KeyE", run: () => show("files") },
      { match: (e) => ctrl(e) && e.shiftKey && e.code === "KeyG", run: () => show("git") },
      { match: (e) => ctrl(e) && e.shiftKey && e.code === "KeyX", run: () => show("extensions") },
      { match: (e) => ctrl(e) && e.code === "Backquote", run: () => setTerminalOpen((o) => !o) },
      { match: (e) => ctrl(e) && !e.shiftKey && e.code === "KeyL", run: () => setAgentOpen((o) => !o) },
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
    // `palette` lit l'état courant à chaque appel.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session, run, show]);

  const current = VIEWS.find((v) => v.id === view)!;
  const dock = view === "files" || view === "search" || view === "extensions" || view === "git";
  const editorVisible = view === "files" || view === "search" || view === "extensions";

  const projectItems: MenuItem[] = [
    ...recent.map((w) => ({
      key: w.id,
      label: (
        <span className="flex min-w-0 flex-col">
          <span className="truncate">{w.name}</span>
          <span className="truncate font-mono text-code-sm text-ink-500">{w.path}</span>
        </span>
      ),
      onSelect: () => run(() => openFolder(w.path)),
    })),
    ...(recent.length ? (["separator"] as const) : []),
    { key: "open", label: "Ouvrir un dossier…", onSelect: () => run(openFolderDialog) },
    { key: "close", label: "Fermer le dossier", onSelect: () => run(closeFolder) },
  ];

  return (
    <div className="flex h-screen flex-col bg-ink-950 font-sans text-ink-100 antialiased scheme-dark">
      {/* BARRE GLOBALE (40 px) */}
      <header className="flex h-10 shrink-0 items-center justify-between gap-gutter-md border-b border-ink-800 bg-ink-900 px-gutter-md">
        <div className="flex min-w-0 items-center gap-gutter-sm">
          <div className="flex items-center gap-gutter-xs border-r border-ink-800 pr-gutter-sm">
            <LogoMark className="size-5" />
            <span className="font-display text-title-sm tracking-tight">DESIGN CODE</span>
          </div>

          <Menu
            label="Changer de projet"
            items={projectItems}
            trigger={
              <>
                <span
                  className={`size-2 rounded-full ${workspace.trusted ? "bg-signal-400" : "bg-flare-400"}`}
                  title={workspace.trusted ? "Dossier approuvé" : "Mode restreint"}
                  aria-hidden
                />
                <span className="max-w-48 truncate text-label-md">{workspace.name}</span>
                {scm.status?.branch && <span className="font-mono text-code-sm text-ink-500">{scm.status.branch}</span>}
                <ChevronsUpDown className="size-3.5 text-ink-500" aria-hidden />
              </>
            }
          />

          <span className="text-ink-600" aria-hidden>
            /
          </span>

          <Menu
            label="Changer d'espace de travail"
            items={VIEWS.map((v) => ({
              key: v.id,
              label: (
                <>
                  <v.icon className="size-3.5 text-signal-400" aria-hidden />
                  {v.title}
                </>
              ),
              hint: v.shortcut,
              onSelect: () => show(v.id),
            }))}
            trigger={
              <span className="inline-flex items-center gap-gutter-xs rounded-sm border border-ink-800 bg-ink-850 px-gutter-sm py-0.5">
                <current.icon className="size-3.5 text-signal-400" aria-hidden />
                <span className="text-label-sm">{current.label}</span>
                <ChevronDown className="size-3.5 text-ink-500" aria-hidden />
              </span>
            }
          />
        </div>

        <TourSpot id="header.palette" side="bottom" className="hidden md:block">
          <button
            type="button"
            onClick={palette}
            disabled={!session}
            className="hidden w-72 min-w-0 items-center justify-between gap-gutter-md rounded border border-ink-800 bg-ink-950 px-gutter-sm py-1 transition-colors duration-100 hover:border-ink-600 md:flex"
          >
            <span className="flex min-w-0 items-center gap-gutter-xs text-ink-500">
              <Search className="size-3.5 shrink-0" aria-hidden />
              <span className="truncate text-body-sm">Fichiers ou commandes…</span>
            </span>
            <kbd className="shrink-0 rounded-sm border border-ink-800 bg-ink-800 px-gutter-xs font-mono text-code-sm text-ink-500">
              Ctrl+Maj+P
            </kbd>
          </button>
        </TourSpot>

        <div className="flex shrink-0 items-center gap-gutter-xs">
          <span
            className="inline-flex items-center gap-gutter-xs rounded-sm border border-ink-800 bg-ink-800 px-gutter-sm py-0.5 text-label-sm"
            title={session ? `Extension Host Node (serveur VSCodium) · ${session.authority}` : "Connexion à l'Extension Host…"}
          >
            <span className={`size-1.5 rounded-full ${session ? "bg-signal-400" : error ? "bg-flare-400" : "bg-ink-500"}`} aria-hidden />
            Extension Host
          </span>
          <button
            type="button"
            onClick={() => run(() => setTrust(workspace.id, !workspace.trusted))}
            title={
              workspace.trusted
                ? "Dossier approuvé — cliquer pour repasser en mode restreint"
                : "Mode restreint — cliquer pour faire confiance"
            }
            aria-label={workspace.trusted ? "Repasser en mode restreint" : "Faire confiance à ce dossier"}
            className={`inline-flex size-7 items-center justify-center rounded transition-colors duration-100 hover:bg-ink-800 ${
              workspace.trusted ? "text-signal-400" : "text-flare-400"
            }`}
          >
            {workspace.trusted ? <ShieldCheck className="size-4" aria-hidden /> : <ShieldAlert className="size-4" aria-hidden />}
          </button>
          <TourSpot id="header.agent" side="bottom">
            <button
              type="button"
              onClick={() => setAgentOpen((o) => !o)}
              aria-pressed={agentOpen}
              title="Agent IA (Ctrl+L)"
              aria-label="Afficher / masquer l'agent IA"
              className={`inline-flex h-7 items-center gap-gutter-xs rounded px-gutter-sm text-label-sm transition-colors duration-100 hover:bg-ink-800 ${
                agentOpen ? "bg-ink-800 text-signal-400" : "text-ink-300"
              }`}
            >
              <Sparkles className="size-4" aria-hidden />
              Agent
            </button>
          </TourSpot>
          <button
            type="button"
            onClick={() => setTerminalOpen((o) => !o)}
            aria-pressed={terminalOpen}
            title="Terminal (Ctrl+`)"
            aria-label="Afficher / masquer le terminal"
            className={`inline-flex size-7 items-center justify-center rounded transition-colors duration-100 hover:bg-ink-800 ${
              terminalOpen ? "text-signal-400" : "text-ink-300"
            }`}
          >
            <SquareTerminal className="size-4" aria-hidden />
          </button>
        </div>
      </header>

      {!workspace.trusted && (
        <div className="flex shrink-0 items-center justify-between gap-gutter-lg border-b border-flare-400/30 bg-flare-400/10 px-gutter-lg py-gutter-xs text-body-sm">
          <p>
            <strong className="font-semibold text-flare-400">Mode restreint.</strong> Extensions sans déclaration de confiance, Git, aperçu
            et tests sont désactivés. N&apos;approuvez que les dossiers dont vous connaissez la provenance.
          </p>
          <Button variant="primary" onClick={() => run(() => setTrust(workspace.id, true))}>
            Faire confiance à ce dossier
          </Button>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="flex shrink-0 items-start justify-between gap-gutter-lg border-b border-flare-400/40 bg-flare-400/10 px-gutter-lg py-gutter-xs"
        >
          <pre className="max-h-32 overflow-auto font-mono text-code-sm whitespace-pre-wrap text-flare-400">{error}</pre>
          <button type="button" onClick={() => setError(null)} className="text-label-sm text-ink-300 hover:text-ink-100">
            Fermer
          </button>
        </div>
      )}

      <div className="flex min-h-0 flex-1">
        {/* RAIL DE NAVIGATION (64 px, icônes seules) */}
        <nav
          aria-label="Espaces de travail"
          className="flex w-16 shrink-0 flex-col items-center justify-between border-r border-ink-800 bg-ink-900 py-gutter-xs"
        >
          <div className="flex w-full flex-col items-center">
            {VIEWS.map((v) => (
              <TourSpot key={v.id} id={`rail.${v.id}`} className="w-full">
                <RailButton
                  active={view === v.id}
                  onClick={() => show(v.id)}
                  icon={v.icon}
                  label={v.title}
                  title={v.shortcut ? `${v.title} (${v.shortcut})` : v.title}
                />
              </TourSpot>
            ))}
          </div>
          <div className="flex flex-col items-center">
            <TourSpot id="rail.help" side="rightEnd">
              <Menu
                label="Aide"
                align="up"
                items={[
                  { key: "tour", label: "Visite guidée", onSelect: () => tour.start() },
                  { key: "news", label: "Nouveautés", onSelect: () => setIntro("whatsNew") },
                  { key: "update", label: "Rechercher des mises à jour", onSelect: () => void updates.check(true) },
                  { key: "agent", label: "Agent IA", hint: "Ctrl+L", onSelect: () => setAgentOpen(true) },
                  { key: "palette", label: "Toutes les commandes", hint: "Ctrl+Maj+P", onSelect: palette },
                ]}
                trigger={<CircleHelp className="size-6 text-ink-500" strokeWidth={1.5} aria-hidden />}
              />
            </TourSpot>
            <Menu
              label="Raccourcis clavier"
              align="up"
              items={[]}
              header={
                <div className="w-72 px-gutter-md py-gutter-xs">
                  <p className="pb-gutter-xs text-label-sm tracking-wider text-ink-300 uppercase">Raccourcis</p>
                  <ul className="space-y-1">
                    {SHORTCUTS.map(([keys, what]) => (
                      <li key={keys} className="flex justify-between gap-gutter-md text-body-sm">
                        <span className="text-ink-300">{what}</span>
                        <kbd className="font-mono text-code-sm text-ink-500">{keys}</kbd>
                      </li>
                    ))}
                  </ul>
                </div>
              }
              trigger={<Keyboard className="size-6 text-ink-500" strokeWidth={1.5} aria-hidden />}
            />
          </div>
        </nav>

        {session ? (
          <>
            {/* DOCK GAUCHE : explorateur, recherche, extensions ou Git (montés en permanence pour garder leur état) */}
            {dock && (
              <aside className="flex w-72 shrink-0 flex-col border-r border-ink-800 bg-ink-900">
                <div className={view === "files" ? "flex min-h-0 flex-1 flex-col" : "hidden"}>
                  <DockTitle>Explorateur</DockTitle>
                  <Explorer root={session.root} activeKey={active} onOpen={(uri) => openFile(uri)} />
                </div>
                <div className={view === "search" ? "flex min-h-0 flex-1 flex-col" : "hidden"}>
                  <DockTitle>Recherche</DockTitle>
                  <SearchPanel root={session.root} onOpen={openFile} focusSignal={searchFocus} />
                </div>
                <div className={view === "extensions" ? "flex min-h-0 flex-1 flex-col" : "hidden"}>
                  <ExtensionsPanel authority={session.authority} trusted={workspace.trusted} />
                </div>
                <div className={view === "git" ? "flex min-h-0 flex-1 flex-col" : "hidden"}>
                  <ScmPanel
                    scm={scm}
                    trusted={workspace.trusted}
                    visible={view === "git"}
                    selected={diff ? { path: diff.change.path, staged: diff.staged } : null}
                    onDiff={(change, staged) => setDiff({ change, staged })}
                  />
                </div>
              </aside>
            )}

            <div className="flex min-w-0 flex-1 flex-col">
              <div className={editorVisible ? "flex min-h-0 flex-1 flex-col" : "hidden"}>
                <EditorArea tabs={tabs} onError={onError} />
              </div>
              {view === "git" && (
                <GitWorkspace
                  scm={scm}
                  trusted={workspace.trusted}
                  workspaceRoot={session.root}
                  diff={diff}
                  onOpenFile={(uri) => openFile(uri)}
                  onCloseDiff={() => setDiff(null)}
                  onError={onError}
                />
              )}
              {/* Toujours montés : serveur, exécutions et journaux restent quand on change de vue. */}
              <div className={view === "preview" ? "flex min-h-0 flex-1 flex-col" : "hidden"}>
                <PreviewPanel
                  root={session.root}
                  trusted={workspace.trusted}
                  visible={view === "preview"}
                  onOpen={openFile}
                  onError={onError}
                />
              </div>
              <div className={view === "tests" ? "flex min-h-0 flex-1 flex-col" : "hidden"}>
                <TestsPanel
                  root={session.root}
                  trusted={workspace.trusted}
                  visible={view === "tests"}
                  onOpen={openFile}
                  onError={onError}
                />
              </div>
              <div className={view === "quality" ? "flex min-h-0 flex-1 flex-col" : "hidden"}>
                <QualityPanel
                  root={session.root}
                  trusted={workspace.trusted}
                  visible={view === "quality"}
                  onOpen={openFile}
                  onError={onError}
                />
              </div>
              <div className={view === "ci" ? "flex min-h-0 flex-1 flex-col" : "hidden"}>
                <CiPanel
                  root={session.root}
                  trusted={workspace.trusted}
                  visible={view === "ci"}
                  onOpen={openFile}
                  onError={onError}
                />
              </div>
              {view === "tasks" && (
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
            {agentContext && <AgentPanel context={agentContext} visible={agentOpen} onClose={() => setAgentOpen(false)} />}
          </>
        ) : (
          <div className="flex flex-1 items-center justify-center text-body-md text-ink-500">
            {error ? "L'éditeur n'a pas pu démarrer." : "Connexion à l'Extension Host…"}
          </div>
        )}
      </div>

      <TourBackdrop />
      {intro === "welcome" && <WelcomeDialog onClose={() => setIntro(null)} onWhatsNew={() => setIntro("whatsNew")} />}
      {intro === "whatsNew" && <WhatsNewDialog onClose={() => setIntro(null)} />}

      {/* BARRE D'ÉTAT */}
      <footer className="flex h-6 shrink-0 items-center gap-gutter-lg border-t border-ink-800 bg-ink-900 px-gutter-md font-mono text-code-sm text-ink-500">
        {scm.status && (
          <button
            type="button"
            onClick={() => show("git")}
            title={`Dépôt : ${scm.status.root} — contrôle de source (Ctrl+Maj+G)`}
            className="flex items-center gap-1.5 hover:text-ink-100"
          >
            <GitCommitHorizontal className="size-3.5 text-signal-400" aria-hidden />
            {scm.status.branch ?? "HEAD détachée"}
            {scm.status.changes.length > 0 && <span>· {scm.status.changes.length} modif.</span>}
            {scm.status.ahead > 0 && <span>↑{scm.status.ahead}</span>}
            {scm.status.behind > 0 && <span>↓{scm.status.behind}</span>}
          </button>
        )}
        {!workspace.trusted && <span className="text-flare-400">Mode restreint</span>}
        <span className="ml-auto truncate" title={workspace.path}>
          {workspace.path}
        </span>
      </footer>
    </div>
  );
}

function RailButton({
  active,
  onClick,
  icon: Icon,
  label,
  title,
}: {
  active: boolean;
  onClick: () => void;
  icon: LucideIcon;
  label: string;
  title: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      aria-label={label}
      aria-current={active ? "page" : undefined}
      className={`relative flex h-14 w-full items-center justify-center transition-colors duration-100 before:absolute before:inset-y-2 before:left-0 before:w-0.5 before:rounded-r ${
        active ? "text-ink-100 before:bg-signal-400" : "text-ink-500 before:bg-transparent hover:text-ink-100"
      }`}
    >
      <Icon className="size-6" strokeWidth={1.5} aria-hidden />
    </button>
  );
}

function DockTitle({ children }: { children: ReactNode }) {
  return (
    <div className="flex h-8 shrink-0 items-center border-b border-ink-800 px-gutter-md text-label-sm tracking-wider text-ink-300 uppercase">
      {children}
    </div>
  );
}
