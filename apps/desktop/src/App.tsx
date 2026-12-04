import { useEffect, useState } from "react";

import { errorMessage, ipc, type ExtHostInfo, type Workspace } from "./ipc";
import { Welcome } from "./shell/Welcome";
import { Workbench } from "./shell/Workbench";
import { UpdateDialog } from "./features/updates/UpdateDialog";
import { Logo } from "./shell/ui";

type Boot =
  | { kind: "loading" }
  | { kind: "welcome"; notice?: string }
  | { kind: "workbench"; workspace: Workspace; extHost: ExtHostInfo & { workspace: string } };

/** Démarrage : dossier ouvert → espace de travail ; sinon (ou serveur absent) → écran d'accueil. */
async function boot(): Promise<Boot> {
  const dev = devParams();
  if (dev) return dev;

  const workspace = await ipc.workspaceCurrent();
  if (!workspace) return { kind: "welcome" };
  try {
    const extHost = await ipc.extHostInfo();
    if (!extHost.workspace) return { kind: "welcome" };
    return { kind: "workbench", workspace, extHost: { ...extHost, workspace: extHost.workspace } };
  } catch (e) {
    return {
      kind: "welcome",
      notice: `Impossible d'ouvrir « ${workspace.name} » : l'Extension Host est indisponible (${errorMessage(e)}).`,
    };
  }
}

/** Développement dans un navigateur (hors Tauri) : ?extHostPort=…&extHostToken=…&workspace=/E:/dossier */
function devParams(): Boot | undefined {
  if (!import.meta.env.DEV) return undefined;
  const q = new URLSearchParams(location.search);
  const port = Number(q.get("extHostPort"));
  const token = q.get("extHostToken");
  const path = q.get("workspace");
  if (!port || !token || !path) return undefined;
  return {
    kind: "workbench",
    workspace: { id: "dev", path, name: path.split("/").pop() || path, trusted: true, openedAt: "" },
    extHost: { port, token, workspace: path },
  };
}

export default function App() {
  const [state, setState] = useState<Boot>({ kind: "loading" });

  useEffect(() => {
    boot()
      .then(setState)
      .catch((e: unknown) => setState({ kind: "welcome", notice: errorMessage(e) }));
  }, []);

  if (state.kind === "loading") {
    return (
      <div className="flex h-screen items-center justify-center bg-ink-950">
        <Logo />
      </div>
    );
  }
  return (
    <>
      {state.kind === "welcome" ? (
        <Welcome notice={state.notice} />
      ) : (
        <Workbench workspace={state.workspace} extHost={state.extHost} />
      )}
      <UpdateDialog />
    </>
  );
}
