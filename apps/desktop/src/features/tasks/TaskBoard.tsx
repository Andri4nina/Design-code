import { useCallback, useEffect, useMemo, useState, type DragEvent } from "react";
import { ask } from "@tauri-apps/plugin-dialog";
import { getService, IFileService } from "@codingame/monaco-vscode-api/services";
import * as monaco from "monaco-editor";

import { errorMessage, ipc, isIpcError, type Task, type TaskEvent, type TaskLink, type TaskStatus } from "../../ipc";
import { Columns2, FileCode2, GitBranch, List, Play, Plus } from "lucide-react";

import { Button, SectionLabel, Segmented, Tag } from "../../shell/ui";

const COLUMNS: { status: TaskStatus; label: string }[] = [
  { status: "todo", label: "À faire" },
  { status: "doing", label: "En cours" },
  { status: "review", label: "En revue" },
  { status: "done", label: "Terminé" },
];
const STATUS_LABEL = Object.fromEntries(COLUMNS.map((c) => [c.status, c.label])) as Record<TaskStatus, string>;
const PRIORITY_TAG: Record<number, { label: string; className: string }> = {
  0: { label: "Normale", className: "text-ink-500" },
  1: { label: "Haute", className: "text-flare-400" },
  2: { label: "Urgente", className: "font-semibold text-flare-400" },
};
/** Référence courte et stable d'une tâche (fin de son identifiant). */
const shortId = (id: string) => `DC-${id.replace(/-/g, "").slice(-4).toUpperCase()}`;

const PRIORITIES = [
  { value: 0, label: "Normale" },
  { value: 1, label: "Haute" },
  { value: 2, label: "Urgente" },
];

/** Chemin relatif (séparateur `/`) d'une ressource du dossier, ou `null` si elle est en dehors. */
function relativeTo(root: monaco.Uri, uri: monaco.Uri): string | null {
  const base = root.path.endsWith("/") ? root.path : `${root.path}/`;
  return uri.authority === root.authority && uri.path.startsWith(base) ? uri.path.slice(base.length) : null;
}

function describe(e: TaskEvent): string {
  const p = (e.payload ?? {}) as Record<string, unknown>;
  switch (e.type) {
    case "created":
      return "Créée";
    case "updated": {
      const what = [p.title !== undefined && "titre", p.body !== undefined && "description", p.priority !== undefined && "priorité"]
        .filter(Boolean)
        .join(", ");
      return `Modifiée (${what})`;
    }
    case "status_changed":
      return `${STATUS_LABEL[p.from as TaskStatus] ?? p.from} → ${STATUS_LABEL[p.to as TaskStatus] ?? p.to}`;
    case "linked":
      return `Lien ajouté : ${String(p.target)}`;
    case "unlinked":
      return `Lien retiré : ${String(p.target)}`;
    case "started":
      return `Démarrée sur ${String(p.branch)}${p.created ? " (branche créée)" : ""}`;
    case "deleted":
      return "Supprimée";
    default:
      return e.type;
  }
}

const formatDate = (iso: string) =>
  new Date(iso).toLocaleString("fr-FR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

/**
 * Tableau Kanban des tâches du dossier, enregistrées dans sa base `workspace.db`
 * (rien n'est écrit dans le dossier de l'utilisateur).
 */
export function TaskBoard({
  root,
  trusted,
  activeKey,
  onOpen,
  onError,
}: {
  root: monaco.Uri;
  trusted: boolean;
  /** URI de l'onglet actif (pour « Lier le fichier ouvert »). */
  activeKey: string | null;
  onOpen: (uri: monaco.Uri) => void;
  onError: (message: string) => void;
}) {
  const [tasks, setTasks] = useState<Task[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [dragging, setDragging] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [mode, setMode] = useState<"kanban" | "list">("kanban");

  const reload = useCallback(async () => setTasks(await ipc.tasksList()), []);
  const run = useCallback(
    (action: () => Promise<unknown>) =>
      void action()
        .then(reload)
        .catch((e: unknown) => onError(errorMessage(e))),
    [reload, onError],
  );

  useEffect(() => {
    run(async () => undefined);
  }, [run]);

  const columns = useMemo(
    () => COLUMNS.map((c) => ({ ...c, tasks: tasks.filter((t) => t.status === c.status) })),
    [tasks],
  );
  const current = tasks.find((t) => t.id === selected) ?? null;

  const create = () => {
    const title = draft.trim();
    if (!title) return;
    setDraft("");
    run(async () => setSelected((await ipc.taskCreate({ title })).id));
  };

  const drop = (status: TaskStatus, index: number) => (e: DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const id = e.dataTransfer.getData("text/x-dc-task") || dragging;
    setDragging(null);
    if (!id) return;
    // L'indice est calculé sans la carte déplacée (cf. `Tasks::move_to`).
    const col = tasks.filter((t) => t.status === status);
    const from = col.findIndex((t) => t.id === id);
    run(() => ipc.taskMove(id, status, from >= 0 && from < index ? index - 1 : index));
  };

  return (
    <div className="flex min-h-0 flex-1">
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex h-10 shrink-0 items-center justify-between gap-gutter-md border-b border-ink-800 bg-ink-900 px-gutter-md">
          <Segmented
            label="Vue des tâches"
            value={mode}
            onChange={setMode}
            options={[
              { value: "kanban", label: "Kanban", icon: <Columns2 className="size-3.5" aria-hidden /> },
              { value: "list", label: "Liste", icon: <List className="size-3.5" aria-hidden /> },
            ]}
          />
          <div className="flex min-w-0 items-center gap-gutter-sm">
            <span className="font-mono text-code-sm text-ink-500 tabular-nums">
              {tasks.length} tâche{tasks.length > 1 ? "s" : ""}
            </span>
            <input
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && create()}
              placeholder="Titre de la nouvelle tâche"
              aria-label="Titre de la nouvelle tâche"
              className="w-64 min-w-0 rounded border border-ink-800 bg-ink-950 px-gutter-sm py-1 text-body-sm text-ink-100 outline-none placeholder:text-ink-500 focus:border-signal-400/60"
            />
            <Button variant="primary" onClick={create} disabled={!draft.trim()}>
              <Plus className="size-3.5" aria-hidden />
              Nouvelle tâche
            </Button>
          </div>
        </div>
        {notice && (
          <div className="flex items-center justify-between gap-gutter-sm border-b border-ink-800 bg-signal-400/10 px-gutter-lg py-1.5 text-body-sm text-signal-400">
            <span>{notice}</span>
            <button type="button" onClick={() => setNotice(null)} className="text-ink-300 hover:text-ink-100">
              Fermer
            </button>
          </div>
        )}
        {mode === "list" ? (
          <div className="min-h-0 flex-1 overflow-auto bg-ink-950 p-gutter-lg">
            {tasks.length === 0 ? (
              <p className="text-body-sm text-ink-500">Aucune tâche.</p>
            ) : (
              <table className="w-full border-collapse text-left">
                <thead>
                  <tr className="border-b border-ink-800 text-label-sm text-ink-500">
                    {["Tâche", "Priorité", "Statut", "Branche", "Liens", "Modifiée"].map((h) => (
                      <th key={h} className="px-gutter-sm py-gutter-xs font-medium">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-ink-800 text-body-sm">
                  {tasks.map((t) => {
                    const branch = t.links.find((l) => l.kind === "branch");
                    return (
                      <tr
                        key={t.id}
                        onClick={() => setSelected(t.id)}
                        className={`cursor-pointer ${selected === t.id ? "bg-ink-900" : "hover:bg-ink-900/60"}`}
                      >
                        <td className="px-gutter-sm py-gutter-sm text-ink-100">
                          <span className="mr-gutter-sm font-mono text-code-sm text-ink-500">{shortId(t.id)}</span>
                          {t.title}
                        </td>
                        <td className={`px-gutter-sm py-gutter-sm ${PRIORITY_TAG[t.priority]?.className ?? ""}`}>
                          {PRIORITY_TAG[t.priority]?.label ?? t.priority}
                        </td>
                        <td className="px-gutter-sm py-gutter-sm text-ink-300">{STATUS_LABEL[t.status]}</td>
                        <td className="px-gutter-sm py-gutter-sm font-mono text-code-sm text-signal-400">{branch?.target ?? "—"}</td>
                        <td className="px-gutter-sm py-gutter-sm font-mono text-code-sm text-ink-500 tabular-nums">
                          {t.links.filter((l) => l.kind !== "branch").length}
                        </td>
                        <td className="px-gutter-sm py-gutter-sm font-mono text-code-sm text-ink-500 tabular-nums">{formatDate(t.updatedAt)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        ) : (
          <div className="grid min-h-0 flex-1 grid-cols-[repeat(4,minmax(11rem,1fr))] items-start gap-gutter-md overflow-auto bg-ink-950 p-gutter-lg">
            {columns.map((col) => (
              <section
                key={col.status}
                aria-label={col.label}
                onDragOver={(e) => e.preventDefault()}
                onDrop={drop(col.status, col.tasks.length)}
                className="flex max-h-full min-h-24 flex-col gap-gutter-sm rounded-md border border-ink-800 bg-ink-900 p-gutter-sm"
              >
                <h3 className="flex items-center justify-between px-gutter-xs text-label-md text-ink-100">
                  {col.label}
                  <span
                    className={`font-mono text-code-sm tabular-nums ${
                      col.status === "doing" ? "text-signal-400" : col.status === "done" ? "text-signal-300" : "text-ink-500"
                    }`}
                  >
                    {col.tasks.length}
                  </span>
                </h3>
                <ul className="flex min-h-8 flex-col gap-gutter-sm overflow-x-hidden overflow-y-auto">
                  {col.tasks.map((t, i) => {
                    const branch = t.links.find((l) => l.kind === "branch");
                    const file = t.links.find((l) => l.kind === "file" || l.kind === "folder");
                    const prio = PRIORITY_TAG[t.priority];
                    const isSel = selected === t.id;
                    return (
                      <li
                        key={t.id}
                        draggable
                        onDragStart={(e) => {
                          e.dataTransfer.setData("text/x-dc-task", t.id);
                          e.dataTransfer.effectAllowed = "move";
                          setDragging(t.id);
                        }}
                        onDragEnd={() => setDragging(null)}
                        onDragOver={(e) => e.preventDefault()}
                        onDrop={drop(col.status, i)}
                        className={dragging === t.id ? "opacity-40" : ""}
                      >
                        <button
                          type="button"
                          onClick={() => setSelected(t.id)}
                          className={`flex w-full flex-col gap-gutter-xs rounded bg-ink-950 p-gutter-sm text-left transition-colors duration-100 ${
                            isSel ? "border-2 border-signal-400" : "border border-ink-800 hover:border-ink-600"
                          }`}
                        >
                          <span className="flex items-center justify-between font-mono text-code-sm">
                            <span className={isSel ? "text-signal-400" : "text-ink-500"}>{shortId(t.id)}</span>
                            <span className={prio?.className}>{prio?.label}</span>
                          </span>
                          <span className="text-body-sm text-ink-100">{t.title}</span>
                          {(file || branch) && (
                            <span className="flex min-w-0 flex-col gap-0.5 font-mono text-code-sm text-ink-500">
                              {file && (
                                <span className="flex min-w-0 items-center gap-1">
                                  <FileCode2 className="size-3 shrink-0" aria-hidden />
                                  <span className="truncate">{file.target.split("/").pop()}</span>
                                </span>
                              )}
                              {branch && (
                                <span className="flex min-w-0 items-center gap-1 text-signal-400">
                                  <GitBranch className="size-3 shrink-0" aria-hidden />
                                  <span className="truncate">{branch.target}</span>
                                </span>
                              )}
                            </span>
                          )}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))}
          </div>
        )}
      </div>
      {current && (
        <TaskDetails
          key={current.id}
          task={current}
          root={root}
          trusted={trusted}
          activeKey={activeKey}
          onOpen={onOpen}
          onClose={() => setSelected(null)}
          run={run}
          onStarted={(branch, created) =>
            setNotice(created ? `Branche ${branch} créée et active.` : `Branche ${branch} active.`)
          }
          onError={onError}
        />
      )}
    </div>
  );
}

function TaskDetails({
  task,
  root,
  trusted,
  activeKey,
  onOpen,
  onClose,
  run,
  onStarted,
  onError,
}: {
  task: Task;
  root: monaco.Uri;
  trusted: boolean;
  activeKey: string | null;
  onOpen: (uri: monaco.Uri) => void;
  onClose: () => void;
  run: (action: () => Promise<unknown>) => void;
  onStarted: (branch: string, created: boolean) => void;
  onError: (message: string) => void;
}) {
  const [title, setTitle] = useState(task.title);
  const [body, setBody] = useState(task.body);
  const [path, setPath] = useState("");
  const [events, setEvents] = useState<TaskEvent[]>([]);
  const [starting, setStarting] = useState(false);

  useEffect(() => {
    void ipc.taskEvents(task.id).then(setEvents, (e: unknown) => onError(errorMessage(e)));
  }, [task, onError]);

  const activeUri = activeKey ? monaco.Uri.parse(activeKey) : null;
  const activeRel = activeUri ? relativeTo(root, activeUri) : null;

  const linkPath = async (rel: string) => {
    const clean = rel.trim().replace(/\\/g, "/").replace(/^\.?\//, "").replace(/\/$/, "");
    if (!clean) return;
    const files = await getService(IFileService);
    const target = monaco.Uri.joinPath(root, clean);
    const stat = await files.stat(target as never).catch(() => null);
    if (!stat) throw new Error(`« ${clean} » n'existe pas dans ce dossier.`);
    await ipc.taskLinkAdd(task.id, stat.isDirectory ? "folder" : "file", clean);
  };

  const start = () => {
    setStarting(true);
    run(async () => {
      try {
        let res;
        try {
          res = await ipc.taskStart(task.id);
        } catch (e) {
          if (!isIpcError(e) || e.code !== "git.subfolder") throw e;
          // Sous-dossier d'un dépôt : la branche de tout le dépôt changerait, on demande.
          const ok = await ask(`${e.message}.

Démarrer quand même la tâche sur ce dépôt ?`, {
            title: "Changer la branche du dépôt",
            kind: "warning",
            okLabel: "Changer la branche",
            cancelLabel: "Annuler",
          });
          if (!ok) return;
          res = await ipc.taskStart(task.id, true);
        }
        onStarted(res.branch, res.created);
      } finally {
        setStarting(false);
      }
    });
  };

  const remove = () =>
    run(async () => {
      const ok = await ask(`Supprimer la tâche « ${task.title} » ?`, {
        title: "Supprimer la tâche",
        kind: "warning",
        okLabel: "Supprimer",
        cancelLabel: "Annuler",
      });
      if (!ok) return;
      await ipc.taskDelete(task.id);
      onClose();
    });

  const openLink = (l: TaskLink) => {
    if (l.kind === "file") onOpen(monaco.Uri.joinPath(root, l.target));
  };

  const branch = task.links.find((l) => l.kind === "branch");
  const prio = PRIORITY_TAG[task.priority];
  const field =
    "w-full rounded-sm border border-ink-800 bg-ink-950 px-gutter-xs py-1 text-ink-100 outline-none placeholder:text-ink-500 focus:border-signal-400/60";

  return (
    <aside aria-label="Détails de la tâche" className="flex w-80 shrink-0 flex-col overflow-y-auto border-l border-ink-800 bg-ink-900">
      <div className="divide-y divide-ink-800">
        <div className="space-y-gutter-sm p-gutter-md">
          <div className="flex items-center justify-between">
            <span className="font-mono text-code-sm text-signal-400">
              {shortId(task.id)} · {STATUS_LABEL[task.status]}
            </span>
            <span className="flex items-center gap-gutter-sm">
              <span className={`text-label-sm ${prio?.className ?? ""}`}>{prio?.label}</span>
              <button type="button" onClick={onClose} className="text-label-sm text-ink-500 hover:text-ink-100">
                Fermer
              </button>
            </span>
          </div>
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            onBlur={() => title.trim() && title !== task.title && run(() => ipc.taskUpdate(task.id, { title }))}
            aria-label="Titre"
            className={`${field} text-title-sm`}
          />
          <textarea
            value={body}
            onChange={(e) => setBody(e.target.value)}
            onBlur={() => body !== task.body && run(() => ipc.taskUpdate(task.id, { body }))}
            placeholder="Description"
            aria-label="Description"
            rows={4}
            className={`${field} resize-y text-body-sm text-ink-300`}
          />
          <label className="flex items-center justify-between gap-gutter-sm text-label-sm text-ink-500">
            Priorité
            <select
              value={task.priority}
              onChange={(e) => run(() => ipc.taskUpdate(task.id, { priority: Number(e.target.value) }))}
              className="rounded-sm border border-ink-800 bg-ink-950 px-gutter-xs py-0.5 font-mono text-code-sm text-ink-100"
            >
              {PRIORITIES.map((p) => (
                <option key={p.value} value={p.value}>
                  {p.label}
                </option>
              ))}
            </select>
          </label>
          <Button
            variant="primary"
            wide
            onClick={start}
            disabled={!trusted || starting}
            title={trusted ? "Crée ou rejoint la branche feat/… de cette tâche" : "Dossier en mode restreint : faites-lui confiance pour lancer Git."}
          >
            <Play className="size-4" aria-hidden />
            {starting ? "Démarrage…" : branch ? "Revenir sur la branche" : "Démarrer la tâche"}
          </Button>
        </div>

        <div className="space-y-gutter-sm p-gutter-md font-mono text-code-sm">
          <div className="flex items-center justify-between gap-gutter-sm">
            <span className="text-ink-500">Branche</span>
            <span className="truncate text-signal-400">{branch?.target ?? "—"}</span>
          </div>
          <div className="flex items-center justify-between gap-gutter-sm">
            <span className="text-ink-500">Créée</span>
            <span className="text-ink-100 tabular-nums">{formatDate(task.createdAt)}</span>
          </div>
          <div className="space-y-1">
            <span className="text-ink-500">Liens</span>
            {task.links.filter((l) => l.kind !== "branch").length === 0 && <p className="text-ink-500">Aucun fichier lié.</p>}
            <ul className="space-y-1">
              {task.links
                .filter((l) => l.kind !== "branch")
                .map((l) => (
                  <li key={l.id} className="flex items-center gap-gutter-xs">
                    <Tag tone="info">{l.kind === "file" ? "fichier" : "dossier"}</Tag>
                    {l.kind === "file" ? (
                      <button type="button" onClick={() => openLink(l)} className="min-w-0 flex-1 truncate text-left text-ink-100 hover:underline">
                        {l.target}
                      </button>
                    ) : (
                      <span className="min-w-0 flex-1 truncate text-ink-300">{l.target}</span>
                    )}
                    <button
                      type="button"
                      aria-label={`Retirer le lien ${l.target}`}
                      onClick={() => run(() => ipc.taskLinkRemove(l.id))}
                      className="text-ink-500 hover:text-flare-400"
                    >
                      ×
                    </button>
                  </li>
                ))}
            </ul>
          </div>
          <Button
            wide
            disabled={!activeRel}
            onClick={() => activeRel && run(() => linkPath(activeRel))}
            title={activeRel ?? "Aucun fichier du dossier n'est ouvert"}
          >
            Lier le fichier ouvert
          </Button>
          <input
            value={path}
            onChange={(e) => setPath(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && path.trim()) {
                run(() => linkPath(path));
                setPath("");
              }
            }}
            placeholder="chemin/relatif (Entrée)"
            aria-label="Lier un fichier ou un dossier par son chemin"
            className={field}
          />
        </div>

        <div className="space-y-gutter-sm p-gutter-md">
          <SectionLabel className="block">Activité</SectionLabel>
          <ul className="space-y-1">
            {events.map((e) => (
              <li key={e.id} className="space-y-0.5 rounded-sm border border-ink-800 bg-ink-950 p-gutter-xs">
                <span className="block font-mono text-code-sm text-ink-500 tabular-nums">{formatDate(e.at)}</span>
                <span className="text-body-sm text-ink-300">{describe(e)}</span>
              </li>
            ))}
          </ul>
        </div>

        <div className="p-gutter-md">
          <button type="button" onClick={remove} className="text-label-sm text-flare-400 hover:underline">
            Supprimer la tâche
          </button>
        </div>
      </div>
    </aside>
  );
}
