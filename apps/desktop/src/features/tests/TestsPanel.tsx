import { useCallback, useEffect, useRef, useState } from "react";
import * as monaco from "monaco-editor";

import type { OpenOptions } from "../../editor/tabs";
import {
  errorMessage,
  ipc,
  type PreviewLog,
  type SourceLocation,
  type TestCase,
  type TestEvent,
  type TestReport,
  type TestRunner,
  type TestTarget,
} from "../../ipc";
import { Button, Tag } from "../../shell/ui";

const MAX_LOGS = 2000;

type Run = {
  runner: TestRunner;
  command: string;
  running: boolean;
  exitCode: number | null;
  report: TestReport | null;
  error: string | null;
  durationMs: number | null;
};

const STATUS_GLYPH = {
  passed: { glyph: "✓", className: "text-signal-400", label: "réussi" },
  failed: { glyph: "✕", className: "text-flare-400", label: "échoué" },
  skipped: { glyph: "○", className: "text-ink-500", label: "ignoré" },
} as const;

function formatDuration(ms: number | null | undefined) {
  if (ms == null) return "";
  return ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(1)} s`;
}

/**
 * Tests du projet : lance Vitest, Jest, bun test ou cargo test, affiche les résultats par
 * fichier et ouvre l'éditeur sur la ligne en cause d'un échec.
 */
export function TestsPanel({
  root,
  trusted,
  visible,
  onOpen,
  onError,
}: {
  root: monaco.Uri;
  trusted: boolean;
  /** Les lanceurs sont redétectés à chaque affichage (package.json modifié entre-temps). */
  visible: boolean;
  onOpen: (uri: monaco.Uri, options?: OpenOptions) => void;
  onError: (message: string) => void;
}) {
  const [targets, setTargets] = useState<TestTarget[] | null>(null);
  const [selected, setSelected] = useState<TestRunner | null>(null);
  const [run, setRun] = useState<Run | null>(null);
  const [logs, setLogs] = useState<PreviewLog[]>([]);
  const [failedOnly, setFailedOnly] = useState(false);
  const [logsOpen, setLogsOpen] = useState(false);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const logEnd = useRef<HTMLDivElement>(null);

  const onEvent = useCallback((e: TestEvent) => {
    if (e.type === "log") {
      setLogs((l) => [...l.slice(-(MAX_LOGS - 1)), { stream: e.stream, line: e.line }]);
    } else {
      setRun((r) =>
        r && { ...r, running: false, exitCode: e.exitCode, report: e.report, error: e.error, durationMs: e.durationMs },
      );
      // Pas de rapport : la sortie est la seule explication.
      if (!e.report) setLogsOpen(true);
    }
  }, []);

  useEffect(() => {
    if (!visible) return;
    ipc.testsDetect().then((t) => {
      setTargets(t);
      setSelected((s) => (s && t.some((x) => x.runner === s) ? s : (t[0]?.runner ?? null)));
    }, (e: unknown) => onError(errorMessage(e)));
  }, [visible, onError]);

  useEffect(() => {
    // Exécution lancée avant un rechargement de la fenêtre : on la reprend.
    ipc.testsAttach(onEvent).then((s) => {
      if (!s) return;
      setRun({
        runner: s.runner,
        command: s.command,
        running: s.running,
        exitCode: s.exitCode,
        report: s.report,
        error: s.error,
        durationMs: s.durationMs,
      });
      setSelected(s.runner);
      setLogs(s.logs);
    }, (e: unknown) => onError(errorMessage(e)));
  }, [onEvent, onError]);

  useEffect(() => {
    if (logsOpen) logEnd.current?.scrollIntoView({ block: "end" });
  }, [logs, logsOpen]);

  const target = targets?.find((t) => t.runner === selected) ?? null;
  const blocked = !targets
    ? "Détection des tests…"
    : targets.length === 0
      ? "Aucun lanceur de tests reconnu à la racine du dossier (Vitest, Jest, bun test ou cargo test)."
      : !trusted
        ? "Dossier en mode restreint : les tests exécutent le code du projet, faites d'abord confiance au dossier."
        : target?.needsInstall
          ? `Dépendances absentes : lancez « ${target.command.split(" ")[0]} install » dans le terminal.`
          : null;

  const start = async () => {
    if (!selected) return;
    setLogs([]);
    setRun({
      runner: selected,
      command: target?.command ?? "",
      running: true,
      exitCode: null,
      report: null,
      error: null,
      durationMs: null,
    });
    try {
      const s = await ipc.testsRun(selected, onEvent);
      setRun((r) => r && { ...r, command: s.command });
    } catch (e) {
      setRun(null);
      onError(errorMessage(e));
    }
  };
  const stop = () => void ipc.testsStop().catch((e: unknown) => onError(errorMessage(e)));

  const open = (loc: SourceLocation) =>
    onOpen(monaco.Uri.joinPath(root, loc.path), {
      selection: { startLineNumber: loc.line, startColumn: loc.column ?? 1 },
    });

  const report = run?.report ?? null;
  const files = (report?.files ?? [])
    .map((f) => ({ ...f, tests: failedOnly ? f.tests.filter((t) => t.status === "failed") : f.tests }))
    .filter((f) => f.tests.length > 0);

  const toggle = (path: string) =>
    setCollapsed((c) => {
      const next = new Set(c);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center gap-2 border-b border-ink-800 px-4 py-2 text-xs">
        {targets && targets.length > 1 ? (
          <span className="flex shrink-0 gap-1" role="group" aria-label="Lanceur de tests">
            {targets.map((t) => (
              <button
                key={t.runner}
                type="button"
                aria-pressed={t.runner === selected}
                disabled={run?.running}
                onClick={() => setSelected(t.runner)}
                className={`rounded border px-1.5 py-0.5 font-mono text-[10px] ${
                  t.runner === selected ? "border-signal-400/60 text-signal-400" : "border-ink-700 text-ink-500 hover:text-ink-300"
                }`}
              >
                {t.label}
              </button>
            ))}
          </span>
        ) : (
          target && <Tag tone="info">{target.label}</Tag>
        )}
        <span className="min-w-0 truncate font-mono text-[11px] text-ink-300" title={run?.command ?? target?.command ?? ""}>
          {run?.command || target?.command || "—"}
        </span>
        {run?.running && <Tag tone="info">en cours…</Tag>}
        {run && !run.running && report && (
          <span className="flex shrink-0 items-center gap-1.5">
            <Tag tone={report.failed > 0 ? "err" : "ok"}>
              {report.failed > 0 ? `${report.failed} échec${report.failed > 1 ? "s" : ""}` : "tout passe"}
            </Tag>
            <span className="font-mono text-[11px] text-ink-500">
              {report.passed} ✓ · {report.failed} ✕ · {report.skipped} ○ · {formatDuration(run.durationMs)}
            </span>
          </span>
        )}
        {run && !run.running && !report && <Tag tone="warn">sans résultats</Tag>}
        <span className="ml-auto flex shrink-0 items-center gap-2">
          {report && report.failed > 0 && (
            <label className="flex items-center gap-1.5 text-ink-300">
              <input
                type="checkbox"
                checked={failedOnly}
                onChange={(e) => setFailedOnly(e.target.checked)}
                className="accent-signal-400"
              />
              échecs seulement
            </label>
          )}
          {run?.running ? (
            <Button onClick={stop}>Arrêter</Button>
          ) : (
            <Button variant="primary" onClick={() => void start()} disabled={blocked !== null} title={blocked ?? undefined}>
              {run ? "Relancer les tests" : "Lancer les tests"}
            </Button>
          )}
        </span>
      </div>

      <div className="min-h-0 flex-1 overflow-auto bg-ink-900/40">
        {!run ? (
          <p className="flex h-full items-center justify-center px-8 text-center text-sm text-ink-500">
            {blocked ?? "Lancez les tests pour afficher les résultats ici."}
          </p>
        ) : run.running && !report ? (
          <p className="flex h-full items-center justify-center text-sm text-ink-500">Exécution des tests…</p>
        ) : !report ? (
          <p className="flex h-full items-center justify-center px-8 text-center text-sm text-flare-400">
            {run.error ?? "Aucun résultat."}
          </p>
        ) : files.length === 0 ? (
          <p className="flex h-full items-center justify-center text-sm text-ink-500">Aucun test trouvé.</p>
        ) : (
          <ul className="py-1 text-xs">
            {files.map((f) => {
              const failed = f.tests.filter((t) => t.status === "failed").length;
              const closed = collapsed.has(f.path);
              return (
                <li key={f.path}>
                  <button
                    type="button"
                    onClick={() => toggle(f.path)}
                    className="flex w-full items-center gap-2 px-4 py-1 text-left hover:bg-ink-900"
                  >
                    <span className="w-3 text-ink-500">{closed ? "▸" : "▾"}</span>
                    <span className={failed > 0 ? "text-flare-400" : "text-signal-400"}>{failed > 0 ? "✕" : "✓"}</span>
                    <span className="truncate font-mono text-[11px] text-ink-100">{f.path}</span>
                    <span className="ml-auto shrink-0 text-[10px] text-ink-500">
                      {f.tests.length} test{f.tests.length > 1 ? "s" : ""}
                    </span>
                  </button>
                  {!closed && (
                    <ul>
                      {f.tests.map((t, i) => (
                        <TestRow key={`${t.name}-${i}`} test={t} onOpen={open} />
                      ))}
                    </ul>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <div className="shrink-0 border-t border-ink-800 bg-ink-950">
        <button
          type="button"
          onClick={() => setLogsOpen((o) => !o)}
          className="flex w-full items-center gap-2 px-4 py-1.5 text-left font-mono text-[10px] tracking-[0.2em] text-ink-500 hover:text-ink-300"
        >
          {logsOpen ? "▾" : "▸"} SORTIE
          <span className="tracking-normal">({logs.length} lignes)</span>
        </button>
        {logsOpen && (
          <div className="h-44 overflow-auto px-4 pb-2 font-mono text-[11px] leading-relaxed">
            {logs.map((l, i) => (
              <p
                key={i}
                className={`break-all whitespace-pre-wrap ${
                  l.stream === "stderr" ? "text-ink-500" : l.stream === "system" ? "text-signal-400" : "text-ink-300"
                }`}
              >
                {l.line}
              </p>
            ))}
            <div ref={logEnd} />
          </div>
        )}
      </div>
    </div>
  );
}

function TestRow({ test, onOpen }: { test: TestCase; onOpen: (loc: SourceLocation) => void }) {
  const s = STATUS_GLYPH[test.status];
  const loc = test.location;
  return (
    <li className="pl-9">
      <div className="flex items-center gap-2 py-0.5 pr-4">
        <span className={s.className} title={s.label}>
          {s.glyph}
        </span>
        {loc ? (
          <button
            type="button"
            onClick={() => onOpen(loc)}
            title={`Ouvrir ${loc.path}:${loc.line}`}
            className={`truncate text-left hover:underline ${test.status === "skipped" ? "text-ink-500" : "text-ink-100"}`}
          >
            {test.name}
          </button>
        ) : (
          <span className={`truncate ${test.status === "skipped" ? "text-ink-500" : "text-ink-100"}`}>{test.name}</span>
        )}
        <span className="ml-auto shrink-0 font-mono text-[10px] text-ink-500">{formatDuration(test.durationMs)}</span>
      </div>
      {test.status === "failed" && (test.message || loc) && (
        <div className="mr-4 mb-2 rounded border border-flare-400/30 bg-flare-400/5 px-3 py-2">
          {loc && (
            <button
              type="button"
              onClick={() => onOpen(loc)}
              className="mb-1 font-mono text-[11px] text-flare-400 hover:underline"
            >
              {loc.path}:{loc.line}
              {loc.column != null ? `:${loc.column}` : ""}
            </button>
          )}
          {test.message && (
            <pre className="max-h-48 overflow-auto font-mono text-[11px] leading-relaxed whitespace-pre-wrap text-ink-300">
              {test.message}
            </pre>
          )}
        </div>
      )}
    </li>
  );
}
