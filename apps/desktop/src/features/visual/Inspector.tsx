import * as monaco from "monaco-editor";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";

import type { OpenOptions } from "../../editor/tabs";
import { errorMessage } from "../../ipc";
import { Button, Tag } from "../../shell/ui";
import { readElement, writeClasses, type ElementInfo } from "./source";
import { choose, diff, FONT_WEIGHTS, RADII, spacingValue, stepSpacing, TEXT_SIZES, tokenize } from "./tailwind";

/** Élément sélectionné dans la page d'aperçu (décrit par le script injecté). */
export type PickedElement = { loc: string; tag: string; className: string; text: string; instances: number };

type Applied = { info: ElementInfo; before: string };

/**
 * Inspecteur de l'éditeur visuel : classes Tailwind de l'élément sélectionné, réglages rapides,
 * aperçu temporaire dans la page, puis écriture dans le code après validation du diff.
 */
export function Inspector({
  root,
  element,
  onPreview,
  onClose,
  onOpen,
  onError,
}: {
  root: monaco.Uri;
  element: PickedElement;
  /** Classes à afficher temporairement dans la page (`null` : rétablir). */
  onPreview: (className: string | null) => void;
  onClose: () => void;
  onOpen: (uri: monaco.Uri, options?: OpenOptions) => void;
  onError: (message: string) => void;
}) {
  const [info, setInfo] = useState<ElementInfo | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [draft, setDraft] = useState<string[] | null>(null);
  const [adding, setAdding] = useState("");
  const [busy, setBusy] = useState(false);
  const [last, setLast] = useState<Applied | null>(null);

  const load = useCallback(async () => {
    try {
      setInfo(await readElement(root, element.loc));
      setProblem(null);
    } catch (e) {
      setInfo(null);
      setProblem(errorMessage(e));
    }
  }, [root, element.loc]);

  // Nouvel élément, ou classes changées dans la page (code modifié, rechargement à chaud).
  useEffect(() => {
    setDraft(null);
    void load();
  }, [load, element.className]);

  const classes = info?.source.classes;
  const base = classes?.kind === "static" ? tokenize(classes.value) : [];
  const editable = classes !== undefined && classes.kind !== "dynamic";
  const tokens = draft ?? base;
  const changes = diff(base, tokens);
  const changed = draft !== null && (changes.added.length > 0 || changes.removed.length > 0 || changes.reordered);

  // Clics rapprochés : chaque réglage part de la dernière liste, pas de celle du dernier rendu.
  const latest = useRef(tokens);
  latest.current = tokens;
  const update = (next: string[] | ((current: string[]) => string[])) => {
    const value = typeof next === "function" ? next(latest.current) : next;
    latest.current = value;
    setDraft(value);
    onPreview(value.join(" "));
  };
  const cancel = () => {
    setDraft(null);
    onPreview(null);
  };
  const write = async (target: ElementInfo, value: string, before: string) => {
    setBusy(true);
    try {
      if (await writeClasses(target, value)) setLast({ info: target, before });
      setDraft(null);
      onPreview(null);
      await load();
    } catch (e) {
      onError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  const addTokens = () => {
    const extra = tokenize(adding).filter((t) => !tokens.includes(t));
    if (extra.length > 0) update([...tokens, ...extra]);
    setAdding("");
  };
  const open = () =>
    info && onOpen(info.uri, { selection: { startLineNumber: info.target.line, startColumn: info.target.column } });

  return (
    <aside aria-label="Inspecteur" className="flex w-80 shrink-0 flex-col border-l border-ink-800 bg-ink-900 text-body-sm">
      <div className="flex items-center gap-2 border-b border-ink-800 px-3 py-2">
        <span className="font-mono text-signal-400">&lt;{element.tag}&gt;</span>
        {element.instances > 1 && (
          <Tag tone="warn" title="Élément produit par une boucle : la modification s'applique au modèle, donc à toutes les occurrences.">
            ×{element.instances}
          </Tag>
        )}
        <button type="button" onClick={onClose} title="Fermer l'inspecteur" className="ml-auto px-1 text-ink-500 hover:text-ink-100">
          ×
        </button>
      </div>

      <div className="min-h-0 flex-1 space-y-4 overflow-auto px-3 py-3">
        {info && (
          <button type="button" onClick={open} className="block max-w-full truncate font-mono text-[11px] text-ink-300 hover:text-ink-100" title="Ouvrir dans l'éditeur">
            {info.target.relative}:{info.target.line}
          </button>
        )}
        {element.text && <p className="line-clamp-2 text-ink-500">« {element.text} »</p>}
        {element.instances > 1 && (
          <p className="text-flare-400">
            Élément répété {element.instances} fois (boucle) : la modification s&apos;applique à toutes les occurrences.
          </p>
        )}
        {problem && <p className="text-flare-400">{problem}</p>}

        {classes?.kind === "dynamic" && (
          <div className="space-y-2">
            <p className="text-ink-300">Classes calculées par une expression : l&apos;éditeur visuel ne la réécrit pas, modifiez-la dans le code.</p>
            <pre className="overflow-auto rounded border border-ink-800 bg-ink-900 p-2 font-mono text-[11px] whitespace-pre-wrap text-ink-300">
              {classes.expression}
            </pre>
            <Button onClick={open}>Ouvrir dans l&apos;éditeur</Button>
          </div>
        )}

        {editable && (
          <>
            <Section title="Espacement">
              {(["p", "px", "py", "m", "mx", "my", "gap"] as const).map((prefix) => (
                <Stepper
                  key={prefix}
                  label={prefix}
                  value={spacingValue(tokens, prefix)}
                  onStep={(dir) => update((t) => stepSpacing(t, prefix, dir))}
                />
              ))}
            </Section>
            <Section title="Texte et forme">
              <Choice label="Taille" options={TEXT_SIZES} tokens={tokens} onChange={(v) => update((t) => choose(t, TEXT_SIZES, v))} />
              <Choice label="Graisse" options={FONT_WEIGHTS} tokens={tokens} onChange={(v) => update((t) => choose(t, FONT_WEIGHTS, v))} />
              <Choice label="Arrondi" options={RADII} tokens={tokens} onChange={(v) => update((t) => choose(t, RADII, v))} />
            </Section>
            <Section title="Classes">
              <div className="flex flex-wrap gap-1">
                {tokens.length === 0 && <span className="text-ink-500">Aucune classe.</span>}
                {tokens.map((t) => (
                  <span
                    key={t}
                    className={`flex items-center gap-1 rounded border px-1.5 py-0.5 font-mono text-[11px] ${
                      changes.added.includes(t) ? "border-signal-400/50 text-signal-400" : "border-ink-700 text-ink-300"
                    }`}
                  >
                    {t}
                    <button type="button" onClick={() => update(tokens.filter((x) => x !== t))} title={`Retirer ${t}`} className="text-ink-500 hover:text-flare-400">
                      ×
                    </button>
                  </span>
                ))}
              </div>
              <input
                value={adding}
                onChange={(e) => setAdding(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") addTokens();
                }}
                placeholder="Ajouter des classes (Entrée)"
                aria-label="Ajouter des classes"
                className="mt-2 w-full rounded border border-ink-700 bg-ink-900 px-2 py-1 font-mono text-[11px] text-ink-100 outline-none placeholder:text-ink-500 focus:border-ink-500"
              />
            </Section>
          </>
        )}
      </div>

      {editable && info && (
        <div className="space-y-2 border-t border-ink-800 px-3 py-3">
          {changed ? (
            <>
              <p className="text-ink-300">
                Modification de <span className="font-mono">{info.target.relative}:{info.target.line}</span>
              </p>
              <div className="flex flex-wrap gap-1 font-mono text-[11px]">
                {changes.removed.map((t) => (
                  <span key={`-${t}`} className="text-flare-400 line-through">−{t}</span>
                ))}
                {changes.added.map((t) => (
                  <span key={`+${t}`} className="text-signal-400">+{t}</span>
                ))}
                {changes.added.length === 0 && changes.removed.length === 0 && <span className="text-ink-500">ordre des classes</span>}
              </div>
              <div className="flex gap-2">
                <Button variant="primary" disabled={busy} onClick={() => void write(info, tokens.join(" "), base.join(" "))}>
                  Écrire dans le code
                </Button>
                <Button disabled={busy} onClick={cancel}>
                  Annuler
                </Button>
              </div>
              <p className="text-[11px] text-ink-500">
                Aperçu immédiat pour les classes déjà utilisées dans le projet ; les autres s&apos;affichent après l&apos;écriture.
              </p>
            </>
          ) : (
            <p className="text-ink-500">Modifiez les classes : le diff s&apos;affiche ici avant toute écriture.</p>
          )}
          {last && !changed && (
            <Button disabled={busy} onClick={() => void write(last.info, last.before, "").then(() => setLast(null))}>
              Annuler la dernière écriture
            </Button>
          )}
        </div>
      )}
    </aside>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-1.5">
      <h3 className="text-[10px] font-medium tracking-wider text-ink-500 uppercase">{title}</h3>
      {children}
    </section>
  );
}

function Stepper({ label, value, onStep }: { label: string; value: string | null; onStep: (dir: 1 | -1) => void }) {
  return (
    <div className="flex items-center gap-2">
      <span className="w-10 font-mono text-ink-300">{label}</span>
      <button type="button" onClick={() => onStep(-1)} disabled={value === null} title={`Réduire ${label}`} className="w-6 rounded border border-ink-700 text-ink-300 hover:border-ink-500 disabled:opacity-40">
        −
      </button>
      <span className="w-8 text-center font-mono text-ink-100">{value ?? "—"}</span>
      <button type="button" onClick={() => onStep(1)} title={`Augmenter ${label}`} className="w-6 rounded border border-ink-700 text-ink-300 hover:border-ink-500">
        +
      </button>
    </div>
  );
}

function Choice({ label, options, tokens, onChange }: { label: string; options: string[]; tokens: string[]; onChange: (value: string | null) => void }) {
  const current = tokens.find((t) => options.includes(t)) ?? "";
  return (
    <label className="flex items-center gap-2">
      <span className="w-14 text-ink-300">{label}</span>
      <select
        value={current}
        onChange={(e) => onChange(e.target.value || null)}
        className="flex-1 rounded border border-ink-700 bg-ink-900 px-1.5 py-0.5 font-mono text-[11px] text-ink-100 outline-none focus:border-ink-500"
      >
        <option value="">—</option>
        {options.map((o) => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
      </select>
    </label>
  );
}
