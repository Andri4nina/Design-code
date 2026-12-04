import type * as monaco from "monaco-editor";
import { useCallback, useEffect, useRef, useState } from "react";

import type { OpenOptions } from "../../editor/tabs";
import { errorMessage, ipc, type PreviewEvent, type PreviewLog, type PreviewStatus, type ProjectInfo } from "../../ipc";
import { Button, Tag } from "../../shell/ui";
import { Inspector, type PickedElement } from "../visual/Inspector";

const FRAMEWORK_LABEL = { vite: "Vite", next: "Next.js", other: "script dev" } as const;
const MAX_LOGS = 500;

type State = { phase: "idle" | "starting" | "ready" | "exited"; url: string | null; exitCode: number | null };

/** Message du script de sélection injecté dans la page (éditeur visuel). */
type OverlayMessage =
  | { designCode: 1; type: "ready" }
  | { designCode: 1; type: "select" | "update"; element: PickedElement };

/**
 * Aperçu web : lance le script `dev` du projet (Vite, Next.js ou autre), affiche la page
 * dans un cadre et la sortie du serveur en dessous. Pour un projet Vite, l'éditeur visuel
 * permet de sélectionner un élément de la page et de modifier ses classes Tailwind.
 */
export function PreviewPanel({
  root,
  trusted,
  visible,
  onOpen,
  onError,
}: {
  root: monaco.Uri;
  trusted: boolean;
  /** Le projet est redétecté à chaque affichage (package.json modifié entre-temps). */
  visible: boolean;
  onOpen: (uri: monaco.Uri, options?: OpenOptions) => void;
  onError: (message: string) => void;
}) {
  const [info, setInfo] = useState<ProjectInfo | null>(null);
  const [state, setState] = useState<State>({ phase: "idle", url: null, exitCode: null });
  const [logs, setLogs] = useState<PreviewLog[]>([]);
  const [command, setCommand] = useState<string | null>(null);
  const [frameKey, setFrameKey] = useState(0);
  const logEnd = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  /** `undefined` : aperçu non lancé ; `null` : éditeur visuel actif ; sinon la raison de son absence. */
  const [visualUnavailable, setVisualUnavailable] = useState<string | null | undefined>(undefined);
  /** Nombre de chargements de la page avec le script de sélection (0 : pas encore). */
  const [overlayLoads, setOverlayLoads] = useState(0);
  const overlayReady = overlayLoads > 0;
  const [selecting, setSelecting] = useState(false);
  const [picked, setPicked] = useState<PickedElement | null>(null);

  const onEvent = useCallback((e: PreviewEvent) => {
    if (e.type === "log") {
      setLogs((l) => [...l.slice(-(MAX_LOGS - 1)), { stream: e.stream, line: e.line }]);
    } else if (e.type === "ready") {
      setState((s) => ({ ...s, phase: "ready", url: e.url }));
    } else {
      setState((s) => ({ ...s, phase: "exited", exitCode: e.code }));
    }
  }, []);

  useEffect(() => {
    if (visible) ipc.projectDetect().then(setInfo, (e: unknown) => onError(errorMessage(e)));
  }, [visible, onError]);

  useEffect(() => {
    // Aperçu lancé avant un rechargement de la fenêtre : on le reprend.
    ipc.previewAttach(onEvent).then((status) => {
      if (!status) return;
      setCommand(status.command);
      setVisualUnavailable(status.visualUnavailable);
      setLogs(status.logs);
      setState({
        phase: !status.running ? "exited" : status.url ? "ready" : "starting",
        url: status.url,
        exitCode: status.exitCode,
      });
    }, (e: unknown) => onError(errorMessage(e)));
  }, [onEvent, onError]);

  useEffect(() => {
    logEnd.current?.scrollIntoView({ block: "end" });
  }, [logs]);

  const origin = state.url ? new URL(state.url).origin : null;
  const send = useCallback(
    (message: Record<string, unknown>) => {
      if (origin) frame.current?.contentWindow?.postMessage({ designCode: 1, ...message }, origin);
    },
    [origin],
  );

  // Messages du script de sélection : seulement ceux du cadre d'aperçu, à son origine.
  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (e.source !== frame.current?.contentWindow || e.origin !== origin) return;
      const m = e.data as OverlayMessage;
      if (m?.designCode !== 1) return;
      if (m.type === "ready") setOverlayLoads((n) => n + 1);
      else if (m.type === "select") setPicked(m.element);
      else if (m.type === "update") setPicked((p) => (p && p.loc === m.element.loc ? m.element : p));
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [origin]);

  // La page (re)chargée a perdu son état : on lui renvoie le mode et la sélection.
  useEffect(() => {
    if (overlayLoads > 0) send({ type: "mode", enabled: selecting });
  }, [overlayLoads, selecting, send]);
  useEffect(() => {
    if (overlayLoads > 0 && picked) send({ type: "select", loc: picked.loc });
    // Seulement au chargement de la page, pas à chaque mise à jour de la sélection.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [overlayLoads, send]);

  // Page chargée avant que le serveur ne réponde (page d'erreur sans script) : un seul
  // rechargement automatique, seulement quand l'éditeur visuel est actif.
  const retried = useRef<string | null>(null);
  useEffect(() => {
    if (state.phase !== "ready" || !state.url || visualUnavailable !== null || overlayLoads > 0) return;
    if (retried.current === state.url) return;
    const url = state.url;
    const timer = window.setTimeout(() => {
      retried.current = url;
      setFrameKey((k) => k + 1);
    }, 10_000);
    return () => window.clearTimeout(timer);
  }, [state.phase, state.url, visualUnavailable, overlayLoads]);

  const resetVisual = () => {
    setOverlayLoads(0);
    setSelecting(false);
    setPicked(null);
  };
  const reload = () => {
    setOverlayLoads(0);
    setFrameKey((k) => k + 1);
  };

  const start = async () => {
    setLogs([]);
    setState({ phase: "starting", url: null, exitCode: null });
    resetVisual();
    try {
      const status: PreviewStatus = await ipc.previewStart(onEvent);
      setCommand(status.command);
      setVisualUnavailable(status.visualUnavailable);
    } catch (e) {
      setState({ phase: "idle", url: null, exitCode: null });
      onError(errorMessage(e));
    }
  };
  const stop = () => void ipc.previewStop().catch((e: unknown) => onError(errorMessage(e)));

  const running = state.phase === "starting" || state.phase === "ready";
  const blocked = !info?.devScript
    ? info?.framework == null
      ? "Aucun package.json à la racine du dossier : pas de projet web à prévisualiser."
      : "Le package.json n'a pas de script « dev »."
    : !trusted
      ? "Dossier en mode restreint : l'aperçu exécute les scripts du projet, faites d'abord confiance au dossier."
      : info.needsInstall
        ? `Dépendances absentes : lancez « ${info.command?.split(" ")[0] ?? "npm"} install » dans le terminal.`
        : null;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center gap-2 border-b border-ink-800 px-4 py-2 text-xs">
        {info?.framework && <Tag tone="info">{FRAMEWORK_LABEL[info.framework]}</Tag>}
        <span className="min-w-0 truncate font-mono text-[11px] text-ink-300" title={command ?? info?.command ?? ""}>
          {command ?? info?.command ?? "—"}
        </span>
        {state.phase === "starting" && <Tag tone="info">démarrage…</Tag>}
        {state.phase === "ready" && <Tag tone="ok">en ligne</Tag>}
        {state.phase === "exited" && <Tag tone="warn">arrêté{state.exitCode != null ? ` (code ${state.exitCode})` : ""}</Tag>}
        <span className="ml-auto flex shrink-0 gap-2">
          {state.url && running && (
            <>
              <span className="self-center font-mono text-[11px] text-ink-500">{state.url}</span>
              <Button onClick={reload} title="Recharger la page">
                Recharger
              </Button>
              <Button
                variant={selecting ? "primary" : "ghost"}
                onClick={() => setSelecting((s) => !s)}
                disabled={!overlayReady}
                title={
                  visualUnavailable
                    ? `Éditeur visuel indisponible : ${visualUnavailable}`
                    : overlayReady
                      ? "Cliquer un élément de la page pour modifier ses classes"
                      : "En attente du script de sélection dans la page…"
                }
              >
                Sélectionner
              </Button>
            </>
          )}
          {running ? (
            <Button onClick={stop}>Arrêter</Button>
          ) : (
            <Button variant="primary" onClick={() => void start()} disabled={blocked !== null} title={blocked ?? undefined}>
              Démarrer l&apos;aperçu
            </Button>
          )}
        </span>
      </div>

      <div className="flex min-h-0 flex-1 bg-ink-900/40">
        {state.url && running ? (
          <>
            <iframe
              ref={frame}
              key={frameKey}
              src={state.url}
              title="Aperçu du projet"
              className="min-w-0 flex-1 border-0 bg-white"
            />
            {picked && (
              <Inspector
                root={root}
                element={picked}
                onPreview={(className) => send(className === null ? { type: "endPreview" } : { type: "preview", className })}
                onClose={() => {
                  send({ type: "clear" });
                  setPicked(null);
                }}
                onOpen={onOpen}
                onError={onError}
              />
            )}
          </>
        ) : (
          <div className="flex flex-1 items-center justify-center px-8 text-center text-sm text-ink-500">
            {state.phase === "starting"
              ? "Démarrage du serveur de développement…"
              : (blocked ?? "Démarrez l'aperçu pour afficher le projet ici.")}
          </div>
        )}
      </div>

      <div className="h-44 shrink-0 overflow-auto border-t border-ink-800 bg-ink-950 px-4 py-2 font-mono text-[11px] leading-relaxed">
        {logs.length === 0 && <p className="text-ink-500">Sortie du serveur.</p>}
        {logs.map((l, i) => (
          <p
            key={i}
            className={`break-all whitespace-pre-wrap ${
              l.stream === "stderr" ? "text-flare-400" : l.stream === "system" ? "text-signal-400" : "text-ink-300"
            }`}
          >
            {l.line}
          </p>
        ))}
        <div ref={logEnd} />
      </div>
    </div>
  );
}
