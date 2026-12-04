import { Fragment, useEffect, useState } from "react";
import type * as monaco from "monaco-editor";

import { ipc, type ScmCommit } from "../../ipc";
import { SectionLabel, Tag, Toolbar } from "../../shell/ui";
import { DiffView, type DiffTarget } from "./DiffView";
import type { ScmState } from "./useScm";

function relativeDate(iso: string) {
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  const rtf = new Intl.RelativeTimeFormat("fr", { numeric: "auto" });
  if (s < 60) return "à l'instant";
  if (s < 3600) return rtf.format(-Math.round(s / 60), "minute");
  if (s < 86400) return rtf.format(-Math.round(s / 3600), "hour");
  if (s < 30 * 86400) return rtf.format(-Math.round(s / 86400), "day");
  return new Date(iso).toLocaleDateString("fr-FR");
}

/** Zone centrale de l'espace Git : état du dépôt, frise des derniers commits, diff du fichier choisi. */
export function GitWorkspace({
  scm,
  trusted,
  workspaceRoot,
  diff,
  onOpenFile,
  onCloseDiff,
  onError,
}: {
  scm: ScmState;
  trusted: boolean;
  workspaceRoot: monaco.Uri;
  diff: DiffTarget | null;
  onOpenFile: (uri: monaco.Uri) => void;
  onCloseDiff: () => void;
  onError: (message: string) => void;
}) {
  const { status } = scm;
  const [log, setLog] = useState<ScmCommit[]>([]);
  const head = status?.head;
  const ready = status !== null;

  useEffect(() => {
    if (!ready) return;
    let alive = true;
    ipc.scmLog(12).then(
      (l) => alive && setLog(l),
      () => alive && setLog([]),
    );
    return () => {
      alive = false;
    };
  }, [ready, head]);

  if (!trusted || !status) {
    return (
      <main className="flex flex-1 items-center justify-center bg-ink-950 px-8 text-center text-body-md text-ink-500">
        {!trusted ? "Faites confiance au dossier pour utiliser Git." : scm.notRepo ? "Ce dossier n'est pas dans un dépôt Git." : "Lecture du dépôt…"}
      </main>
    );
  }

  const staged = status.changes.filter((c) => c.staged).length;
  const conflicts = status.changes.filter((c) => c.conflicted).length;

  return (
    <main className="flex min-w-0 flex-1 flex-col bg-ink-950">
      <Toolbar>
        <div className="flex min-w-0 items-center gap-gutter-sm">
          {conflicts > 0 ? (
            <Tag tone="err">{conflicts} conflit{conflicts > 1 ? "s" : ""}</Tag>
          ) : status.changes.length === 0 ? (
            <Tag tone="ok">Copie de travail propre</Tag>
          ) : (
            <Tag tone="info">
              {status.changes.length} modification{status.changes.length > 1 ? "s" : ""} · {staged} indexée{staged > 1 ? "s" : ""}
            </Tag>
          )}
          <span className="truncate font-mono text-code-sm text-ink-500">
            {status.branch ?? "HEAD détachée"}
            {status.upstream ? ` → ${status.upstream}` : " · pas de branche distante suivie"}
            {status.ahead > 0 && ` · ${status.ahead} à pousser`}
            {status.behind > 0 && ` · ${status.behind} à récupérer`}
          </span>
        </div>
        <span className="shrink-0 font-mono text-code-sm text-ink-500" title="Push et pull : depuis le terminal">
          {status.root.split("/").pop()}
        </span>
      </Toolbar>

      <div className="shrink-0 space-y-gutter-xs border-b border-ink-800 bg-ink-900/50 p-gutter-md">
        <SectionLabel>Historique</SectionLabel>
        {log.length === 0 ? (
          <p className="font-mono text-code-sm text-ink-500">Aucun commit.</p>
        ) : (
          <ol className="flex items-center gap-gutter-md overflow-x-auto pb-1 font-mono text-code-sm">
            {log.map((c, i) => (
              <Fragment key={c.hash}>
                {i > 0 && (
                  <span className="shrink-0 text-ink-500" aria-hidden>
                    ←
                  </span>
                )}
                <li
                  title={`${c.hash}\n${c.subject}\n${c.author} — ${new Date(c.date).toLocaleString("fr-FR")}`}
                  className={`max-w-56 shrink-0 rounded px-gutter-sm py-1 ${
                    i === 0 ? "border-2 border-signal-400 bg-ink-950" : "border border-ink-800 bg-ink-950"
                  }`}
                >
                  <div className={i === 0 ? "text-signal-400" : "text-ink-500"}>
                    {c.short}
                    {i === 0 && " (HEAD)"} · {relativeDate(c.date)}
                  </div>
                  <div className={`truncate ${i === 0 ? "text-ink-100" : "text-ink-300"}`}>{c.subject}</div>
                </li>
              </Fragment>
            ))}
          </ol>
        )}
      </div>

      {diff ? (
        <DiffView
          key={`${diff.staged}-${diff.change.path}`}
          workspaceRoot={workspaceRoot}
          repoRoot={status.root}
          target={diff}
          onOpenFile={onOpenFile}
          onClose={onCloseDiff}
          onError={onError}
        />
      ) : (
        <p className="flex flex-1 items-center justify-center px-8 text-center text-body-md text-ink-500">
          Choisissez un fichier modifié à gauche pour afficher son diff.
        </p>
      )}
    </main>
  );
}
