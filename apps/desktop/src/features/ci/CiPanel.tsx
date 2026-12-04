import { useCallback, useEffect, useState } from "react";
import * as monaco from "monaco-editor";
import {
  CircleCheck,
  CircleDashed,
  CircleSlash,
  CircleX,
  ExternalLink,
  FilePlus2,
  KeyRound,
  LoaderCircle,
  RefreshCw,
  RotateCcw,
  Sparkles,
} from "lucide-react";

import { openExternal } from "../../app/actions";
import type { OpenOptions } from "../../editor/tabs";
import { errorMessage, ipc, type CiInfo, type CiJob, type CiRun, type GeneratedWorkflow } from "../../ipc";
import { Button, SectionLabel, Tag } from "../../shell/ui";
import { agentBus } from "../ai/bus";
import { DiffPreview } from "../ai/DiffPreview";
import { resolvePath, writeText } from "../ai/tools";

const TOKEN_HELP = "https://github.com/settings/personal-access-tokens/new";

/** Icône et couleur d'une exécution, d'un job ou d'une étape. */
function outcome(status: string, conclusion: string | null) {
  if (status !== "completed") {
    return status === "in_progress"
      ? { icon: LoaderCircle, className: "animate-spin text-signal-400", label: "en cours" }
      : { icon: CircleDashed, className: "text-ink-300", label: "en attente" };
  }
  switch (conclusion) {
    case "success":
      return { icon: CircleCheck, className: "text-signal-400", label: "réussi" };
    case "failure":
    case "timed_out":
    case "startup_failure":
      return { icon: CircleX, className: "text-flare-400", label: conclusion === "timed_out" ? "délai dépassé" : "échoué" };
    case "skipped":
      return { icon: CircleSlash, className: "text-ink-500", label: "ignoré" };
    case "cancelled":
      return { icon: CircleSlash, className: "text-ink-500", label: "annulé" };
    default:
      return { icon: CircleDashed, className: "text-ink-300", label: conclusion ?? "terminé" };
  }
}

const failed = (conclusion: string | null) =>
  conclusion === "failure" || conclusion === "timed_out" || conclusion === "startup_failure";

function ago(iso: string) {
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return "à l'instant";
  if (s < 3600) return `il y a ${Math.floor(s / 60)} min`;
  if (s < 86400) return `il y a ${Math.floor(s / 3600)} h`;
  return `il y a ${Math.floor(s / 86400)} j`;
}

/**
 * CI/CD : exécutions GitHub Actions du dépôt (remote `origin`), détail des jobs, relance et
 * journal des échecs, et création d'un workflow adapté au projet (diff validé avant écriture).
 */
export function CiPanel({
  root,
  trusted,
  visible,
  onOpen,
  onError,
}: {
  root: monaco.Uri;
  trusted: boolean;
  visible: boolean;
  onOpen: (uri: monaco.Uri, options?: OpenOptions) => void;
  onError: (message: string) => void;
}) {
  const [info, setInfo] = useState<CiInfo | null>(null);
  const [runs, setRuns] = useState<CiRun[] | null>(null);
  const [rate, setRate] = useState<number | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [selected, setSelected] = useState<number | null>(null);
  const [tokenOpen, setTokenOpen] = useState(false);
  const [workflow, setWorkflow] = useState<GeneratedWorkflow | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const i = await ipc.ciInfo();
      setInfo(i);
      if (!i.repo) {
        setRuns(null);
        return;
      }
      const r = await ipc.ciRuns();
      setRuns(r.runs);
      setRate(r.rateRemaining);
      setProblem(null);
      setSelected((s) => (s !== null && r.runs.some((x) => x.id === s) ? s : (r.runs[0]?.id ?? null)));
    } catch (e) {
      setProblem(errorMessage(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (visible && trusted) void refresh();
  }, [visible, trusted, refresh]);

  // Exécution en cours : rafraîchie toutes les 30 s (60 s sans jeton, l'API est limitée).
  const active = runs?.some((r) => r.status !== "completed") ?? false;
  useEffect(() => {
    if (!visible || !active) return;
    const t = window.setInterval(() => void refresh(), info?.hasToken ? 30_000 : 60_000);
    return () => window.clearInterval(t);
  }, [visible, active, info?.hasToken, refresh]);

  const proposeWorkflow = async () => {
    try {
      setWorkflow(await ipc.ciWorkflow());
    } catch (e) {
      onError(errorMessage(e));
    }
  };

  const writeWorkflow = async (wf: GeneratedWorkflow) => {
    try {
      const uri = resolvePath(root, wf.path);
      await writeText(uri, wf.content, wf.existing !== null);
      setWorkflow(null);
      onOpen(uri);
    } catch (e) {
      onError(errorMessage(e));
    }
  };

  if (!trusted) {
    return (
      <p className="flex flex-1 items-center justify-center px-8 text-center text-body-md text-ink-500">
        Dossier en mode restreint : la CI lit le dépôt Git du dossier, faites d&apos;abord confiance au dossier.
      </p>
    );
  }

  const run = runs?.find((r) => r.id === selected) ?? null;

  return (
    <div className="flex min-h-0 flex-1">
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex shrink-0 items-center justify-between gap-gutter-md border-b border-ink-800 bg-ink-900 px-gutter-lg py-gutter-sm">
          <div className="flex min-w-0 items-center gap-gutter-sm font-mono text-code-sm">
            {info?.repo ? (
              <button
                type="button"
                onClick={() => void openExternal(`${info.repo!.url}/actions`)}
                className="flex items-center gap-gutter-xs truncate text-ink-100 hover:text-signal-400"
                title="Ouvrir GitHub Actions dans le navigateur"
              >
                {info.repo.owner}/{info.repo.name}
                <ExternalLink className="size-3.5 shrink-0" aria-hidden />
              </button>
            ) : (
              <span className="text-ink-500">{info ? "Pas de dépôt GitHub" : "Lecture du dépôt…"}</span>
            )}
            {info?.repo && <Tag tone={info.hasToken ? "ok" : "info"}>{info.hasToken ? "jeton" : "sans jeton"}</Tag>}
            {rate !== null && rate < 15 && <Tag tone="warn">{rate} requêtes restantes</Tag>}
          </div>
          <div className="flex shrink-0 items-center gap-gutter-xs">
            <Button variant="ghost" onClick={() => setTokenOpen((o) => !o)}>
              <KeyRound className="size-3.5" aria-hidden />
              Jeton GitHub
            </Button>
            <Button onClick={() => void proposeWorkflow()}>
              <FilePlus2 className="size-3.5" aria-hidden />
              Créer un workflow
            </Button>
            <Button variant="primary" onClick={() => void refresh()} disabled={loading || !info?.repo}>
              <RefreshCw className={`size-3.5 ${loading ? "animate-spin" : ""}`} aria-hidden />
              Actualiser
            </Button>
          </div>
        </div>

        {tokenOpen && info && (
          <TokenForm
            hasToken={info.hasToken}
            onDone={() => {
              setTokenOpen(false);
              void refresh();
            }}
            onError={onError}
          />
        )}

        <main className="min-h-0 flex-1 overflow-y-auto bg-ink-950 p-gutter-lg">
          {workflow ? (
            <WorkflowProposal workflow={workflow} onCancel={() => setWorkflow(null)} onWrite={() => void writeWorkflow(workflow)} />
          ) : problem ? (
            <p role="alert" className="flex h-full items-center justify-center px-8 text-center text-body-md text-flare-400">
              {problem}
            </p>
          ) : info && !info.repo ? (
            <div className="flex h-full flex-col items-center justify-center gap-gutter-sm px-8 text-center text-body-md text-ink-500">
              <p>
                {info.otherRemote
                  ? `Le remote « origin » (${info.otherRemote}) n'est pas sur github.com : seul GitHub Actions est pris en charge.`
                  : "Ce dossier n'a pas de remote « origin » sur github.com : publiez-le sur GitHub pour suivre ses exécutions ici."}
              </p>
              <p>Vous pouvez déjà préparer le workflow avec « Créer un workflow ».</p>
            </div>
          ) : !runs ? (
            <p className="flex h-full items-center justify-center text-body-md text-ink-500">Chargement des exécutions…</p>
          ) : runs.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center gap-gutter-sm px-8 text-center text-body-md text-ink-500">
              <p>Aucune exécution GitHub Actions pour ce dépôt.</p>
              <p>« Créer un workflow » propose un fichier adapté au projet ; commitez-le et poussez-le pour lancer la CI.</p>
            </div>
          ) : (
            <ul className="overflow-hidden rounded-md border border-ink-800 divide-y divide-ink-800">
              {runs.map((r) => {
                const o = outcome(r.status, r.conclusion);
                return (
                  <li key={r.id}>
                    <button
                      type="button"
                      onClick={() => setSelected(r.id)}
                      className={`flex w-full items-center gap-gutter-sm border-l-2 px-gutter-md py-gutter-sm text-left ${
                        failed(r.conclusion) ? "border-flare-400" : "border-transparent"
                      } ${selected === r.id ? "bg-ink-800" : "hover:bg-ink-900"}`}
                    >
                      <o.icon className={`size-4 shrink-0 ${o.className}`} aria-label={o.label} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-body-sm text-ink-100">{r.title || r.workflow}</span>
                        <span className="block truncate font-mono text-code-sm text-ink-500">
                          {r.workflow} #{r.number} · {r.branch ?? "—"} · {r.commit} · {r.event}
                        </span>
                      </span>
                      <span className="shrink-0 font-mono text-code-sm text-ink-500">{ago(r.createdAt)}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </main>
      </div>

      {run && !workflow && (
        <RunDetail key={run.id} run={run} hasToken={info?.hasToken ?? false} onChanged={() => void refresh()} onError={onError} />
      )}
    </div>
  );
}

function TokenForm({ hasToken, onDone, onError }: { hasToken: boolean; onDone: () => void; onError: (m: string) => void }) {
  const [value, setValue] = useState("");
  const save = async (token: string) => {
    try {
      await ipc.ciSetToken(token);
      setValue("");
      onDone();
    } catch (e) {
      onError(errorMessage(e));
    }
  };
  return (
    <div className="flex shrink-0 flex-col gap-gutter-sm border-b border-ink-800 bg-ink-900 px-gutter-lg py-gutter-md text-body-sm">
      <p className="text-ink-300">
        Facultatif pour un dépôt public. Nécessaire pour un dépôt privé, pour lire les journaux et relancer des jobs.
        Créez un jeton « fine-grained » limité à ce dépôt avec l&apos;accès <span className="text-ink-100">Actions : lecture et écriture</span>{" "}
        (et <span className="text-ink-100">Contenu : lecture</span> pour un dépôt privé). Il est rangé dans le trousseau du système.
      </p>
      <div className="flex items-center gap-gutter-xs">
        <input
          type="password"
          aria-label="Jeton GitHub"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder={hasToken ? "Jeton enregistré (saisir pour le remplacer)" : "github_pat_…"}
          className="min-w-0 flex-1 rounded-sm border border-ink-700 bg-ink-950 px-gutter-sm py-1 font-mono text-code-sm text-ink-100"
        />
        <Button variant="primary" disabled={!value.trim()} onClick={() => void save(value)}>
          Enregistrer
        </Button>
        {hasToken && (
          <Button variant="ghost" onClick={() => void save("")}>
            Effacer
          </Button>
        )}
        <Button variant="ghost" onClick={() => void openExternal(TOKEN_HELP)}>
          Créer un jeton
          <ExternalLink className="size-3.5" aria-hidden />
        </Button>
      </div>
    </div>
  );
}

function WorkflowProposal({
  workflow,
  onCancel,
  onWrite,
}: {
  workflow: GeneratedWorkflow;
  onCancel: () => void;
  onWrite: () => void;
}) {
  return (
    <section aria-label="Workflow proposé" className="space-y-gutter-md">
      <div className="space-y-gutter-xs">
        <h2 className="text-title-sm text-ink-100">Workflow proposé : {workflow.path}</h2>
        <p className="text-body-sm text-ink-300">
          À chaque push sur la branche principale et sur chaque pull request, GitHub Actions lancera :
        </p>
        <ul className="list-disc pl-gutter-lg text-body-sm text-ink-300">
          {workflow.summary.map((s) => (
            <li key={s}>{s}</li>
          ))}
        </ul>
        {workflow.existing !== null && (
          <p className="text-body-sm text-amber-300">Ce fichier existe déjà : il sera remplacé (différences ci-dessous).</p>
        )}
      </div>
      <div className="overflow-hidden rounded-md border border-ink-800">
        <DiffPreview path={workflow.path} before={workflow.existing} after={workflow.content} />
      </div>
      <div className="flex items-center justify-between gap-gutter-md">
        <p className="text-body-sm text-ink-500">Rien n&apos;est envoyé : commitez puis poussez le fichier (vue Git) pour lancer la CI.</p>
        <span className="flex shrink-0 gap-gutter-xs">
          <Button variant="ghost" onClick={onCancel}>
            Annuler
          </Button>
          <Button variant="primary" onClick={onWrite}>
            {workflow.existing !== null ? "Remplacer le fichier" : "Créer le fichier"}
          </Button>
        </span>
      </div>
    </section>
  );
}

function RunDetail({
  run,
  hasToken,
  onChanged,
  onError,
}: {
  run: CiRun;
  hasToken: boolean;
  onChanged: () => void;
  onError: (m: string) => void;
}) {
  const [jobs, setJobs] = useState<CiJob[] | null>(null);
  const [log, setLog] = useState<{ job: CiJob; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    ipc.ciJobs(run.id).then(
      (j) => alive && setJobs(j),
      (e: unknown) => alive && onError(errorMessage(e)),
    );
    return () => {
      alive = false;
    };
  }, [run.id, run.status, run.updatedAt, onError]);

  const showLog = async (job: CiJob) => {
    setBusy(true);
    try {
      setLog({ job, text: await ipc.ciJobLog(job.id) });
    } catch (e) {
      onError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const rerun = async () => {
    setBusy(true);
    try {
      await ipc.ciRerunFailed(run.id);
      onChanged();
    } catch (e) {
      onError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const o = outcome(run.status, run.conclusion);
  const failedJobs = jobs?.filter((j) => failed(j.conclusion)) ?? [];

  return (
    <aside aria-label="Détail de l'exécution" className="flex w-96 shrink-0 flex-col justify-between border-l border-ink-800 bg-ink-900">
      <div className="min-h-0 space-y-gutter-md overflow-y-auto p-gutter-md">
        <div className="space-y-gutter-xs">
          <Tag tone={failed(run.conclusion) ? "err" : run.conclusion === "success" ? "ok" : "info"}>{o.label}</Tag>
          <h2 className="text-title-sm text-ink-100">{run.title || run.workflow}</h2>
          <p className="font-mono text-code-sm text-ink-500">
            {run.workflow} #{run.number} · {run.branch ?? "—"} · {run.commit}
            {run.actor ? ` · ${run.actor}` : ""}
          </p>
        </div>

        <div className="space-y-gutter-xs">
          <SectionLabel>Jobs</SectionLabel>
          {!jobs ? (
            <p className="text-body-sm text-ink-500">Chargement…</p>
          ) : (
            jobs.map((j) => {
              const jo = outcome(j.status, j.conclusion);
              return (
                <div key={j.id} className="overflow-hidden rounded border border-ink-800">
                  <div className="flex items-center justify-between gap-gutter-xs bg-ink-850 px-gutter-sm py-gutter-xs">
                    <span className="flex min-w-0 items-center gap-gutter-xs text-body-sm text-ink-100">
                      <jo.icon className={`size-4 shrink-0 ${jo.className}`} aria-label={jo.label} />
                      <span className="truncate">{j.name}</span>
                    </span>
                    {failed(j.conclusion) && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void showLog(j)}
                        className="shrink-0 text-label-sm text-signal-400 hover:text-signal-300 disabled:text-ink-500"
                        title={hasToken ? undefined : "GitHub ne donne les journaux qu'avec un jeton"}
                      >
                        Journal
                      </button>
                    )}
                  </div>
                  <ul className="divide-y divide-ink-800">
                    {j.steps
                      .filter((s) => s.conclusion !== "skipped")
                      .map((s) => {
                        const so = outcome(s.status, s.conclusion);
                        return (
                          <li
                            key={s.number}
                            className={`flex items-center gap-gutter-xs px-gutter-sm py-0.5 text-body-sm ${
                              failed(s.conclusion) ? "bg-flare-400/10 text-flare-400" : "text-ink-300"
                            }`}
                          >
                            <so.icon className={`size-3.5 shrink-0 ${so.className}`} aria-label={so.label} />
                            <span className="truncate">{s.name}</span>
                          </li>
                        );
                      })}
                  </ul>
                </div>
              );
            })
          )}
        </div>

        {log && (
          <div className="space-y-gutter-xs">
            <SectionLabel>Journal : {log.job.name}</SectionLabel>
            <pre className="max-h-80 overflow-auto rounded border border-ink-800 bg-ink-950 p-gutter-sm font-mono text-code-sm whitespace-pre-wrap text-ink-300">
              {log.text.split("\n").slice(-200).join("\n")}
            </pre>
            <Button
              wide
              onClick={() =>
                agentBus.ask({
                  task: "explain",
                  prompt: [
                    `Le job « ${log.job.name} » du workflow « ${run.workflow} » (GitHub Actions) échoue sur la branche ${run.branch ?? "?"}.`,
                    `Étapes en échec : ${log.job.steps.filter((s) => failed(s.conclusion)).map((s) => s.name).join(", ") || "inconnues"}.`,
                    `Fin du journal :\n\`\`\`\n${log.text.slice(-6000)}\n\`\`\``,
                    "Explique la cause probable de l'échec et propose une correction (dans le code ou dans le workflow).",
                  ].join("\n\n"),
                })
              }
            >
              <Sparkles className="size-3.5 text-signal-400" aria-hidden />
              Expliquer avec l&apos;IA
            </Button>
          </div>
        )}
      </div>
      <div className="flex items-center gap-gutter-sm border-t border-ink-800 bg-ink-850 p-gutter-md">
        <Button wide onClick={() => void openExternal(run.url)}>
          <ExternalLink className="size-3.5" aria-hidden />
          Ouvrir sur GitHub
        </Button>
        {run.status === "completed" && failedJobs.length > 0 && (
          <Button
            wide
            variant="primary"
            disabled={busy || !hasToken}
            title={hasToken ? undefined : "Relancer des jobs demande un jeton GitHub"}
            onClick={() => void rerun()}
          >
            <RotateCcw className="size-3.5" aria-hidden />
            Relancer les échecs
          </Button>
        )}
      </div>
    </aside>
  );
}
