import { useCallback, useEffect, useRef, useState } from "react";

import { errorMessage, ipc, type PreviewEvent, type PreviewLog, type ProjectInfo } from "../../ipc";
import { Button, Tag } from "../../shell/ui";

const FRAMEWORK_LABEL = { vite: "Vite", next: "Next.js", other: "script dev" } as const;
const MAX_LOGS = 500;

type State = { phase: "idle" | "starting" | "ready" | "exited"; url: string | null; exitCode: number | null };

/**
 * Aperçu web : lance le script `dev` du projet (Vite, Next.js ou autre), affiche la page
 * dans un cadre et la sortie du serveur en dessous.
 */
export function PreviewPanel({
  trusted,
  visible,
  onError,
}: {
  trusted: boolean;
  /** Le projet est redétecté à chaque affichage (package.json modifié entre-temps). */
  visible: boolean;
  onError: (message: string) => void;
}) {
  const [info, setInfo] = useState<ProjectInfo | null>(null);
  const [state, setState] = useState<State>({ phase: "idle", url: null, exitCode: null });
  const [logs, setLogs] = useState<PreviewLog[]>([]);
  const [command, setCommand] = useState<string | null>(null);
  const [frameKey, setFrameKey] = useState(0);
  const logEnd = useRef<HTMLDivElement>(null);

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

  const start = async () => {
    setLogs([]);
    setState({ phase: "starting", url: null, exitCode: null });
    try {
      const status = await ipc.previewStart(onEvent);
      setCommand(status.command);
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
              <Button onClick={() => setFrameKey((k) => k + 1)} title="Recharger la page">
                Recharger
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

      <div className="flex min-h-0 flex-1 flex-col bg-ink-900/40">
        {state.url && running ? (
          <iframe key={frameKey} src={state.url} title="Aperçu du projet" className="min-h-0 flex-1 border-0 bg-white" />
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
