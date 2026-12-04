import { useCallback, useEffect, useRef, useState } from "react";
import type * as monaco from "monaco-editor";

import { errorMessage, ipc, isIpcError, type ScmStatus } from "../../ipc";

export type ScmState = {
  status: ScmStatus | null;
  /** Le dossier n'est pas dans un dépôt Git (ce n'est pas une erreur). */
  notRepo: boolean;
  error: string | null;
  busy: boolean;
  refresh: () => Promise<void>;
  /** Exécute une opération Git puis relit l'état ; l'erreur éventuelle est affichée dans le panneau. */
  act: (op: () => Promise<unknown>) => Promise<boolean>;
};

/** Intervalle de relecture tant que la fenêtre a le focus (modifications faites hors de l'IDE). */
const POLL_MS = 3000;

/** État Git du dossier ouvert, relu régulièrement et après chaque opération. */
export function useScm(trusted: boolean): ScmState {
  const [status, setStatus] = useState<ScmStatus | null>(null);
  const [notRepo, setNotRepo] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);

  const refresh = useCallback(async () => {
    if (!trusted || inFlight.current) return;
    inFlight.current = true;
    try {
      setStatus(await ipc.scmStatus());
      setNotRepo(false);
      setError(null);
    } catch (e) {
      setStatus(null);
      if (isIpcError(e) && e.code === "git.not_repo") setNotRepo(true);
      else setError(errorMessage(e));
    } finally {
      inFlight.current = false;
    }
  }, [trusted]);

  useEffect(() => {
    if (!trusted) return;
    void refresh();
    const timer = setInterval(() => {
      if (document.hasFocus()) void refresh();
    }, POLL_MS);
    const onFocus = () => void refresh();
    window.addEventListener("focus", onFocus);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", onFocus);
    };
  }, [trusted, refresh]);

  const act = useCallback(
    async (op: () => Promise<unknown>) => {
      setBusy(true);
      try {
        await op();
        setError(null);
        return true;
      } catch (e) {
        setError(errorMessage(e));
        return false;
      } finally {
        setBusy(false);
        await refresh();
      }
    },
    [refresh],
  );

  return { status, notRepo, error, busy, refresh, act };
}

/** URI (service de fichiers de l'éditeur) d'un chemin relatif à la racine du dépôt. */
export function repoFileUri(workspaceRoot: monaco.Uri, repoRoot: string, path: string): monaco.Uri {
  const base = repoRoot.startsWith("/") ? repoRoot : `/${repoRoot}`;
  return workspaceRoot.with({ path: `${base.replace(/\/$/, "")}/${path}` });
}
