import { useEffect, useState } from "react";

import { openFolder, openFolderDialog } from "../app/actions";
import { errorMessage, ipc, type Workspace } from "../ipc";
import { Button, Logo, Tag } from "./ui";

/** Écran sans dossier ouvert : ouvrir un dossier ou reprendre un dossier récent. */
export function Welcome({ notice }: { notice?: string }) {
  const [recent, setRecent] = useState<Workspace[] | null>(null);
  const [error, setError] = useState<string | null>(notice ?? null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    ipc
      .workspaceRecent(12)
      .then(setRecent)
      .catch((e: unknown) => {
        setRecent([]);
        setError(errorMessage(e));
      });
  }, []);

  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex h-screen flex-col items-center justify-center bg-ink-950 px-6 text-ink-100">
      <div className="flex w-full max-w-xl flex-col gap-8">
        <div className="flex flex-col gap-3">
          <Logo />
          <h1 className="text-2xl font-semibold tracking-tight">Ouvrir un projet</h1>
        </div>

        {error && (
          <p role="alert" className="rounded-md border border-flare-400/50 bg-flare-400/10 px-3 py-2 text-sm text-flare-400">
            {error}
          </p>
        )}

        <div>
          <Button variant="primary" disabled={busy} onClick={() => run(openFolderDialog)}>
            Ouvrir un dossier…
          </Button>
        </div>

        <section className="flex flex-col gap-2">
          <h2 className="font-mono text-[11px] tracking-[0.2em] text-ink-500">RÉCENTS</h2>
          {recent === null ? (
            <p className="text-sm text-ink-500">Chargement…</p>
          ) : recent.length === 0 ? (
            <p className="text-sm text-ink-500">Aucun dossier ouvert pour l&apos;instant.</p>
          ) : (
            <ul className="flex flex-col divide-y divide-ink-800 rounded-md border border-ink-800">
              {recent.map((w) => (
                <li key={w.id}>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => run(() => openFolder(w.path))}
                    className="flex w-full items-center justify-between gap-4 px-3 py-2 text-left transition-colors hover:bg-ink-900 disabled:opacity-50"
                  >
                    <span className="flex min-w-0 flex-col">
                      <span className="truncate text-sm text-ink-100">{w.name}</span>
                      <span className="truncate font-mono text-[11px] text-ink-500">{w.path}</span>
                    </span>
                    {w.trusted ? <Tag tone="ok">approuvé</Tag> : <Tag tone="info">restreint</Tag>}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
