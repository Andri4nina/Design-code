import { useEffect, type ReactNode } from "react";
import { Compass, Sparkles, X } from "lucide-react";

import { Button } from "../../shell/ui";
import { LogoMark } from "../../shell/logo-mark";
import { markSeen, TOUR, tour, useTourStep, WHATS_NEW } from "./tour";

/**
 * Élément de l'interface présenté par la visite guidée : mis en avant au-dessus du voile,
 * avec la bulle d'explication à côté (positionnée en CSS, sans calcul de coordonnées).
 */
export function TourSpot({
  id,
  side = "right",
  children,
  className,
}: {
  id: string;
  side?: "right" | "rightEnd" | "bottom" | "top";
  children: ReactNode;
  className?: string;
}) {
  const step = useTourStep();
  const index = TOUR.findIndex((s) => s.target === id);
  const active = step !== null && step === index;
  const place = {
    right: "left-full top-1/2 ml-gutter-md -translate-y-1/2",
    rightEnd: "left-full bottom-0 ml-gutter-md",
    bottom: "right-0 top-full mt-gutter-md",
    top: "bottom-full left-0 mb-gutter-md",
  }[side];

  return (
    <div
      className={`relative ${active ? "z-50 rounded-md ring-2 ring-signal-400 ring-offset-2 ring-offset-ink-950" : ""} ${className ?? ""}`}
    >
      {children}
      {active && (
        <div
          role="dialog"
          aria-label={`Visite guidée : ${TOUR[index].title}`}
          className={`absolute ${place} z-50 w-80 rounded-md border border-ink-600 bg-ink-850 p-gutter-md text-left shadow-2xl shadow-black/60`}
        >
          <p className="font-mono text-code-sm text-ink-500">
            {index + 1} / {TOUR.length}
          </p>
          <p className="mt-gutter-xs font-display text-title-sm text-ink-100">{TOUR[index].title}</p>
          <p className="mt-gutter-xs text-body-sm whitespace-normal text-ink-300">{TOUR[index].text}</p>
          <div className="mt-gutter-md flex items-center justify-between gap-gutter-sm">
            <button type="button" onClick={() => tour.stop()} className="text-label-sm text-ink-500 hover:text-ink-100">
              Passer la visite
            </button>
            <span className="flex gap-gutter-xs">
              {index > 0 && (
                <Button variant="ghost" onClick={() => tour.previous()}>
                  Précédent
                </Button>
              )}
              <Button variant="primary" onClick={() => tour.next()}>
                {index + 1 === TOUR.length ? "Terminer" : "Suivant"}
              </Button>
            </span>
          </div>
        </div>
      )}
    </div>
  );
}

/** Voile sombre pendant la visite (Échap pour quitter, flèches pour naviguer). */
export function TourBackdrop() {
  const step = useTourStep();
  useEffect(() => {
    if (step === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") tour.stop();
      else if (e.key === "ArrowRight") tour.next();
      else if (e.key === "ArrowLeft") tour.previous();
      else return;
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [step]);
  if (step === null) return null;
  return <div aria-hidden className="fixed inset-0 z-40 bg-ink-950/70" />;
}

export function Dialog({ label, onClose, children }: { label: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={label}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-gutter-xl"
    >
      <div className="relative flex max-h-full w-full max-w-xl flex-col overflow-hidden rounded-lg border border-ink-700 bg-ink-900 shadow-2xl shadow-black/50">
        <button
          type="button"
          onClick={onClose}
          aria-label="Fermer"
          className="absolute top-gutter-sm right-gutter-sm rounded p-1 text-ink-300 hover:bg-ink-800 hover:text-ink-100"
        >
          <X className="size-4" aria-hidden />
        </button>
        {children}
      </div>
    </div>
  );
}

/** Premier lancement : nouveau venu (visite guidée) ou habitué (nouveautés). */
export function WelcomeDialog({ onClose, onWhatsNew }: { onClose: () => void; onWhatsNew: () => void }) {
  const close = () => {
    markSeen(true);
    onClose();
  };
  return (
    <Dialog label="Bienvenue dans Design Code" onClose={close}>
      <div className="flex flex-col gap-gutter-lg p-gutter-xl">
        <div className="flex items-center gap-gutter-sm">
          <LogoMark className="size-8" />
          <div>
            <h2 className="font-display text-lg font-semibold tracking-tight">Bienvenue dans Design Code</h2>
            <p className="text-body-sm text-ink-500">Version {__APP_VERSION__}</p>
          </div>
        </div>
        <p className="text-body-md text-ink-300">Comment voulez-vous commencer ?</p>
        <div className="grid gap-gutter-sm sm:grid-cols-2">
          <button
            type="button"
            onClick={() => {
              markSeen(false);
              onClose();
              tour.start();
            }}
            className="flex flex-col gap-gutter-xs rounded-md border border-signal-400/50 bg-signal-400/5 p-gutter-md text-left transition-colors hover:bg-signal-400/10"
          >
            <Compass className="size-5 text-signal-400" aria-hidden />
            <span className="text-label-md text-ink-100">Je découvre Design Code</span>
            <span className="text-body-sm text-ink-300">Visite guidée de l&apos;interface en 1 minute, pas à pas.</span>
          </button>
          <button
            type="button"
            onClick={() => {
              markSeen(true);
              onWhatsNew();
            }}
            className="flex flex-col gap-gutter-xs rounded-md border border-ink-700 p-gutter-md text-left transition-colors hover:border-ink-500 hover:bg-ink-850"
          >
            <Sparkles className="size-5 text-signal-400" aria-hidden />
            <span className="text-label-md text-ink-100">Je connais déjà</span>
            <span className="text-body-sm text-ink-300">Voir ce qui a changé dans cette version.</span>
          </button>
        </div>
        <p className="text-body-sm text-ink-500">
          Visite guidée, nouveautés et raccourcis restent disponibles dans le menu Aide (?) en bas du rail.
        </p>
      </div>
    </Dialog>
  );
}

/** Nouveautés des dernières versions. */
export function WhatsNewDialog({ onClose }: { onClose: () => void }) {
  const close = () => {
    markSeen(true);
    onClose();
  };
  return (
    <Dialog label="Nouveautés" onClose={close}>
      <div className="flex min-h-0 flex-col">
        <div className="border-b border-ink-800 px-gutter-xl py-gutter-lg">
          <h2 className="font-display text-lg font-semibold tracking-tight">Nouveautés</h2>
          <p className="text-body-sm text-ink-500">Ce qui a changé dans Design Code</p>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-gutter-xl py-gutter-md">
          {WHATS_NEW.map((v) => (
            <section key={v.version} className="mb-gutter-lg">
              <h3 className="font-mono text-code-sm text-signal-400">v{v.version}</h3>
              <ul className="mt-gutter-sm flex flex-col gap-gutter-sm">
                {v.items.map((it) => (
                  <li key={it.title} className="border-l-2 border-ink-700 pl-gutter-sm">
                    <p className="text-label-md text-ink-100">{it.title}</p>
                    <p className="text-body-sm text-ink-300">{it.text}</p>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
        <div className="flex justify-end gap-gutter-xs border-t border-ink-800 px-gutter-xl py-gutter-md">
          <Button
            variant="ghost"
            onClick={() => {
              close();
              tour.start();
            }}
          >
            Visite guidée
          </Button>
          <Button variant="primary" onClick={close}>
            C&apos;est parti
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
