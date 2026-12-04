import { useCallback, useEffect, useId, useState } from "react";
import { ExternalLink, KeyRound, Laptop, RefreshCw, Unlock, X } from "lucide-react";

import { openExternal } from "../../app/actions";
import { errorMessage, ipc, type AiModel, type AiProvider } from "../../ipc";
import { Button, SectionLabel, Tag } from "../../shell/ui";
import { AI_TASKS, aiSettings, useAiSettings } from "./settings";

/** Liste des fournisseurs (avec l'état des clés), rechargeable. */
export function useProviders() {
  const [providers, setProviders] = useState<AiProvider[]>([]);
  const reload = useCallback(() => {
    ipc.aiProviders().then(setProviders, () => setProviders([]));
  }, []);
  useEffect(reload, [reload]);
  return { providers, reload };
}

const modelCache = new Map<string, AiModel[]>();

/** Modèles d'un fournisseur (mis en cache pour la session). */
export function useModels(provider: string) {
  const [models, setModels] = useState<AiModel[]>(() => modelCache.get(provider) ?? []);
  const [state, setState] = useState<{ busy: boolean; error: string | null }>({ busy: false, error: null });
  const load = useCallback(
    (force = false) => {
      if (!force && modelCache.has(provider)) {
        setModels(modelCache.get(provider)!);
        setState({ busy: false, error: null });
        return;
      }
      setState({ busy: true, error: null });
      ipc.aiModels(provider).then(
        (list) => {
          modelCache.set(provider, list);
          setModels(list);
          setState({ busy: false, error: null });
        },
        (e: unknown) => {
          setModels([]);
          setState({ busy: false, error: errorMessage(e) });
        },
      );
    },
    [provider],
  );
  useEffect(() => load(), [load]);
  return { models, ...state, reload: () => load(true) };
}

export function AccessTag({ provider }: { provider: AiProvider }) {
  if (provider.access === "open") return <Tag tone="ok">sans clé</Tag>;
  if (provider.access === "local") return <Tag tone="ok">local</Tag>;
  return provider.hasKey ? <Tag tone="ok">clé enregistrée</Tag> : <Tag tone="info">clé API</Tag>;
}

/** Fournisseur + modèle d'une tâche. */
function TaskRow({ task, providers }: { task: (typeof AI_TASKS)[number]; providers: AiProvider[] }) {
  const settings = useAiSettings();
  const current = settings.tasks[task.id];
  const { models, busy, error, reload } = useModels(current.provider);
  const listId = useId();
  const provider = providers.find((p) => p.id === current.provider);

  return (
    <li className="grid grid-cols-[10rem_1fr] gap-gutter-md border-b border-ink-800 py-gutter-sm last:border-b-0">
      <div>
        <p className="text-label-md text-ink-100">{task.label}</p>
        <p className="text-body-sm text-ink-500">{task.description}</p>
      </div>
      <div className="flex min-w-0 flex-col gap-gutter-xs">
        <div className="flex gap-gutter-xs">
          <select
            aria-label={`Fournisseur — ${task.label}`}
            value={current.provider}
            onChange={(e) => {
              const p = providers.find((x) => x.id === e.target.value);
              aiSettings.setTask(task.id, { provider: e.target.value, model: p?.defaultModel ?? "" });
            }}
            className="w-44 shrink-0 rounded border border-ink-700 bg-ink-950 px-gutter-xs py-1 text-body-sm text-ink-100"
          >
            {providers.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
                {p.access === "key" && !p.hasKey ? " (clé manquante)" : ""}
              </option>
            ))}
          </select>
          <input
            aria-label={`Modèle — ${task.label}`}
            list={listId}
            value={current.model}
            placeholder={busy ? "Chargement des modèles…" : "Nom du modèle"}
            onChange={(e) => aiSettings.setTask(task.id, { ...current, model: e.target.value })}
            className="min-w-0 flex-1 rounded border border-ink-700 bg-ink-950 px-gutter-xs py-1 font-mono text-code-sm text-ink-100"
          />
          <datalist id={listId}>
            {models.map((m) => (
              <option key={m.id} value={m.id}>
                {m.free ? `gratuit · ${m.name}` : m.name}
              </option>
            ))}
          </datalist>
          <button
            type="button"
            onClick={reload}
            aria-label="Recharger la liste des modèles"
            title="Recharger la liste des modèles"
            className="inline-flex size-7 shrink-0 items-center justify-center rounded text-ink-300 hover:bg-ink-800 hover:text-ink-100"
          >
            <RefreshCw className={`size-3.5 ${busy ? "animate-spin" : ""}`} aria-hidden />
          </button>
        </div>
        {error ? (
          <p className="text-body-sm text-flare-400">{error}</p>
        ) : (
          <p className="text-body-sm text-ink-500">
            {models.length > 0
              ? `${models.length} modèle(s) disponible(s)${models.some((m) => m.free) ? `, dont ${models.filter((m) => m.free).length} gratuit(s)` : ""}.`
              : provider?.access === "key" && !provider.hasKey
                ? "Ajoutez la clé de ce fournisseur ci-dessous pour voir ses modèles."
                : ""}
          </p>
        )}
      </div>
    </li>
  );
}

/** Clé (et adresse pour le fournisseur personnalisé) d'un fournisseur. */
function ProviderRow({ provider, onSaved }: { provider: AiProvider; onSaved: () => void }) {
  const [key, setKey] = useState("");
  const [url, setUrl] = useState(provider.baseUrl);
  const [state, setState] = useState<{ busy: boolean; error: string | null; saved: boolean }>({ busy: false, error: null, saved: false });
  const custom = provider.id === "custom";

  const save = async (clear: boolean) => {
    setState({ busy: true, error: null, saved: false });
    try {
      await ipc.aiSetKey(provider.id, clear ? null : key || null, custom ? (clear ? null : url) : null);
      modelCache.delete(provider.id);
      setKey("");
      setState({ busy: false, error: null, saved: !clear });
      onSaved();
    } catch (e) {
      setState({ busy: false, error: errorMessage(e), saved: false });
    }
  };

  const Icon = provider.access === "local" ? Laptop : provider.access === "open" ? Unlock : KeyRound;
  return (
    <li className="flex flex-col gap-gutter-xs border-b border-ink-800 py-gutter-sm last:border-b-0">
      <div className="flex items-center justify-between gap-gutter-md">
        <span className="flex min-w-0 items-center gap-gutter-sm">
          <Icon className="size-4 shrink-0 text-ink-300" aria-hidden />
          <span className="truncate text-label-md text-ink-100">{provider.name}</span>
          <AccessTag provider={provider} />
        </span>
        {provider.helpUrl && (
          <button
            type="button"
            onClick={() => void openExternal(provider.helpUrl!)}
            className="inline-flex shrink-0 items-center gap-1 text-label-sm text-ink-300 hover:text-signal-400"
          >
            {provider.access === "local" ? "Installer" : provider.access === "key" ? "Obtenir une clé" : "Site"}
            <ExternalLink className="size-3" aria-hidden />
          </button>
        )}
      </div>
      <p className="text-body-sm text-ink-500">
        {provider.free ?? "Payant (selon l'usage)"}
        {provider.access === "local" && " — rien ne quitte l'ordinateur."}
        {provider.access === "open" && " — vos messages et extraits de code sont envoyés à ce service."}
      </p>
      {(provider.access === "key" || custom) && (
        <div className="flex flex-wrap gap-gutter-xs">
          {custom && (
            <input
              aria-label="Adresse de l'API compatible OpenAI"
              value={url}
              placeholder="https://…/v1"
              onChange={(e) => setUrl(e.target.value)}
              className="min-w-56 flex-1 rounded border border-ink-700 bg-ink-950 px-gutter-xs py-1 font-mono text-code-sm text-ink-100"
            />
          )}
          <input
            type="password"
            autoComplete="off"
            aria-label={`Clé API ${provider.name}`}
            value={key}
            placeholder={
              provider.hasKey ? "•••••••• (enregistrée — saisir pour remplacer)" : custom ? "Clé API (facultative en local)" : "Clé API"
            }
            onChange={(e) => setKey(e.target.value)}
            className="min-w-56 flex-1 rounded border border-ink-700 bg-ink-950 px-gutter-xs py-1 font-mono text-code-sm text-ink-100"
          />
          <Button
            variant="primary"
            disabled={state.busy || (!key && !(custom && url !== provider.baseUrl))}
            onClick={() => void save(false)}
          >
            Enregistrer
          </Button>
          {(provider.hasKey || (custom && provider.baseUrl)) && (
            <Button variant="ghost" disabled={state.busy} onClick={() => void save(true)}>
              Effacer
            </Button>
          )}
        </div>
      )}
      {state.error && <p className="text-body-sm text-flare-400">{state.error}</p>}
      {state.saved && <p className="text-body-sm text-signal-400">Enregistrée dans le trousseau du système.</p>}
    </li>
  );
}

/** Réglages de l'IA : modèle par tâche, fournisseurs et clés. */
export function AiSettingsDialog({ onClose }: { onClose: () => void }) {
  const { providers, reload } = useProviders();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const groups: { title: string; hint: string; list: AiProvider[] }[] = [
    { title: "Prêts à l'emploi", hint: "Sans clé ni compte", list: providers.filter((p) => p.access !== "key") },
    {
      title: "Gratuits avec une clé",
      hint: "Créez un compte gratuit chez le fournisseur",
      list: providers.filter((p) => p.access === "key" && p.free),
    },
    { title: "Avec votre clé", hint: "Facturation par le fournisseur", list: providers.filter((p) => p.access === "key" && !p.free) },
  ];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Réglages de l'IA"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-gutter-xl"
    >
      <div className="flex max-h-full w-full max-w-3xl flex-col overflow-hidden rounded-lg border border-ink-700 bg-ink-900 shadow-2xl shadow-black/50">
        <header className="flex h-12 shrink-0 items-center justify-between border-b border-ink-800 px-gutter-lg">
          <h2 className="font-display text-title-sm">Modèles d&apos;IA</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer"
            className="rounded p-1 text-ink-300 hover:bg-ink-800 hover:text-ink-100"
          >
            <X className="size-4" aria-hidden />
          </button>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto px-gutter-lg py-gutter-md">
          <section aria-label="Modèle par tâche">
            <SectionLabel>Un modèle par tâche</SectionLabel>
            <p className="mt-gutter-xs text-body-sm text-ink-500">
              Choisissez un modèle rapide pour les petites tâches et un modèle plus capable pour l&apos;agent. Les modèles marqués « gratuit
              » ne coûtent rien chez leur fournisseur.
            </p>
            <ul className="mt-gutter-xs">
              {AI_TASKS.map((t) => (
                <TaskRow key={t.id} task={t} providers={providers} />
              ))}
            </ul>
          </section>

          {groups.map((g) => (
            <section key={g.title} aria-label={g.title} className="mt-gutter-lg">
              <div className="flex items-baseline gap-gutter-sm">
                <SectionLabel>{g.title}</SectionLabel>
                <span className="text-body-sm text-ink-500">{g.hint}</span>
              </div>
              <ul>
                {g.list.map((p) => (
                  <ProviderRow key={p.id} provider={p} onSaved={reload} />
                ))}
              </ul>
            </section>
          ))}
          <p className="mt-gutter-lg text-body-sm text-ink-500">
            Les clés sont rangées dans le trousseau du système (Gestionnaire d&apos;identification Windows, Trousseau macOS, Secret Service
            sous Linux). Elles ne sont jamais affichées ni enregistrées dans le projet.
          </p>
        </div>
      </div>
    </div>
  );
}
