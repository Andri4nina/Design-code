import { useEffect, useState } from "react";
import { ask } from "@tauri-apps/plugin-dialog";

import { ipc, type ChangeKind, type ScmChange, type ScmCommit } from "../../ipc";
import type { ScmState } from "./useScm";

const letters: Record<ChangeKind, { letter: string; label: string; tone: string }> = {
  added: { letter: "A", label: "ajouté", tone: "text-signal-400" },
  modified: { letter: "M", label: "modifié", tone: "text-ink-300" },
  deleted: { letter: "D", label: "supprimé", tone: "text-flare-400" },
  renamed: { letter: "R", label: "renommé", tone: "text-signal-300" },
  copied: { letter: "C", label: "copié", tone: "text-signal-300" },
  typechange: { letter: "T", label: "type changé", tone: "text-ink-300" },
  untracked: { letter: "U", label: "non suivi", tone: "text-signal-400" },
};

function split(path: string) {
  const i = path.lastIndexOf("/");
  return { name: path.slice(i + 1), dir: i > 0 ? path.slice(0, i) : "" };
}

function relativeDate(iso: string) {
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  const rtf = new Intl.RelativeTimeFormat("fr", { numeric: "auto" });
  if (s < 60) return "à l'instant";
  if (s < 3600) return rtf.format(-Math.round(s / 60), "minute");
  if (s < 86400) return rtf.format(-Math.round(s / 3600), "hour");
  if (s < 30 * 86400) return rtf.format(-Math.round(s / 86400), "day");
  return new Date(iso).toLocaleDateString("fr-FR");
}

/**
 * Contrôle de source : branche, fichiers modifiés (index / copie de travail), commit et historique.
 * Un clic sur un fichier ouvre son diff dans la zone centrale.
 */
export function ScmPanel({
  scm,
  trusted,
  visible,
  selected,
  onDiff,
}: {
  scm: ScmState;
  trusted: boolean;
  visible: boolean;
  /** Diff affiché (pour le surligner). */
  selected: { path: string; staged: boolean } | null;
  onDiff: (change: ScmChange, staged: boolean) => void;
}) {
  const { status, notRepo, error, busy, act } = scm;
  const [message, setMessage] = useState("");
  const [log, setLog] = useState<ScmCommit[]>([]);
  const [logVersion, setLogVersion] = useState(0);

  const head = status?.head;
  const ready = status !== null;
  useEffect(() => {
    if (!visible || !ready) return;
    let alive = true;
    ipc
      .scmLog(15)
      .then((l) => alive && setLog(l))
      .catch(() => alive && setLog([]));
    return () => {
      alive = false;
    };
    // Relu quand HEAD change (commit, changement de branche, y compris hors de l'IDE).
  }, [visible, ready, head, logVersion]);

  if (!trusted) {
    return (
      <p className="p-4 text-xs leading-relaxed text-ink-500">
        Git peut exécuter du code du dépôt (hooks) : le contrôle de source est désactivé en mode restreint.
      </p>
    );
  }
  if (notRepo) {
    return <p className="p-4 text-xs leading-relaxed text-ink-500">Ce dossier n&apos;est pas dans un dépôt Git.</p>;
  }
  if (!status) {
    return <p className="p-4 text-xs text-ink-500">{error ?? "Lecture du dépôt…"}</p>;
  }

  const staged = status.changes.filter((c) => c.staged);
  const unstaged = status.changes.filter((c) => c.unstaged || c.conflicted);
  const conflicts = status.changes.filter((c) => c.conflicted).length;

  const commit = async () => {
    const ok = await act(async () => {
      await ipc.scmCommit(message);
    });
    if (ok) {
      setMessage("");
      setLogVersion((v) => v + 1);
    }
  };
  const discard = async (paths: string[]) => {
    const what = paths.length === 1 ? `« ${paths[0]} »` : `${paths.length} fichiers`;
    const yes = await ask(`Annuler les modifications de ${what} ? Elles seront perdues définitivement.`, {
      title: "Design Code",
      kind: "warning",
      okLabel: "Annuler les modifications",
      cancelLabel: "Garder",
    });
    if (yes) await act(() => ipc.scmDiscard(paths));
  };

  const row = (c: ScmChange, isStaged: boolean) => {
    const kind = isStaged ? c.staged : c.unstaged;
    const info = kind ? letters[kind] : letters.modified;
    const { name, dir } = split(c.path);
    const active = selected?.path === c.path && selected.staged === isStaged;
    return (
      <li key={`${isStaged}-${c.path}`} className="group">
        <div className={`flex items-center gap-2 px-4 py-1 ${active ? "bg-ink-800" : "hover:bg-ink-900"}`}>
          <button
            type="button"
            onClick={() => onDiff(c, isStaged)}
            title={`${c.path} — ${c.conflicted ? "en conflit" : info.label}${c.origPath ? ` (depuis ${c.origPath})` : ""}`}
            className="flex min-w-0 flex-1 items-baseline gap-2 text-left text-xs"
          >
            <span className="truncate text-ink-100">{name}</span>
            <span className="truncate font-mono text-[10px] text-ink-500">{dir}</span>
          </button>
          <span className="hidden shrink-0 items-center gap-1 group-hover:flex">
            {isStaged ? (
              <IconButton label="Retirer de l'index" onClick={() => void act(() => ipc.scmUnstage([c.path]))}>
                −
              </IconButton>
            ) : (
              <>
                {c.unstaged !== "untracked" && !c.conflicted && (
                  <IconButton label="Annuler les modifications" onClick={() => void discard([c.path])}>
                    ↺
                  </IconButton>
                )}
                <IconButton label="Ajouter à l'index" onClick={() => void act(() => ipc.scmStage([c.path]))}>
                  +
                </IconButton>
              </>
            )}
          </span>
          <span className={`w-3 shrink-0 text-center font-mono text-[11px] ${c.conflicted ? "text-flare-400" : info.tone}`}>
            {c.conflicted ? "!" : info.letter}
          </span>
        </div>
      </li>
    );
  };

  const section = (title: string, list: ScmChange[], isStaged: boolean, action: React.ReactNode) =>
    list.length > 0 && (
      <section className="mt-2">
        <div className="flex items-center justify-between px-4 py-1">
          <h3 className="font-mono text-[10px] tracking-[0.2em] text-ink-500">
            {title} · {list.length}
          </h3>
          {action}
        </div>
        <ul>{list.map((c) => row(c, isStaged))}</ul>
      </section>
    );

  const canCommit = staged.length > 0 && message.trim().length > 0 && !busy && conflicts === 0;

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto pb-4">
      <div className="flex items-center gap-2 px-4 pt-3 text-xs">
        <span className="font-mono text-signal-400" aria-hidden>
          ⎇
        </span>
        <span className="truncate text-ink-100">{status.branch ?? "HEAD détachée"}</span>
        {status.upstream && (status.ahead > 0 || status.behind > 0) && (
          <span className="font-mono text-[10px] text-ink-500" title={`Par rapport à ${status.upstream}`}>
            {status.ahead > 0 && `↑${status.ahead} `}
            {status.behind > 0 && `↓${status.behind}`}
          </span>
        )}
        {status.initial && <span className="text-[10px] text-ink-500">aucun commit</span>}
      </div>

      <div className="px-4 pt-3">
        <textarea
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          onKeyDown={(e) => {
            if ((e.ctrlKey || e.metaKey) && e.key === "Enter" && canCommit) {
              e.preventDefault();
              void commit();
            }
          }}
          rows={3}
          placeholder="Message du commit (Ctrl+Entrée pour valider)"
          aria-label="Message du commit"
          className="w-full resize-y rounded-md border border-ink-700 bg-ink-900 px-2.5 py-2 text-xs text-ink-100 placeholder:text-ink-500 focus:border-signal-400 focus:outline-none"
        />
        <button
          type="button"
          disabled={!canCommit}
          onClick={() => void commit()}
          title={
            conflicts > 0
              ? "Résolvez d'abord les conflits"
              : staged.length === 0
                ? "Ajoutez d'abord des fichiers à l'index (+)"
                : "Valider les fichiers indexés (Ctrl+Entrée)"
          }
          className="mt-2 w-full rounded-md bg-signal-400 px-3 py-1.5 text-xs font-medium text-ink-950 transition-colors hover:bg-signal-300 disabled:cursor-not-allowed disabled:opacity-40"
        >
          {busy ? "Git…" : `Valider${staged.length ? ` (${staged.length})` : ""} sur ${status.branch ?? "HEAD"}`}
        </button>
      </div>

      {error && (
        <pre role="alert" className="mx-4 mt-3 max-h-40 overflow-auto rounded-md border border-flare-400/40 bg-flare-400/10 p-2 text-[11px] whitespace-pre-wrap text-flare-400">
          {error}
        </pre>
      )}

      {status.changes.length === 0 && <p className="px-4 pt-4 text-xs text-ink-500">Aucune modification.</p>}

      {section(
        "INDEXÉES",
        staged,
        true,
        <TextButton onClick={() => void act(() => ipc.scmUnstage(staged.map((c) => c.path)))}>tout retirer</TextButton>,
      )}
      {section(
        "MODIFICATIONS",
        unstaged,
        false,
        <TextButton onClick={() => void act(() => ipc.scmStage())}>tout indexer</TextButton>,
      )}

      {log.length > 0 && (
        <section className="mt-4">
          <h3 className="px-4 py-1 font-mono text-[10px] tracking-[0.2em] text-ink-500">HISTORIQUE</h3>
          <ul>
            {log.map((c) => (
              <li key={c.hash} className="px-4 py-1 text-xs" title={`${c.hash}\n${c.author} — ${new Date(c.date).toLocaleString("fr-FR")}`}>
                <p className="truncate text-ink-300">{c.subject}</p>
                <p className="font-mono text-[10px] text-ink-500">
                  {c.short} · {c.author} · {relativeDate(c.date)}
                </p>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function IconButton({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className="flex size-5 items-center justify-center rounded font-mono text-xs text-ink-300 hover:bg-ink-700 hover:text-ink-100"
    >
      {children}
    </button>
  );
}

function TextButton({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} className="text-[10px] text-ink-500 hover:text-ink-100">
      {children}
    </button>
  );
}
