import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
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
import { CircleCheck, CircleX, Circle, Play, Sparkles, Square } from "lucide-react";

import { agentBus } from "../ai/bus";

import { Button, SectionLabel, Tag } from "../../shell/ui";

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
  const [focused, setFocused] = useState<{ file: string; name: string } | null>(null);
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

  const allTests = (report?.files ?? []).flatMap((f) => f.tests.map((t) => ({ file: f.path, test: t })));
  const firstFailed = allTests.find((x) => x.test.status === "failed") ?? null;
  const detail =
    (focused && allTests.find((x) => x.file === focused.file && x.test.name === focused.name)) || firstFailed;
  const stat = (label: string, value: ReactNode, tone = "text-ink-100") => (
    <span>
      <span className="text-ink-500">{label} </span>
      <span className={`tabular-nums ${tone}`}>{value}</span>
    </span>
  );

  return (
    <div className="flex min-h-0 flex-1">
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex shrink-0 items-center justify-between gap-gutter-md border-b border-ink-800 bg-ink-900 px-gutter-lg py-gutter-sm">
          <div className="flex min-w-0 flex-wrap items-center gap-x-gutter-md gap-y-1 font-mono text-code-sm">
            {report ? (
              <>
                {stat("Total", report.passed + report.failed + report.skipped)}
                {stat("Réussis", report.passed, "text-signal-400")}
                {stat("Échoués", report.failed, report.failed > 0 ? "text-flare-400" : "text-ink-100")}
                {stat("Ignorés", report.skipped, "text-ink-300")}
                {stat("Durée", formatDuration(run?.durationMs) || "—")}
              </>
            ) : (
              <span className="truncate text-ink-500" title={run?.command ?? target?.command ?? ""}>
                {run?.command || target?.command || "Aucun lanceur détecté"}
              </span>
            )}
            {run?.running && <Tag tone="info">en cours…</Tag>}
            {run && !run.running && !report && <Tag tone="warn">sans résultats</Tag>}
          </div>
          <div className="flex shrink-0 items-center gap-gutter-xs">
            {targets && targets.length > 1 && (
              <select
                aria-label="Lanceur de tests"
                value={selected ?? ""}
                disabled={run?.running}
                onChange={(e) => setSelected(e.target.value as TestRunner)}
                className="rounded-sm border border-ink-800 bg-ink-950 px-gutter-xs py-0.5 font-mono text-code-sm text-ink-100"
              >
                {targets.map((t) => (
                  <option key={t.runner} value={t.runner}>
                    {t.label}
                  </option>
                ))}
              </select>
            )}
            {targets && targets.length === 1 && target && <Tag tone="info">{target.label}</Tag>}
            {report && report.failed > 0 && (
              <Button variant={failedOnly ? "primary" : "secondary"} onClick={() => setFailedOnly((f) => !f)}>
                Échecs seulement
              </Button>
            )}
            {run?.running ? (
              <Button onClick={stop}>
                <Square className="size-3" aria-hidden />
                Arrêter
              </Button>
            ) : (
              <Button variant="primary" onClick={() => void start()} disabled={blocked !== null} title={blocked ?? undefined}>
                <Play className="size-3.5" aria-hidden />
                {run ? "Relancer les tests" : "Lancer les tests"}
              </Button>
            )}
          </div>
        </div>

        <main className="min-h-0 flex-1 space-y-gutter-md overflow-y-auto bg-ink-950 p-gutter-lg">
          {!run ? (
            <p className="flex h-full items-center justify-center px-8 text-center text-body-md text-ink-500">
              {blocked ?? "Lancez les tests pour afficher les résultats ici."}
            </p>
          ) : run.running && !report ? (
            <p className="flex h-full items-center justify-center text-body-md text-ink-500">Exécution des tests…</p>
          ) : !report ? (
            <p className="flex h-full items-center justify-center px-8 text-center text-body-md text-flare-400">
              {run.error ?? "Aucun résultat."}
            </p>
          ) : files.length === 0 ? (
            <p className="flex h-full items-center justify-center text-body-md text-ink-500">Aucun test trouvé.</p>
          ) : (
            files.map((f) => {
              const failed = f.tests.filter((t) => t.status === "failed").length;
              const passed = f.tests.filter((t) => t.status === "passed").length;
              const closed = collapsed.has(f.path);
              return (
                <section key={f.path} className="overflow-hidden rounded-md border border-ink-800">
                  <button
                    type="button"
                    onClick={() => toggle(f.path)}
                    aria-expanded={!closed}
                    className="flex w-full items-center justify-between gap-gutter-md border-b border-ink-800 bg-ink-900 px-gutter-md py-gutter-xs text-left font-mono text-code-sm"
                  >
                    <span className="truncate text-ink-100">
                      <span className="mr-gutter-xs text-ink-500">{closed ? "▸" : "▾"}</span>
                      {f.path}
                    </span>
                    <span className={`shrink-0 tabular-nums ${failed > 0 ? "text-flare-400" : "text-signal-400"}`}>
                      {failed > 0 && `${failed} échoué${failed > 1 ? "s" : ""} · `}
                      {passed} réussi{passed > 1 ? "s" : ""}
                    </span>
                  </button>
                  {!closed && (
                    <ul className="divide-y divide-ink-800 text-body-sm">
                      {f.tests.map((t, i) => (
                        <TestRow
                          key={`${t.name}-${i}`}
                          test={t}
                          active={detail?.file === f.path && detail.test.name === t.name}
                          onSelect={() => setFocused({ file: f.path, name: t.name })}
                        />
                      ))}
                    </ul>
                  )}
                </section>
              );
            })
          )}
        </main>

        <div className="shrink-0 border-t border-ink-800 bg-ink-900">
          <button
            type="button"
            onClick={() => setLogsOpen((o) => !o)}
            className="flex h-8 w-full items-center gap-gutter-sm px-gutter-md text-left text-label-sm tracking-wider text-ink-300 uppercase hover:text-ink-100"
          >
            {logsOpen ? "▾" : "▸"} Sortie
            <span className="font-mono text-code-sm tracking-normal text-ink-500 normal-case">{logs.length} lignes</span>
          </button>
          {logsOpen && (
            <div className="h-44 overflow-auto bg-ink-950 px-gutter-md py-gutter-xs font-mono text-code-sm">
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

      {detail && (
        <aside aria-label="Détail du test" className="flex w-80 shrink-0 flex-col justify-between border-l border-ink-800 bg-ink-900">
          <div className="space-y-gutter-md overflow-y-auto p-gutter-md">
            <div className="space-y-gutter-xs">
              <Tag tone={detail.test.status === "failed" ? "err" : detail.test.status === "passed" ? "ok" : "info"}>
                {STATUS_GLYPH[detail.test.status].label}
              </Tag>
              <h2 className="text-title-sm text-ink-100">{detail.test.name}</h2>
              <span className="block font-mono text-code-sm text-signal-400">
                {detail.test.location ? `${detail.test.location.path}:${detail.test.location.line}` : detail.file}
              </span>
              {detail.test.durationMs != null && (
                <span className="block font-mono text-code-sm text-ink-500">{formatDuration(detail.test.durationMs)}</span>
              )}
            </div>
            {detail.test.status === "failed" && (
              <Button
                wide
                onClick={() =>
                  agentBus.ask({
                    task: "explain",
                    prompt: [
                      `Le test « ${detail.test.name} » échoue${detail.test.location ? ` (${detail.test.location.path}:${detail.test.location.line})` : ` (${detail.file})`}.`,
                      detail.test.message ? `Message d'erreur :\n\`\`\`\n${detail.test.message.slice(0, 4000)}\n\`\`\`` : "",
                      "Lis le test et le code testé, explique la cause probable de l'échec et propose une correction.",
                    ]
                      .filter(Boolean)
                      .join("\n\n"),
                  })
                }
              >
                <Sparkles className="size-3.5 text-signal-400" aria-hidden />
                Expliquer avec l&apos;IA
              </Button>
            )}
            {detail.test.message && (
              <div className="space-y-gutter-xs">
                <SectionLabel>Message</SectionLabel>
                <pre className="max-h-96 overflow-auto rounded border border-ink-800 bg-ink-950 p-gutter-sm font-mono text-code-sm whitespace-pre-wrap text-ink-300">
                  {detail.test.message}
                </pre>
              </div>
            )}
          </div>
          <div className="flex items-center gap-gutter-sm border-t border-ink-800 bg-ink-850 p-gutter-md">
            <Button
              wide
              disabled={!detail.test.location}
              onClick={() => detail.test.location && open(detail.test.location)}
            >
              Aller à la source
            </Button>
            <Button wide variant="primary" disabled={blocked !== null || run?.running} onClick={() => void start()}>
              Relancer
            </Button>
          </div>
        </aside>
      )}
    </div>
  );
}

function TestRow({ test, active, onSelect }: { test: TestCase; active: boolean; onSelect: () => void }) {
  const Icon = test.status === "passed" ? CircleCheck : test.status === "failed" ? CircleX : Circle;
  return (
    <li>
      <button
        type="button"
        onClick={onSelect}
        className={`flex w-full items-center justify-between gap-gutter-md px-gutter-md py-gutter-xs text-left ${
          test.status === "failed" ? "border-l-2 border-flare-400 bg-flare-400/10" : "border-l-2 border-transparent"
        } ${active ? "bg-ink-800" : "hover:bg-ink-900"}`}
      >
        <span className="flex min-w-0 items-center gap-gutter-xs">
          <Icon className={`size-[15px] shrink-0 ${STATUS_GLYPH[test.status].className}`} aria-label={STATUS_GLYPH[test.status].label} />
          <span className={`truncate ${test.status === "skipped" ? "text-ink-500" : "text-ink-100"}`}>{test.name}</span>
        </span>
        <span className="shrink-0 font-mono text-code-sm text-ink-500 tabular-nums">{formatDuration(test.durationMs)}</span>
      </button>
    </li>
  );
}
