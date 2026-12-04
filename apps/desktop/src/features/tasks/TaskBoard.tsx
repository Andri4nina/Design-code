import { useCallback, useEffect, useMemo, useState, type DragEvent } from "react";
import { ask } from "@tauri-apps/plugin-dialog";
import { getService, IFileService } from "@codingame/monaco-vscode-api/services";
import * as monaco from "monaco-editor";

import { errorMessage, ipc, isIpcError, type Task, type TaskEvent, type TaskLink, type TaskStatus } from "../../ipc";
import { Button, Tag } from "../../shell/ui";

const COLUMNS: { status: TaskStatus; label: string }[] = [
  { status: "todo", label: "À faire" },
  { status: "doing", label: "En cours" },
  { status: "review", label: "En revue" },
  { status: "done", label: "Terminé" },
];
const STATUS_LABEL = Object.fromEntries(COLUMNS.map((c) => [c.status, c.label])) as Record<TaskStatus, string>;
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
        <div className="flex items-center gap-2 border-b border-ink-800 px-4 py-2">
          <input
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && create()}
            placeholder="Nouvelle tâche… (Entrée)"
            aria-label="Titre de la nouvelle tâche"
            className="min-w-0 flex-1 rounded border border-ink-700 bg-ink-900 px-2 py-1 text-xs text-ink-100 outline-none placeholder:text-ink-500 focus:border-signal-400/60"
          />
          <Button variant="primary" onClick={create} disabled={!draft.trim()}>
            Ajouter
          </Button>
        </div>
        {notice && (
          <div className="flex items-center justify-between gap-2 border-b border-ink-800 bg-signal-400/10 px-4 py-1.5 text-[11px] text-signal-400">
            <span>{notice}</span>
            <button type="button" onClick={() => setNotice(null)} className="text-ink-300 hover:text-ink-100">
              Fermer
            </button>
          </div>
        )}
        <div className="grid min-h-0 flex-1 grid-cols-[repeat(4,minmax(10rem,1fr))] gap-3 overflow-auto p-3">
          {columns.map((col) => (
            <section
              key={col.status}
              aria-label={col.label}
              onDragOver={(e) => e.preventDefault()}
              onDrop={drop(col.status, col.tasks.length)}
              className="flex min-h-0 flex-col rounded-md border border-ink-800 bg-ink-900/40"
            >
              <h3 className="flex items-center justify-between px-3 py-2 font-mono text-[11px] tracking-[0.2em] text-ink-500">
                {col.label.toUpperCase()}
                <span className="rounded bg-ink-800 px-1.5 text-[10px] tracking-normal text-ink-300">{col.tasks.length}</span>
              </h3>
              <ul className="flex min-h-12 flex-1 flex-col gap-2 overflow-x-hidden overflow-y-auto px-2 pb-2">
                {col.tasks.map((t, i) => {
                  const branch = t.links.find((l) => l.kind === "branch");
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
                        className={`flex w-full flex-col gap-1.5 rounded border px-2.5 py-2 text-left text-xs ${
                          selected === t.id ? "border-signal-400/60 bg-ink-900" : "border-ink-800 bg-ink-950 hover:border-ink-700"
                        }`}
                      >
                        <span className="text-ink-100">{t.title}</span>
                        <span className="flex min-w-0 flex-wrap gap-1">
                          {t.priority === 2 && <Tag tone="err">urgente</Tag>}
                          {t.priority === 1 && <Tag tone="warn">haute</Tag>}
                          {branch && (
                            <span
                              title={branch.target}
                              className="max-w-full truncate rounded border border-signal-400/40 px-1.5 py-0.5 font-mono text-[10px] text-signal-400"
                            >
                              {branch.target}
                            </span>
                          )}
                          {t.links.length - (branch ? 1 : 0) > 0 && (
                            <Tag tone="info">
                              {t.links.length - (branch ? 1 : 0)} lien{t.links.length - (branch ? 1 : 0) > 1 ? "s" : ""}
                            </Tag>
                          )}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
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

  return (
    <aside aria-label="Détails de la tâche" className="flex w-80 shrink-0 flex-col gap-3 overflow-auto border-l border-ink-800 p-4 text-xs">
      <div className="flex items-center justify-between">
        <Tag tone="info">{STATUS_LABEL[task.status]}</Tag>
        <button type="button" onClick={onClose} className="text-[11px] text-ink-500 hover:text-ink-300">
          Fermer
        </button>
      </div>
      <input
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        onBlur={() => title.trim() && title !== task.title && run(() => ipc.taskUpdate(task.id, { title }))}
        aria-label="Titre"
        className="rounded border border-ink-800 bg-ink-900 px-2 py-1.5 text-sm text-ink-100 outline-none focus:border-signal-400/60"
      />
      <textarea
        value={body}
        onChange={(e) => setBody(e.target.value)}
        onBlur={() => body !== task.body && run(() => ipc.taskUpdate(task.id, { body }))}
        placeholder="Description"
        aria-label="Description"
        rows={5}
        className="resize-y rounded border border-ink-800 bg-ink-900 px-2 py-1.5 text-ink-100 outline-none placeholder:text-ink-500 focus:border-signal-400/60"
      />
      <label className="flex items-center gap-2 text-ink-300">
        Priorité
        <select
          value={task.priority}
          onChange={(e) => run(() => ipc.taskUpdate(task.id, { priority: Number(e.target.value) }))}
          className="rounded border border-ink-800 bg-ink-900 px-1.5 py-1 text-ink-100"
        >
          {PRIORITIES.map((p) => (
            <option key={p.value} value={p.value}>
              {p.label}
            </option>
          ))}
        </select>
      </label>

      <div className="flex flex-col gap-1.5 border-t border-ink-800 pt-3">
        <Button variant="primary" onClick={start} disabled={!trusted || starting} title="Crée ou rejoint la branche feat/… de cette tâche">
          {starting ? "Démarrage…" : task.links.some((l) => l.kind === "branch") ? "Revenir sur la branche" : "Démarrer la tâche"}
        </Button>
        <p className="text-[11px] text-ink-500">
          {trusted
            ? "Bascule le dépôt Git sur feat/<titre> (créée si besoin) et passe la tâche « En cours »."
            : "Dossier en mode restreint : faites-lui confiance pour lancer Git."}
        </p>
      </div>

      <div className="flex flex-col gap-1.5 border-t border-ink-800 pt-3">
        <h4 className="font-mono text-[10px] tracking-[0.2em] text-ink-500">LIENS</h4>
        {task.links.length === 0 && <p className="text-[11px] text-ink-500">Aucun lien.</p>}
        <ul className="flex flex-col gap-1">
          {task.links.map((l) => (
            <li key={l.id} className="flex items-center gap-2">
              <Tag tone={l.kind === "branch" ? "ok" : "info"}>{l.kind === "file" ? "fichier" : l.kind === "folder" ? "dossier" : "branche"}</Tag>
              {l.kind === "file" ? (
                <button type="button" onClick={() => openLink(l)} className="min-w-0 flex-1 truncate text-left font-mono text-[11px] text-ink-100 hover:underline">
                  {l.target}
                </button>
              ) : (
                <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-ink-300">{l.target}</span>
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
        <Button
          disabled={!activeRel}
          onClick={() => activeRel && run(() => linkPath(activeRel))}
          title={activeRel ?? "Aucun fichier du dossier n'est ouvert"}
        >
          Lier le fichier ouvert
        </Button>
        <div className="flex gap-1.5">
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
            className="min-w-0 flex-1 rounded border border-ink-800 bg-ink-900 px-2 py-1 font-mono text-[11px] text-ink-100 outline-none placeholder:text-ink-500 focus:border-signal-400/60"
          />
        </div>
      </div>

      <div className="flex flex-col gap-1.5 border-t border-ink-800 pt-3">
        <h4 className="font-mono text-[10px] tracking-[0.2em] text-ink-500">HISTORIQUE</h4>
        <ul className="flex flex-col gap-1 text-[11px]">
          {events.map((e) => (
            <li key={e.id} className="flex gap-2">
              <span className="shrink-0 font-mono text-ink-500">{formatDate(e.at)}</span>
              <span className="text-ink-300">{describe(e)}</span>
            </li>
          ))}
        </ul>
      </div>

      <div className="mt-auto border-t border-ink-800 pt-3">
        <button type="button" onClick={remove} className="text-[11px] text-flare-400 hover:underline">
          Supprimer la tâche
        </button>
      </div>
    </aside>
  );
}
