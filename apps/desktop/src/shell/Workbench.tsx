import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import type * as monaco from "monaco-editor";

import { closeFolder, openFolderDialog, setTrust } from "../app/actions";
import { setupEditor, type EditorSession } from "../editor/setup";
import { TabsController } from "../editor/tabs";
import { EditorArea } from "../features/editor/EditorArea";
import { Explorer } from "../features/explorer/Explorer";
import { ExtensionsPanel } from "../features/extensions/ExtensionsPanel";
import { errorMessage, type ExtHostInfo, type Workspace } from "../ipc";
import { Button, Logo, Tag } from "./ui";

/** Interface principale d'un dossier ouvert. */
export function Workbench({ workspace, extHost }: { workspace: Workspace; extHost: ExtHostInfo & { workspace: string } }) {
  const [session, setSession] = useState<EditorSession | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tabs] = useState(() => new TabsController());
  const { active } = useSyncExternalStore(tabs.subscribe, tabs.getSnapshot);

  useEffect(() => {
    setupEditor({
      port: extHost.port,
      token: extHost.token,
      workspacePath: extHost.workspace,
      trusted: workspace.trusted,
    })
      .then(setSession)
      .catch((e: unknown) => setError(errorMessage(e)));
  }, [extHost, workspace.trusted]);

  const onError = useCallback((message: string) => setError(message), []);
  const run = (action: () => Promise<unknown>) => void action().catch((e: unknown) => setError(errorMessage(e)));
  const openFile = (uri: monaco.Uri) => run(() => tabs.open(uri));

  return (
    <div className="flex h-screen flex-col bg-ink-950 text-ink-100">
      <header className="flex h-11 shrink-0 items-center justify-between gap-4 border-b border-ink-800 px-4">
        <div className="flex min-w-0 items-center gap-3">
          <Logo />
          <span className="truncate text-sm text-ink-300" title={workspace.path}>
            {workspace.name}
          </span>
          {workspace.trusted ? <Tag tone="ok">approuvé</Tag> : <Tag tone="warn">mode restreint</Tag>}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {session ? (
            <Tag tone="ok" title="Extension Host Node (serveur VSCodium)">
              extension host · {session.authority}
            </Tag>
          ) : (
            !error && <Tag tone="info">connexion…</Tag>
          )}
          <Button onClick={() => run(openFolderDialog)}>Ouvrir…</Button>
          <Button onClick={() => run(closeFolder)}>Fermer le dossier</Button>
        </div>
      </header>

      {!workspace.trusted && (
        <div className="flex shrink-0 items-center justify-between gap-4 border-b border-flare-400/30 bg-flare-400/10 px-4 py-2 text-xs text-ink-100">
          <p>
            <strong className="font-semibold text-flare-400">Mode restreint.</strong> Les extensions qui ne déclarent pas
            fonctionner sans confiance sont désactivées pour ce dossier. N&apos;approuvez que les dossiers dont vous
            connaissez la provenance.
          </p>
          <Button variant="primary" onClick={() => run(() => setTrust(workspace.id, true))}>
            Faire confiance à ce dossier
          </Button>
        </div>
      )}

      {error && (
        <div role="alert" className="flex shrink-0 items-start justify-between gap-4 border-b border-flare-400/40 bg-flare-400/10 px-4 py-2">
          <pre className="max-h-32 overflow-auto text-xs whitespace-pre-wrap text-flare-400">{error}</pre>
          <button type="button" onClick={() => setError(null)} className="text-xs text-ink-300 hover:text-ink-100">
            Fermer
          </button>
        </div>
      )}

      {session ? (
        <div className="flex min-h-0 flex-1">
          <section className="flex w-64 shrink-0 flex-col border-r border-ink-800">
            <h2 className="flex items-center justify-between border-b border-ink-800 px-4 py-2.5 font-mono text-[11px] tracking-[0.2em] text-ink-500">
              EXPLORATEUR
              {workspace.trusted && (
                <button
                  type="button"
                  onClick={() => run(() => setTrust(workspace.id, false))}
                  className="tracking-normal text-ink-500 hover:text-ink-300"
                  title="Repasser ce dossier en mode restreint"
                >
                  retirer la confiance
                </button>
              )}
            </h2>
            <Explorer root={session.root} activeKey={active} onOpen={openFile} />
          </section>
          <EditorArea tabs={tabs} onError={onError} />
          <ExtensionsPanel />
        </div>
      ) : (
        <div className="flex flex-1 items-center justify-center text-sm text-ink-500">
          {error ? "L'éditeur n'a pas pu démarrer." : "Connexion à l'Extension Host…"}
        </div>
      )}
    </div>
  );
}
