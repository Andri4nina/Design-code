import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import * as monaco from "monaco-editor";
import { CircleAlert, CircleX, Info, Play, Sparkles, Square, TriangleAlert } from "lucide-react";

import type { OpenOptions } from "../../editor/tabs";
import {
  errorMessage,
  ipc,
  type IssueSeverity,
  type PreviewLog,
  type QualityAnalyzer,
  type QualityEvent,
  type QualityIssue,
  type QualityReport,
  type QualityTarget,
  type SourceLocation,
} from "../../ipc";
import { Button, SectionLabel, Segmented, Tag } from "../../shell/ui";
import { agentBus } from "../ai/bus";

const MAX_LOGS = 2000;
/** Au-delà, la liste est coupée (le résumé garde les vrais totaux). */
const MAX_SHOWN = 1500;

type Run = {
  running: boolean;
  current: QualityAnalyzer | null;
  report: QualityReport | null;
  error: string | null;
  durationMs: number | null;
};

type Filter = "all" | "error" | "warning";

const SEVERITY: Record<IssueSeverity, { label: string; icon: typeof CircleX; className: string }> = {
  error: { label: "Erreur", icon: CircleX, className: "text-flare-400" },
  warning: { label: "Avertissement", icon: TriangleAlert, className: "text-amber-300" },
  info: { label: "Info", icon: Info, className: "text-ink-300" },
};

const ANALYZER_LABEL: Record<QualityAnalyzer, string> = {
  eslint: "ESLint",
  typescript: "TypeScript",
  clippy: "Clippy",
};

/** Fichier du problème, ou « Projet » pour une erreur sans emplacement. */
const PROJECT = "(projet)";
const fileOf = (i: QualityIssue) => i.location?.path ?? PROJECT;

function formatDuration(ms: number | null | undefined) {
  if (ms == null) return "";
  return ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(1)} s`;
}

/**
 * Qualité du code : lance les analyseurs déjà configurés dans le projet (ESLint, TypeScript,
 * cargo clippy), regroupe les problèmes par fichier et ouvre l'éditeur sur la ligne en cause.
 */
export function QualityPanel({
  root,
  trusted,
  visible,
  onOpen,
  onError,
}: {
  root: monaco.Uri;
  trusted: boolean;
  /** Les analyseurs sont redétectés à chaque affichage (configuration modifiée entre-temps). */
  visible: boolean;
  onOpen: (uri: monaco.Uri, options?: OpenOptions) => void;
  onError: (message: string) => void;
}) {
  const [targets, setTargets] = useState<QualityTarget[] | null>(null);
  const [run, setRun] = useState<Run | null>(null);
  const [logs, setLogs] = useState<PreviewLog[]>([]);
  const [logsOpen, setLogsOpen] = useState(false);
  const [filter, setFilter] = useState<Filter>("all");
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [focused, setFocused] = useState<QualityIssue | null>(null);
  const logEnd = useRef<HTMLDivElement>(null);

  const onEvent = useCallback((e: QualityEvent) => {
    if (e.type === "log") {
      setLogs((l) => [...l.slice(-(MAX_LOGS - 1)), { stream: e.stream, line: e.line }]);
    } else if (e.type === "step") {
      setRun((r) => r && { ...r, current: e.analyzer });
    } else {
      setRun({ running: false, current: null, report: e.report, error: e.error, durationMs: e.durationMs });
      setFocused(null);
      if (!e.report || e.report.failures.length > 0) setLogsOpen(true);
    }
  }, []);

  useEffect(() => {
    if (!visible) return;
    ipc.qualityDetect().then(setTargets, (e: unknown) => onError(errorMessage(e)));
  }, [visible, onError]);

  useEffect(() => {
    // Analyse lancée avant un rechargement de la fenêtre : on la reprend.
    ipc.qualityAttach(onEvent).then((s) => {
      if (!s) return;
      setRun({ running: s.running, current: s.current, report: s.report, error: s.error, durationMs: s.durationMs });
      setLogs(s.logs);
    }, (e: unknown) => onError(errorMessage(e)));
  }, [onEvent, onError]);

  useEffect(() => {
    if (logsOpen) logEnd.current?.scrollIntoView({ block: "end" });
  }, [logs, logsOpen]);

  const ready = targets?.filter((t) => !t.needsInstall) ?? [];
  const blocked = !targets
    ? "Détection des analyseurs…"
    : targets.length === 0
      ? "Aucun analyseur configuré à la racine du dossier : ESLint (avec son fichier de configuration), TypeScript (tsconfig.json) ou cargo clippy (Cargo.toml)."
      : !trusted
        ? "Dossier en mode restreint : les analyseurs exécutent la configuration du projet, faites d'abord confiance au dossier."
        : ready.length === 0
          ? `Dépendances absentes : lancez « ${targets[0].command.split(" ")[0]} install » dans le terminal.`
          : null;

  const start = async () => {
    setLogs([]);
    setFocused(null);
    setRun({ running: true, current: null, report: null, error: null, durationMs: null });
    try {
      await ipc.qualityRun(onEvent);
    } catch (e) {
      setRun(null);
      onError(errorMessage(e));
    }
  };
  const stop = () => void ipc.qualityStop().catch((e: unknown) => onError(errorMessage(e)));

  const open = (loc: SourceLocation) =>
    onOpen(monaco.Uri.joinPath(root, loc.path), {
      selection: { startLineNumber: loc.line, startColumn: loc.column ?? 1 },
    });

  const report = run?.report ?? null;
  const shown = (report?.issues ?? []).filter((i) => filter === "all" || i.severity === filter);
  const truncated = shown.length > MAX_SHOWN;
  const groups = new Map<string, QualityIssue[]>();
  for (const issue of shown.slice(0, MAX_SHOWN)) {
    const key = fileOf(issue);
    groups.set(key, [...(groups.get(key) ?? []), issue]);
  }
  const detail = focused ?? shown[0] ?? null;

  const toggle = (path: string) =>
    setCollapsed((c) => {
      const next = new Set(c);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });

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
                {stat("Erreurs", report.errors, report.errors > 0 ? "text-flare-400" : "text-signal-400")}
                {stat("Avertissements", report.warnings, report.warnings > 0 ? "text-amber-300" : "text-ink-100")}
                {report.infos > 0 && stat("Infos", report.infos, "text-ink-300")}
                {stat("Fichiers", report.files)}
                {stat("Durée", formatDuration(run?.durationMs) || "—")}
              </>
            ) : (
              <span className="flex flex-wrap gap-gutter-xs">
                {(targets ?? []).map((t) => (
                  <Tag key={t.analyzer} tone={t.needsInstall ? "warn" : "info"} title={t.command}>
                    {t.label}
                  </Tag>
                ))}
              </span>
            )}
            {run?.running && <Tag tone="info">{run.current ? `${ANALYZER_LABEL[run.current]}…` : "en cours…"}</Tag>}
          </div>
          <div className="flex shrink-0 items-center gap-gutter-xs">
            {report && report.issues.length > 0 && (
              <Segmented<Filter>
                label="Gravité"
                value={filter}
                onChange={setFilter}
                options={[
                  { value: "all", label: "Tout" },
                  { value: "error", label: "Erreurs" },
                  { value: "warning", label: "Avertissements" },
                ]}
              />
            )}
            {run?.running ? (
              <Button onClick={stop}>
                <Square className="size-3" aria-hidden />
                Arrêter
              </Button>
            ) : (
              <Button variant="primary" onClick={() => void start()} disabled={blocked !== null} title={blocked ?? undefined}>
                <Play className="size-3.5" aria-hidden />
                {run ? "Relancer l'analyse" : "Analyser le projet"}
              </Button>
            )}
          </div>
        </div>

        <main className="min-h-0 flex-1 space-y-gutter-md overflow-y-auto bg-ink-950 p-gutter-lg">
          {report && report.failures.length > 0 && (
            <div role="alert" className="space-y-gutter-xs rounded-md border border-flare-400/40 bg-flare-400/5 p-gutter-md">
              {report.failures.map((f) => (
                <p key={f} className="flex items-start gap-gutter-xs text-body-sm whitespace-pre-wrap text-flare-400">
                  <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
                  <span>{f}</span>
                </p>
              ))}
            </div>
          )}
          {!run ? (
            <div className="flex h-full flex-col items-center justify-center gap-gutter-sm px-8 text-center text-body-md text-ink-500">
              <p>{blocked ?? "Analysez le projet pour lister les problèmes signalés par ses outils."}</p>
              {!blocked && (
                <p className="font-mono text-code-sm text-ink-500">{ready.map((t) => t.command).join("  ·  ")}</p>
              )}
            </div>
          ) : run.running && !report ? (
            <p className="flex h-full items-center justify-center text-body-md text-ink-500">Analyse en cours…</p>
          ) : !report ? (
            <p className="flex h-full items-center justify-center px-8 text-center text-body-md text-flare-400">
              {run.error ?? "Aucun résultat."}
            </p>
          ) : report.issues.length === 0 && report.failures.length === 0 ? (
            <p className="flex h-full items-center justify-center text-body-md text-signal-400">
              Aucun problème signalé par {report.analyzers.map((a) => ANALYZER_LABEL[a]).join(", ")}.
            </p>
          ) : (
            <>
              {[...groups.entries()].map(([path, issues]) => {
                const errors = issues.filter((i) => i.severity === "error").length;
                const closed = collapsed.has(path);
                return (
                  <section key={path} className="overflow-hidden rounded-md border border-ink-800">
                    <button
                      type="button"
                      onClick={() => toggle(path)}
                      aria-expanded={!closed}
                      className="flex w-full items-center justify-between gap-gutter-md border-b border-ink-800 bg-ink-900 px-gutter-md py-gutter-xs text-left font-mono text-code-sm"
                    >
                      <span className="truncate text-ink-100">
                        <span className="mr-gutter-xs text-ink-500">{closed ? "▸" : "▾"}</span>
                        {path === PROJECT ? "Projet (sans fichier)" : path}
                      </span>
                      <span className={`shrink-0 tabular-nums ${errors > 0 ? "text-flare-400" : "text-amber-300"}`}>
                        {issues.length} problème{issues.length > 1 ? "s" : ""}
                      </span>
                    </button>
                    {!closed && (
                      <ul className="divide-y divide-ink-800 text-body-sm">
                        {issues.map((issue, i) => (
                          <IssueRow
                            key={`${issue.location?.line ?? 0}-${i}`}
                            issue={issue}
                            active={detail === issue}
                            onSelect={() => setFocused(issue)}
                            onOpen={() => issue.location && open(issue.location)}
                          />
                        ))}
                      </ul>
                    )}
                  </section>
                );
              })}
              {truncated && (
                <p className="text-center text-body-sm text-ink-500">
                  {shown.length - MAX_SHOWN} autres problèmes non affichés : corrigez les premiers ou filtrez par gravité.
                </p>
              )}
            </>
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
        <aside aria-label="Détail du problème" className="flex w-80 shrink-0 flex-col justify-between border-l border-ink-800 bg-ink-900">
          <div className="space-y-gutter-md overflow-y-auto p-gutter-md">
            <div className="space-y-gutter-xs">
              <span className="flex flex-wrap gap-gutter-xs">
                <Tag tone={detail.severity === "error" ? "err" : detail.severity === "warning" ? "warn" : "info"}>
                  {SEVERITY[detail.severity].label}
                </Tag>
                <Tag tone="info">{ANALYZER_LABEL[detail.analyzer]}</Tag>
              </span>
              {detail.rule && <p className="font-mono text-code-sm text-ink-300">{detail.rule}</p>}
              <span className="block font-mono text-code-sm text-signal-400">
                {detail.location
                  ? `${detail.location.path}:${detail.location.line}${detail.location.column ? `:${detail.location.column}` : ""}`
                  : "Projet (sans fichier)"}
              </span>
            </div>
            <div className="space-y-gutter-xs">
              <SectionLabel>Message</SectionLabel>
              <pre className="max-h-96 overflow-auto rounded border border-ink-800 bg-ink-950 p-gutter-sm font-mono text-code-sm whitespace-pre-wrap text-ink-300">
                {detail.message}
              </pre>
            </div>
            <Button
              wide
              onClick={() =>
                agentBus.ask({
                  task: "agent",
                  prompt: [
                    `${ANALYZER_LABEL[detail.analyzer]} signale ${detail.severity === "error" ? "une erreur" : "un problème"}${
                      detail.location ? ` dans ${detail.location.path} à la ligne ${detail.location.line}` : ""
                    }${detail.rule ? ` (règle ${detail.rule})` : ""} :`,
                    `\`\`\`\n${detail.message.slice(0, 4000)}\n\`\`\``,
                    "Lis le code concerné, explique la cause en une ou deux phrases et propose la correction (modification soumise à mon accord).",
                  ].join("\n\n"),
                })
              }
            >
              <Sparkles className="size-3.5 text-signal-400" aria-hidden />
              Corriger avec l&apos;IA
            </Button>
          </div>
          <div className="flex items-center gap-gutter-sm border-t border-ink-800 bg-ink-850 p-gutter-md">
            <Button wide disabled={!detail.location} onClick={() => detail.location && open(detail.location)}>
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

function IssueRow({
  issue,
  active,
  onSelect,
  onOpen,
}: {
  issue: QualityIssue;
  active: boolean;
  onSelect: () => void;
  onOpen: () => void;
}) {
  const { icon: Icon, className, label } = SEVERITY[issue.severity];
  return (
    <li>
      <button
        type="button"
        onClick={onSelect}
        onDoubleClick={onOpen}
        title="Double-clic : aller à la source"
        className={`flex w-full items-center justify-between gap-gutter-md border-l-2 px-gutter-md py-gutter-xs text-left ${
          issue.severity === "error" ? "border-flare-400" : "border-transparent"
        } ${active ? "bg-ink-800" : "hover:bg-ink-900"}`}
      >
        <span className="flex min-w-0 items-center gap-gutter-xs">
          <Icon className={`size-[15px] shrink-0 ${className}`} aria-label={label} />
          <span className="truncate text-ink-100">{issue.message.split("\n")[0]}</span>
        </span>
        <span className="flex shrink-0 items-center gap-gutter-sm font-mono text-code-sm text-ink-500">
          {issue.rule && <span className="max-w-40 truncate">{issue.rule}</span>}
          {issue.location && <span className="tabular-nums">{issue.location.line}</span>}
        </span>
      </button>
    </li>
  );
}
