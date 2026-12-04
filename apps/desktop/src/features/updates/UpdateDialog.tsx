import { useEffect } from "react";
import { CircleCheck, Download, ShieldCheck, TriangleAlert } from "lucide-react";

import { Button } from "../../shell/ui";
import { Dialog } from "../onboarding/Onboarding";
import { updates, useUpdates, useUpdatesHeld } from "./updates";

function mo(bytes: number) {
  return `${(bytes / 1024 / 1024).toFixed(1)} Mo`;
}

/** Fenêtre « nouvelle version » : monte la vérification automatique et affiche son résultat. */
export function UpdateDialog() {
  const state = useUpdates();
  const held = useUpdatesHeld();
  useEffect(() => updates.schedule(), []);

  if (state.kind === "idle" || held) return null;
  const close = () => updates.close();

  if (state.kind === "checking" || state.kind === "upToDate" || state.kind === "error") {
    return (
      <Dialog label="Mises à jour" onClose={close}>
        <div className="flex flex-col gap-gutter-md p-gutter-xl">
          <h2 className="font-display text-lg font-semibold tracking-tight text-ink-100">Mises à jour</h2>
          {state.kind === "checking" && <p className="text-body-md text-ink-300">Recherche d&apos;une nouvelle version…</p>}
          {state.kind === "upToDate" && (
            <p className="flex items-center gap-gutter-xs text-body-md text-ink-300">
              <CircleCheck className="size-4 text-signal-400" aria-hidden />
              Design Code est à jour (version {__APP_VERSION__}).
            </p>
          )}
          {state.kind === "error" && (
            <p className="flex items-start gap-gutter-xs text-body-md text-ink-300">
              <TriangleAlert className="mt-0.5 size-4 shrink-0 text-flare-400" aria-hidden />
              <span>Impossible de vérifier les mises à jour : {state.message}</span>
            </p>
          )}
          <div className="flex justify-end">
            <Button variant="secondary" onClick={close}>
              Fermer
            </Button>
          </div>
        </div>
      </Dialog>
    );
  }

  const { info } = state;
  const installing = state.kind === "installing";
  return (
    <Dialog label="Nouvelle version disponible" onClose={close}>
      <div className="flex flex-col gap-gutter-md p-gutter-xl">
        <div className="flex items-center gap-gutter-sm">
          <Download className="size-6 text-signal-400" aria-hidden />
          <div>
            <h2 className="font-display text-lg font-semibold tracking-tight text-ink-100">Design Code {info.version} est disponible</h2>
            <p className="text-body-sm text-ink-500">Version installée : {info.current}</p>
          </div>
        </div>
        {info.notes && <p className="text-body-md whitespace-pre-line text-ink-300">{info.notes}</p>}
        <p className="flex items-start gap-gutter-xs text-body-sm text-ink-500">
          <ShieldCheck className="mt-0.5 size-4 shrink-0 text-signal-400" aria-hidden />
          <span>
            L&apos;installeur est signé : sa signature est vérifiée avant l&apos;installation. Design Code redémarre
            ensuite et affiche les nouveautés.
          </span>
        </p>

        {state.kind === "available" && state.problem && (
          <p role="alert" className="flex items-start gap-gutter-xs text-body-sm text-flare-400">
            <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
            <span>{state.problem}</span>
          </p>
        )}

        {installing && (
          <div className="flex flex-col gap-gutter-xs">
            <progress
              aria-label="Téléchargement de la mise à jour"
              value={state.total ? state.received : undefined}
              max={state.total ?? undefined}
              className="h-1.5 w-full overflow-hidden rounded-full [&::-webkit-progress-bar]:bg-ink-800 [&::-webkit-progress-value]:bg-signal-400"
            />
            <p className="text-body-sm text-ink-500">
              {state.verified
                ? "Signature vérifiée, installation en cours… l'application va redémarrer."
                : `Téléchargement… ${mo(state.received)}${state.total ? ` / ${mo(state.total)}` : ""}`}
            </p>
          </div>
        )}

        <div className="flex justify-end gap-gutter-xs">
          <Button variant="ghost" onClick={close} disabled={installing}>
            Plus tard
          </Button>
          <Button variant="primary" onClick={() => void updates.install()} disabled={installing}>
            Installer et redémarrer
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
