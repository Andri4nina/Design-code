/**
 * Conversation avec l'agent : envoie l'historique au modèle de la tâche, exécute les outils demandés
 * (avec accord pour les écritures et commandes), et recommence jusqu'à la réponse finale.
 */
import { errorMessage, ipc, type AiToolCall } from "../../ipc";
import { aiSettings, type AiTask } from "./settings";
import { runTool, toolDefinitions, toolLabel, type Approval, type ToolContext } from "./tools";

export type ApprovalState = Approval & { state: "pending" | "accepted" | "rejected" };

export type Item =
  | { id: string; kind: "user"; text: string }
  | { id: string; kind: "assistant"; text: string; reasoning: string; streaming: boolean; model: string }
  | { id: string; kind: "tool"; label: string; status: "running" | "ok" | "error"; output?: string; approval?: ApprovalState }
  | { id: string; kind: "notice"; tone: "error" | "info"; text: string };

type ApiMessage = Record<string, unknown>;

const MAX_STEPS = 30;

let seq = 0;
const nextId = () => `${Date.now().toString(36)}-${++seq}`;

export type ConversationContext = Omit<ToolContext, "approve"> & {
  projectName: string;
  /** Fichier ouvert dans l'éditeur (relatif au projet), s'il y en a un. */
  activeFile: () => string | null;
};

export class Conversation {
  items: Item[] = [];
  busy = false;
  private messages: ApiMessage[] = [];
  private listeners = new Set<() => void>();
  private requestId: string | null = null;
  private stopped = false;
  private noTools = false;
  private approvals = new Map<string, (ok: boolean) => void>();

  constructor(
    public task: AiTask,
    private ctx: ConversationContext,
  ) {}

  subscribe = (l: () => void) => {
    this.listeners.add(l);
    return () => void this.listeners.delete(l);
  };

  private emit() {
    this.items = [...this.items];
    this.listeners.forEach((l) => l());
  }

  private update(id: string, patch: Partial<Item>) {
    this.items = this.items.map((it) => (it.id === id ? ({ ...it, ...patch } as Item) : it));
    this.listeners.forEach((l) => l());
  }

  get canWrite() {
    return this.task === "agent";
  }

  /** Change de mode entre deux messages (Discussion ↔ Agent). */
  setTask(task: AiTask) {
    if (this.busy) return;
    this.task = task;
    this.emit();
  }

  /** Réponse de l'utilisateur à une demande d'accord. */
  resolveApproval(itemId: string, ok: boolean) {
    this.approvals.get(itemId)?.(ok);
  }

  stop() {
    this.stopped = true;
    if (this.requestId) void ipc.aiCancel(this.requestId);
    for (const resolve of this.approvals.values()) resolve(false);
  }

  async send(text: string) {
    if (this.busy || !text.trim()) return;
    this.items.push({ id: nextId(), kind: "user", text });
    this.messages.push({ role: "user", content: text });
    this.busy = true;
    this.stopped = false;
    this.emit();
    try {
      await this.loop();
    } finally {
      this.busy = false;
      this.requestId = null;
      this.emit();
    }
  }

  private system(): string {
    const os = navigator.userAgent.includes("Windows") ? "Windows (commandes via cmd)" : "macOS/Linux (commandes via sh)";
    const active = this.ctx.activeFile();
    const role = this.canWrite
      ? "Tu es l'agent de code de Design Code, un IDE. Tu peux lire, créer et modifier les fichiers du projet et lancer des commandes : chaque écriture et chaque commande est montrée à l'utilisateur, qui l'accepte ou la refuse."
      : "Tu es l'assistant de code de Design Code, un IDE. Tu peux lire les fichiers du projet et y chercher, mais pas les modifier : propose les changements sous forme de code dans ta réponse.";
    return [
      role,
      `Projet ouvert : « ${this.ctx.projectName} ». Système : ${os}. Tous les chemins sont relatifs à la racine du projet.`,
      active ? `Fichier ouvert dans l'éditeur : ${active}.` : "",
      "Avant de modifier un fichier, lis-le. Fais des modifications ciblées (edit_file). N'invente pas le contenu des fichiers : vérifie avec les outils.",
      "Réponds dans la langue de l'utilisateur, de façon concise, en Markdown. Termine par un court résumé de ce qui a été fait.",
    ]
      .filter(Boolean)
      .join("\n");
  }

  private approve(itemId: string, a: Approval): Promise<boolean> {
    this.update(itemId, { approval: { ...a, state: "pending" } } as Partial<Item>);
    return new Promise((resolve) => {
      this.approvals.set(itemId, (ok) => {
        this.approvals.delete(itemId);
        this.update(itemId, { approval: { ...a, state: ok ? "accepted" : "rejected" } } as Partial<Item>);
        resolve(ok);
      });
    });
  }

  private async loop() {
    for (let step = 0; step < MAX_STEPS; step++) {
      if (this.stopped) return;
      const { provider, model } = aiSettings.get().tasks[this.task];
      const useTools = !this.noTools;
      const itemId = nextId();
      this.items.push({ id: itemId, kind: "assistant", text: "", reasoning: "", streaming: true, model });
      this.emit();

      let text = "";
      let reasoning = "";
      let calls: AiToolCall[] = [];
      let finish: string | null = null;
      this.requestId = nextId();
      try {
        await ipc.aiChat(
          {
            id: this.requestId,
            provider,
            model,
            messages: [{ role: "system", content: this.system() }, ...this.messages],
            tools: useTools ? toolDefinitions(this.canWrite) : null,
            temperature: null,
          },
          (e) => {
            if (e.kind === "text") text += e.text;
            else if (e.kind === "reasoning") reasoning += e.text;
            else {
              calls = e.toolCalls;
              finish = e.finishReason;
            }
            this.update(itemId, { text, reasoning });
          },
        );
      } catch (e) {
        const message = errorMessage(e);
        this.items = this.items.filter((it) => it.id !== itemId || text || reasoning);
        this.update(itemId, { streaming: false });
        // Modèle sans outils (fréquent en local) : on recommence sans eux.
        if (useTools && !text && /tool|function/i.test(message) && /support|not|unsupported|invalid/i.test(message)) {
          this.noTools = true;
          this.items.push({
            id: nextId(),
            kind: "notice",
            tone: "info",
            text: "Ce modèle ne gère pas les outils : il répond sans accès aux fichiers. Choisissez un autre modèle pour l'agent.",
          });
          this.emit();
          step--;
          continue;
        }
        this.items.push({ id: nextId(), kind: "notice", tone: "error", text: message });
        this.emit();
        return;
      }
      this.update(itemId, { streaming: false });
      if (!text && !reasoning && !calls.length) this.items = this.items.filter((it) => it.id !== itemId);
      if (finish === "cancelled" || this.stopped) {
        this.items.push({ id: nextId(), kind: "notice", tone: "info", text: "Arrêté." });
        this.emit();
        return;
      }

      this.messages.push({
        role: "assistant",
        content: text,
        ...(calls.length
          ? { tool_calls: calls.map((c) => ({ id: c.id, type: "function", function: { name: c.name, arguments: c.arguments } })) }
          : {}),
      });
      if (!calls.length) {
        if (finish === "length") {
          this.items.push({ id: nextId(), kind: "notice", tone: "info", text: "Réponse coupée : limite de longueur du modèle atteinte." });
          this.emit();
        }
        return;
      }

      for (const call of calls) {
        const toolId = nextId();
        this.items.push({ id: toolId, kind: "tool", label: toolLabel(call.name, call.arguments), status: "running" });
        this.emit();
        const result = this.stopped
          ? { ok: false, output: "Arrêté par l'utilisateur." }
          : await runTool(call.name, call.arguments, this.canWrite, { ...this.ctx, approve: (a) => this.approve(toolId, a) });
        this.update(toolId, { status: result.ok ? "ok" : "error", output: result.output });
        this.messages.push({ role: "tool", tool_call_id: call.id, content: result.output });
      }
    }
    this.items.push({ id: nextId(), kind: "notice", tone: "info", text: `Arrêt après ${MAX_STEPS} étapes : relancez si besoin.` });
    this.emit();
  }
}

/** Réponse unique, sans outils (messages de commit…). */
export async function complete(task: AiTask, system: string, user: string): Promise<string> {
  const { provider, model } = aiSettings.get().tasks[task];
  let text = "";
  await ipc.aiChat(
    {
      id: nextId(),
      provider,
      model,
      messages: [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
      tools: null,
      temperature: 0.2,
    },
    (e) => {
      if (e.kind === "text") text += e.text;
    },
  );
  return text.trim();
}
