import { useEffect, useState, type ReactNode } from "react";
import { ask } from "@tauri-apps/plugin-dialog";
import { LoaderCircle, Minus, Plus, Sparkles, Undo2 } from "lucide-react";

import { errorMessage, ipc, type ChangeKind, type ScmChange } from "../../ipc";
import { complete } from "../ai/conversation";
import { SectionLabel } from "../../shell/ui";
import type { ScmState } from "./useScm";

const letters: Record<ChangeKind, { letter: string; label: string; tone: string }> = {
  added: { letter: "A", label: "ajouté", tone: "text-signal-400" },
  modified: { letter: "M", label: "modifié", tone: "text-flare-400" },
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

/**
 * Dock gauche de l'espace Git : branches, fichiers indexés et non indexés, commit.
 * Un clic sur un fichier affiche son diff dans la zone centrale.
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
  const [branches, setBranches] = useState<string[]>([]);
  const [drafting, setDrafting] = useState<{ busy: boolean; error: string | null }>({ busy: false, error: null });
  const head = status?.head;
  const branch = status?.branch;

  useEffect(() => {
    if (!visible || !trusted || notRepo) return;
    let alive = true;
    ipc.scmBranches().then(
      (b) => alive && setBranches(b),
      () => alive && setBranches([]),
    );
    return () => {
      alive = false;
    };
  }, [visible, trusted, notRepo, head, branch]);

  if (!trusted) {
    return <Empty>Git peut exécuter du code du dépôt (hooks) : le contrôle de source est désactivé en mode restreint.</Empty>;
  }
  if (notRepo) return <Empty>Ce dossier n&apos;est pas dans un dépôt Git.</Empty>;
  if (!status) return <Empty>{error ?? "Lecture du dépôt…"}</Empty>;

  const staged = status.changes.filter((c) => c.staged);
  const unstaged = status.changes.filter((c) => c.unstaged || c.conflicted);
  const conflicts = status.changes.filter((c) => c.conflicted).length;
  const canCommit = staged.length > 0 && message.trim().length > 0 && !busy && conflicts === 0;

  const commit = async () => {
    if (await act(() => ipc.scmCommit(message))) setMessage("");
  };
  /** Propose un message à partir du diff indexé, dans le style des derniers commits. */
  const draftMessage = async () => {
    setDrafting({ busy: true, error: null });
    try {
      const [diff, log] = await Promise.all([ipc.scmDiffStaged(), ipc.scmLog(8).catch(() => [])]);
      const examples = log.map((c) => `- ${c.subject}`).join("\n");
      const text = await complete(
        "commit",
        "Tu rédiges des messages de commit Git. Réponds uniquement avec le message, sans guillemets ni bloc de code : une ligne de résumé de 72 caractères au plus, puis éventuellement une ligne vide et quelques puces. Suis la langue et le format des commits récents du dépôt (par exemple « feat: … »). N'ajoute aucune signature ni mention d'IA.",
        `Commits récents :\n${examples || "(aucun)"}\n\nModifications indexées :\n${diff}`,
      );
      const clean = text.replace(/^```[a-z]*\n?|```$/g, "").trim();
      if (!clean) throw new Error("Le modèle n'a rien proposé.");
      setMessage(clean);
      setDrafting({ busy: false, error: null });
    } catch (e) {
      setDrafting({ busy: false, error: errorMessage(e) });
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
  const checkout = async (target: string) => {
    const yes = await ask(`Basculer le dépôt sur la branche « ${target} » ?`, {
      title: "Changer de branche",
      kind: "info",
      okLabel: "Basculer",
      cancelLabel: "Annuler",
    });
    if (yes) await act(() => ipc.scmCheckout(target));
  };

  const row = (c: ScmChange, isStaged: boolean) => {
    const kind = isStaged ? c.staged : c.unstaged;
    const info = kind ? letters[kind] : letters.modified;
    const { name, dir } = split(c.path);
    const active = selected?.path === c.path && selected.staged === isStaged;
    return (
      <li key={`${isStaged}-${c.path}`} className="group">
        <div
          className={`flex items-center gap-gutter-xs rounded-sm border px-gutter-xs py-1 font-mono text-code-sm ${
            active ? "border-signal-400/60 bg-ink-950" : "border-ink-800 bg-ink-950 hover:border-ink-600"
          }`}
        >
          <button
            type="button"
            onClick={() => onDiff(c, isStaged)}
            title={`${c.path} — ${c.conflicted ? "en conflit" : info.label}${c.origPath ? ` (depuis ${c.origPath})` : ""}`}
            className="flex min-w-0 flex-1 items-baseline gap-gutter-xs text-left"
          >
            <span className={`truncate ${active ? "text-ink-100" : "text-ink-300"}`}>{name}</span>
            <span className="truncate text-[10px] text-ink-500">{dir}</span>
          </button>
          <span className="hidden shrink-0 items-center group-hover:flex">
            {isStaged ? (
              <RowAction label="Retirer de l'index" onClick={() => void act(() => ipc.scmUnstage([c.path]))}>
                <Minus className="size-3" aria-hidden />
              </RowAction>
            ) : (
              <>
                {c.unstaged !== "untracked" && !c.conflicted && (
                  <RowAction label="Annuler les modifications" onClick={() => void discard([c.path])}>
                    <Undo2 className="size-3" aria-hidden />
                  </RowAction>
                )}
                <RowAction label="Ajouter à l'index" onClick={() => void act(() => ipc.scmStage([c.path]))}>
                  <Plus className="size-3" aria-hidden />
                </RowAction>
              </>
            )}
          </span>
          <span className={`w-3 shrink-0 text-center ${c.conflicted ? "text-flare-400" : isStaged ? "text-signal-400" : info.tone}`}>
            {c.conflicted ? "!" : info.letter}
          </span>
        </div>
      </li>
    );
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col divide-y divide-ink-800">
      <div className="space-y-gutter-xs p-gutter-md">
        <SectionLabel>Branches</SectionLabel>
        <ul className="max-h-40 space-y-1 overflow-y-auto font-mono text-code-sm">
          {(branches.length ? branches : branch ? [branch] : []).map((b) =>
            b === branch ? (
              <li key={b} className="truncate rounded-sm border border-signal-400/40 bg-ink-800 px-gutter-xs py-1 text-signal-400">
                ● {b}
                {status.upstream && (status.ahead > 0 || status.behind > 0) && (
                  <span className="ml-gutter-xs text-ink-500" title={`Par rapport à ${status.upstream}`}>
                    {status.ahead > 0 && `↑${status.ahead} `}
                    {status.behind > 0 && `↓${status.behind}`}
                  </span>
                )}
              </li>
            ) : (
              <li key={b}>
                <button
                  type="button"
                  onClick={() => void checkout(b)}
                  title={`Basculer sur ${b}`}
                  className="w-full truncate rounded-sm px-gutter-xs py-1 text-left text-ink-300 hover:bg-ink-800 hover:text-ink-100"
                >
                  ○ {b}
                </button>
              </li>
            ),
          )}
          {!branch && <li className="px-gutter-xs py-1 text-ink-500">HEAD détachée</li>}
          {status.initial && <li className="px-gutter-xs text-ink-500">aucun commit</li>}
        </ul>
      </div>

      <div className="min-h-0 flex-1 space-y-gutter-md overflow-y-auto p-gutter-md">
        {status.changes.length === 0 && <p className="text-body-sm text-ink-500">Aucune modification.</p>}
        {staged.length > 0 && (
          <Section
            title={`Indexées (${staged.length})`}
            action={<TextAction onClick={() => void act(() => ipc.scmUnstage(staged.map((c) => c.path)))}>tout retirer</TextAction>}
          >
            {staged.map((c) => row(c, true))}
          </Section>
        )}
        {unstaged.length > 0 && (
          <Section
            title={`Non indexées (${unstaged.length})`}
            action={<TextAction onClick={() => void act(() => ipc.scmStage())}>tout indexer</TextAction>}
          >
            {unstaged.map((c) => row(c, false))}
          </Section>
        )}
        {error && (
          <pre role="alert" className="max-h-40 overflow-auto rounded-sm border border-flare-400/40 bg-flare-400/10 p-gutter-xs font-mono text-code-sm whitespace-pre-wrap text-flare-400">
            {error}
          </pre>
        )}
      </div>

      <div className="space-y-gutter-xs bg-ink-850 p-gutter-md">
        <textarea
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          onKeyDown={(e) => {
            if ((e.ctrlKey || e.metaKey) && e.key === "Enter" && canCommit) {
              e.preventDefault();
              void commit();
            }
          }}
          rows={2}
          placeholder="Message du commit (Ctrl+Entrée)"
          aria-label="Message du commit"
          className="w-full resize-y rounded-sm border border-ink-800 bg-ink-950 px-gutter-xs py-1 font-mono text-code-sm text-ink-100 placeholder:text-ink-500 focus:border-signal-400/60 focus:outline-none"
        />
        <button
          type="button"
          disabled={staged.length === 0 || drafting.busy}
          onClick={() => void draftMessage()}
          title={staged.length === 0 ? "Ajoutez d'abord des fichiers à l'index (+)" : "Rédiger le message avec le modèle « Messages de commit »"}
          className="inline-flex w-full items-center justify-center gap-gutter-xs rounded border border-ink-700 py-1 text-label-sm text-ink-300 transition-colors duration-100 hover:bg-ink-800 hover:text-ink-100 disabled:cursor-not-allowed disabled:opacity-40"
        >
          {drafting.busy ? <LoaderCircle className="size-3.5 animate-spin" aria-hidden /> : <Sparkles className="size-3.5 text-signal-400" aria-hidden />}
          {drafting.busy ? "Rédaction…" : "Rédiger avec l'IA"}
        </button>
        {drafting.error && <p className="text-body-sm text-flare-400">{drafting.error}</p>}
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
          className="w-full rounded bg-signal-400 py-gutter-xs text-label-md font-semibold text-ink-950 transition-colors duration-100 hover:bg-signal-300 disabled:cursor-not-allowed disabled:opacity-40"
        >
          {busy ? "Git…" : `Valider${staged.length ? ` (${staged.length})` : ""} sur ${status.branch ?? "HEAD"}`}
        </button>
      </div>
    </div>
  );
}

function Empty({ children }: { children: ReactNode }) {
  return <p className="p-gutter-md text-body-sm text-ink-500">{children}</p>;
}

function Section({ title, action, children }: { title: string; action: ReactNode; children: ReactNode }) {
  return (
    <section className="space-y-gutter-xs">
      <div className="flex items-center justify-between">
        <SectionLabel>{title}</SectionLabel>
        {action}
      </div>
      <ul className="space-y-1">{children}</ul>
    </section>
  );
}

function RowAction({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className="flex size-5 items-center justify-center rounded-sm text-ink-300 hover:bg-ink-700 hover:text-ink-100"
    >
      {children}
    </button>
  );
}

function TextAction({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" onClick={onClick} className="text-label-sm text-ink-500 hover:text-ink-100">
      {children}
    </button>
  );
}
