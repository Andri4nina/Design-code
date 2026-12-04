import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  ArrowUp,
  Bot,
  Brain,
  Check,
  ChevronRight,
  CircleAlert,
  LoaderCircle,
  MessageSquare,
  Settings2,
  Sparkles,
  Square,
  SquarePen,
  TerminalSquare,
  Wrench,
  X,
} from "lucide-react";

import { Button, IconButton, Segmented } from "../../shell/ui";
import { AiSettingsDialog, useProviders } from "./AiSettings";
import { agentBus } from "./bus";
import { Conversation, type ConversationContext, type Item } from "./conversation";
import { DiffPreview } from "./DiffPreview";
import { Markdown } from "./Markdown";
import { aiSettings, useAiSettings, type AiTask } from "./settings";

const SUGGESTIONS: { label: string; prompt: string; task: AiTask }[] = [
  { label: "Explique-moi ce projet", prompt: "Explique-moi ce projet : à quoi il sert, sa structure et comment le lancer.", task: "chat" },
  {
    label: "Relis le fichier ouvert",
    prompt: "Relis le fichier ouvert dans l'éditeur et signale les bugs ou améliorations possibles.",
    task: "chat",
  },
  { label: "Ajoute une fonctionnalité", prompt: "Ajoute au projet : ", task: "agent" },
  {
    label: "Écris des tests",
    prompt: "Écris des tests pour le fichier ouvert dans l'éditeur, avec le framework de test du projet.",
    task: "agent",
  },
];

/** Panneau de discussion avec l'agent de code (à droite, dans toutes les vues). */
export function AgentPanel({ context, visible, onClose }: { context: ConversationContext; visible: boolean; onClose: () => void }) {
  const [conversation, setConversation] = useState(() => new Conversation("agent", context));
  const items = useSyncExternalStore(conversation.subscribe, () => conversation.items);
  const busy = useSyncExternalStore(conversation.subscribe, () => conversation.busy);
  const task = useSyncExternalStore(conversation.subscribe, () => conversation.task);
  const settings = useAiSettings();
  const { providers, reload } = useProviders();
  const [draft, setDraft] = useState("");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const input = useRef<HTMLTextAreaElement>(null);
  const end = useRef<HTMLDivElement>(null);

  const assignment = settings.tasks[task];
  const provider = providers.find((p) => p.id === assignment.provider);
  const needsConsent = provider !== undefined && provider.access !== "local" && !settings.consent[provider.id];
  const missingKey = provider?.access === "key" && !provider.hasKey && provider.id !== "custom";

  useEffect(() => {
    if (visible) input.current?.focus();
  }, [visible]);

  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [items]);

  // Demandes venues d'ailleurs (« Expliquer avec l'IA »…) : nouvelle conversation.
  useEffect(
    () =>
      agentBus.subscribe((request) => {
        if (!request) return;
        conversation.stop();
        const next = new Conversation(request.task, context);
        setConversation(next);
        if (aiSettings.get().consent[aiSettings.get().tasks[request.task].provider] || isLocal(request.task))
          void next.send(request.prompt);
        else setDraft(request.prompt);
      }),
    // `context` est stable (fonctions mémorisées par l'espace de travail).
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [conversation],
  );

  function isLocal(t: AiTask) {
    const p = providers.find((x) => x.id === aiSettings.get().tasks[t].provider);
    return p?.access === "local";
  }

  const send = (text = draft) => {
    if (!text.trim() || busy || needsConsent) return;
    setDraft("");
    void conversation.send(text.trim());
  };

  const reset = () => {
    conversation.stop();
    setConversation(new Conversation(task, context));
    setDraft("");
    input.current?.focus();
  };

  return (
    <aside aria-label="Agent IA" className={visible ? "flex w-[400px] shrink-0 flex-col border-l border-ink-800 bg-ink-900" : "hidden"}>
      <div className="flex h-10 shrink-0 items-center justify-between gap-gutter-sm border-b border-ink-800 px-gutter-md">
        <span className="flex items-center gap-gutter-xs text-label-md">
          <Sparkles className="size-4 text-signal-400" aria-hidden />
          Agent
        </span>
        <div className="flex items-center gap-gutter-xs">
          <Segmented
            label="Mode"
            value={task === "agent" ? "agent" : "chat"}
            options={[
              { value: "agent", label: "Agent", icon: <Bot className="size-3.5" aria-hidden /> },
              { value: "chat", label: "Discussion", icon: <MessageSquare className="size-3.5" aria-hidden /> },
            ]}
            onChange={(v) => conversation.setTask(v)}
          />
          <IconButton label="Nouvelle conversation" onClick={reset}>
            <SquarePen className="size-4" aria-hidden />
          </IconButton>
          <IconButton label="Modèles d'IA et clés API" onClick={() => setSettingsOpen(true)}>
            <Settings2 className="size-4" aria-hidden />
          </IconButton>
          <IconButton label="Fermer le panneau (Ctrl+L)" onClick={onClose}>
            <X className="size-4" aria-hidden />
          </IconButton>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-gutter-md py-gutter-sm">
        {items.length === 0 ? (
          <div className="flex flex-col gap-gutter-md py-gutter-lg">
            <div>
              <p className="font-display text-title-sm">Que voulez-vous faire ?</p>
              <p className="mt-gutter-xs text-body-sm text-ink-300">
                {task === "agent"
                  ? "L'agent lit le projet, propose des modifications et lance des commandes. Rien n'est écrit ni exécuté sans votre accord."
                  : "Posez vos questions sur le code : l'assistant lit le projet mais ne modifie rien."}
              </p>
            </div>
            <ul className="flex flex-col gap-gutter-xs">
              {SUGGESTIONS.map((s) => (
                <li key={s.label}>
                  <button
                    type="button"
                    onClick={() => {
                      conversation.setTask(s.task);
                      if (s.prompt.endsWith(": ")) {
                        setDraft(s.prompt);
                        input.current?.focus();
                      } else send(s.prompt);
                    }}
                    className="flex w-full items-center justify-between gap-gutter-sm rounded border border-ink-800 bg-ink-850 px-gutter-sm py-gutter-xs text-left text-body-sm text-ink-100 transition-colors hover:border-ink-600"
                  >
                    {s.label}
                    <ChevronRight className="size-3.5 text-ink-500" aria-hidden />
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <ol className="flex flex-col gap-gutter-md">
            {items.map((item) => (
              <li key={item.id}>
                <ItemView item={item} onApprove={(ok) => conversation.resolveApproval(item.id, ok)} />
              </li>
            ))}
          </ol>
        )}
        <div ref={end} />
      </div>

      {needsConsent && provider && (
        <div className="shrink-0 border-t border-ink-800 bg-ink-850 px-gutter-md py-gutter-sm text-body-sm">
          <p className="text-ink-300">
            Vos messages et les fichiers lus par l&apos;agent seront envoyés à <strong className="text-ink-100">{provider.name}</strong>
            {provider.access === "open" ? ", un service gratuit sans compte." : "."} Pour que rien ne quitte l&apos;ordinateur, choisissez
            Ollama ou LM Studio.
          </p>
          <div className="mt-gutter-xs flex gap-gutter-xs">
            <Button variant="primary" onClick={() => aiSettings.setConsent(provider.id)}>
              J&apos;ai compris
            </Button>
            <Button variant="ghost" onClick={() => setSettingsOpen(true)}>
              Changer de modèle
            </Button>
          </div>
        </div>
      )}

      <div className="shrink-0 border-t border-ink-800 p-gutter-sm">
        <div className="rounded border border-ink-700 bg-ink-950 focus-within:border-ink-500">
          <textarea
            ref={input}
            value={draft}
            rows={3}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                send();
              }
            }}
            placeholder={
              task === "agent" ? "Demandez une modification… (Entrée pour envoyer)" : "Posez une question… (Entrée pour envoyer)"
            }
            aria-label="Message à l'agent"
            className="block w-full resize-none bg-transparent px-gutter-sm py-gutter-xs text-body-md text-ink-100 placeholder:text-ink-500 focus:outline-none"
          />
          <div className="flex items-center justify-between gap-gutter-sm px-gutter-xs pb-gutter-xs">
            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              title="Changer le modèle de cette tâche"
              className="flex min-w-0 items-center gap-gutter-xs rounded-sm px-gutter-xs py-0.5 font-mono text-code-sm text-ink-500 hover:bg-ink-800 hover:text-ink-100"
            >
              <span className={`size-1.5 shrink-0 rounded-full ${missingKey ? "bg-flare-400" : "bg-signal-400"}`} aria-hidden />
              <span className="truncate">
                {provider?.name ?? assignment.provider} · {assignment.model || "modèle ?"}
              </span>
            </button>
            {busy ? (
              <button
                type="button"
                onClick={() => conversation.stop()}
                aria-label="Arrêter"
                title="Arrêter"
                className="inline-flex size-7 shrink-0 items-center justify-center rounded bg-ink-700 text-ink-100 hover:bg-ink-600"
              >
                <Square className="size-3.5 fill-current" aria-hidden />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => send()}
                disabled={!draft.trim() || needsConsent || !assignment.model}
                aria-label="Envoyer"
                title="Envoyer (Entrée)"
                className="inline-flex size-7 shrink-0 items-center justify-center rounded bg-signal-400 text-ink-950 hover:bg-signal-300 disabled:opacity-40"
              >
                <ArrowUp className="size-4" aria-hidden />
              </button>
            )}
          </div>
        </div>
        {missingKey && (
          <p className="mt-gutter-xs text-body-sm text-flare-400">Clé API manquante pour {provider?.name} : ouvrez les réglages.</p>
        )}
      </div>

      {settingsOpen && (
        <AiSettingsDialog
          onClose={() => {
            setSettingsOpen(false);
            reload();
          }}
        />
      )}
    </aside>
  );
}

function ItemView({ item, onApprove }: { item: Item; onApprove: (ok: boolean) => void }) {
  const [open, setOpen] = useState(false);
  switch (item.kind) {
    case "user":
      return (
        <div className="ml-gutter-xl rounded-md bg-ink-800 px-gutter-sm py-gutter-xs text-body-md whitespace-pre-wrap text-ink-100">
          {item.text}
        </div>
      );
    case "notice":
      return (
        <p className={`flex gap-gutter-xs text-body-sm ${item.tone === "error" ? "text-flare-400" : "text-ink-500"}`}>
          {item.tone === "error" && <CircleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden />}
          <span className="min-w-0 break-words">{item.text}</span>
        </p>
      );
    case "assistant":
      return (
        <div className="flex flex-col gap-gutter-xs">
          {item.reasoning && (
            <details className="text-body-sm text-ink-500">
              <summary className="flex cursor-pointer items-center gap-gutter-xs select-none hover:text-ink-300">
                <Brain className="size-3.5" aria-hidden />
                Raisonnement
              </summary>
              <p className="mt-gutter-xs border-l border-ink-700 pl-gutter-sm whitespace-pre-wrap">{item.reasoning}</p>
            </details>
          )}
          {item.text ? (
            <Markdown text={item.text} />
          ) : (
            item.streaming && (
              <span className="flex items-center gap-gutter-xs text-body-sm text-ink-500">
                <LoaderCircle className="size-3.5 animate-spin" aria-hidden />
                Réflexion…
              </span>
            )
          )}
        </div>
      );
    case "tool": {
      const a = item.approval;
      const Icon = a?.kind === "command" ? TerminalSquare : Wrench;
      return (
        <div className="overflow-hidden rounded border border-ink-800 bg-ink-850">
          <button
            type="button"
            onClick={() => setOpen((o) => !o)}
            aria-expanded={open}
            className="flex w-full items-center gap-gutter-xs px-gutter-sm py-gutter-xs text-left font-mono text-code-sm text-ink-300 hover:text-ink-100"
          >
            {item.status === "running" ? (
              <LoaderCircle className="size-3.5 shrink-0 animate-spin text-ink-500" aria-hidden />
            ) : item.status === "ok" ? (
              <Check className="size-3.5 shrink-0 text-signal-400" aria-hidden />
            ) : (
              <CircleAlert className="size-3.5 shrink-0 text-flare-400" aria-hidden />
            )}
            <Icon className="size-3.5 shrink-0 text-ink-500" aria-hidden />
            <span className="min-w-0 flex-1 truncate">{item.label}</span>
            <ChevronRight className={`size-3.5 shrink-0 transition-transform ${open ? "rotate-90" : ""}`} aria-hidden />
          </button>
          {a?.kind === "write" && (a.state === "pending" || open) && <DiffPreview path={a.path} before={a.before} after={a.after} />}
          {a?.kind === "command" && (a.state === "pending" || open) && (
            <pre className="overflow-x-auto border-t border-ink-800 bg-ink-950 px-gutter-sm py-gutter-xs font-mono text-code-sm text-ink-100">
              {a.command}
            </pre>
          )}
          {a?.state === "pending" && (
            <div className="flex items-center justify-between gap-gutter-sm border-t border-ink-800 px-gutter-sm py-gutter-xs">
              <span className="text-body-sm text-ink-300">
                {a.kind === "write" ? (a.before === null ? `Créer ${a.path} ?` : `Modifier ${a.path} ?`) : "Lancer cette commande ?"}
              </span>
              <span className="flex gap-gutter-xs">
                <Button variant="ghost" onClick={() => onApprove(false)}>
                  Refuser
                </Button>
                <Button variant="primary" onClick={() => onApprove(true)}>
                  {a.kind === "write" ? "Appliquer" : "Lancer"}
                </Button>
              </span>
            </div>
          )}
          {a && a.state !== "pending" && (
            <p
              className={`border-t border-ink-800 px-gutter-sm py-0.5 text-body-sm ${a.state === "accepted" ? "text-signal-400" : "text-ink-500"}`}
            >
              {a.state === "accepted" ? "Accepté" : "Refusé"}
            </p>
          )}
          {open && item.output && (
            <pre className="max-h-64 overflow-auto border-t border-ink-800 px-gutter-sm py-gutter-xs font-mono text-code-sm whitespace-pre-wrap text-ink-300">
              {item.output}
            </pre>
          )}
        </div>
      );
    }
  }
}
