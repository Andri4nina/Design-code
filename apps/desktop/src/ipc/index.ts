// Client typé des commandes Rust (src-tauri/src/commands).
// Les types viennent de `./generated`, produits par `cargo test -p dc-core` : ne pas les écrire à la main.
import { Channel, invoke } from "@tauri-apps/api/core";

import type { AiAccess } from "./generated/AiAccess";
import type { AiChatRequest } from "./generated/AiChatRequest";
import type { AiCommandOutput } from "./generated/AiCommandOutput";
import type { AiEvent } from "./generated/AiEvent";
import type { AiModel } from "./generated/AiModel";
import type { AiProvider } from "./generated/AiProvider";
import type { AiToolCall } from "./generated/AiToolCall";
import type { CiInfo } from "./generated/CiInfo";
import type { CiJob } from "./generated/CiJob";
import type { CiRepo } from "./generated/CiRepo";
import type { CiRun } from "./generated/CiRun";
import type { CiRuns } from "./generated/CiRuns";
import type { CiStep } from "./generated/CiStep";
import type { GeneratedWorkflow } from "./generated/GeneratedWorkflow";
import type { IssueSeverity } from "./generated/IssueSeverity";
import type { QualityAnalyzer } from "./generated/QualityAnalyzer";
import type { QualityEvent } from "./generated/QualityEvent";
import type { QualityIssue } from "./generated/QualityIssue";
import type { QualityReport } from "./generated/QualityReport";
import type { QualityStatusSnapshot } from "./generated/QualityStatusSnapshot";
import type { QualityTarget } from "./generated/QualityTarget";
import type { ChangeKind } from "./generated/ChangeKind";
import type { ClassValue } from "./generated/ClassValue";
import type { ElementSource } from "./generated/ElementSource";
import type { ExtHostInfo } from "./generated/ExtHostInfo";
import type { IpcError } from "./generated/IpcError";
import type { NewTask } from "./generated/NewTask";
import type { PreviewEvent } from "./generated/PreviewEvent";
import type { PreviewLog } from "./generated/PreviewLog";
import type { PreviewStatus } from "./generated/PreviewStatus";
import type { ProjectInfo } from "./generated/ProjectInfo";
import type { ScmChange } from "./generated/ScmChange";
import type { ScmCommit } from "./generated/ScmCommit";
import type { ScmRev } from "./generated/ScmRev";
import type { ScmStatus } from "./generated/ScmStatus";
import type { SourceLocation } from "./generated/SourceLocation";
import type { StartedTask } from "./generated/StartedTask";
import type { Task } from "./generated/Task";
import type { TaskEvent } from "./generated/TaskEvent";
import type { TaskLink } from "./generated/TaskLink";
import type { TaskLinkKind } from "./generated/TaskLinkKind";
import type { TaskPatch } from "./generated/TaskPatch";
import type { TaskStatus } from "./generated/TaskStatus";
import type { TestCase } from "./generated/TestCase";
import type { TestEvent } from "./generated/TestEvent";
import type { TestFile } from "./generated/TestFile";
import type { TestReport } from "./generated/TestReport";
import type { TestRunner } from "./generated/TestRunner";
import type { TestStatus } from "./generated/TestStatus";
import type { TestStatusSnapshot } from "./generated/TestStatusSnapshot";
import type { TestTarget } from "./generated/TestTarget";
import type { TextEdit } from "./generated/TextEdit";
import type { UpdateInfo } from "./generated/UpdateInfo";
import type { UpdateProgress } from "./generated/UpdateProgress";
import type { VisualTarget } from "./generated/VisualTarget";
import type { Workspace } from "./generated/Workspace";

export type {
  CiInfo,
  CiJob,
  CiRepo,
  CiRun,
  CiRuns,
  CiStep,
  GeneratedWorkflow,
  IssueSeverity,
  QualityAnalyzer,
  QualityEvent,
  QualityIssue,
  QualityReport,
  QualityStatusSnapshot,
  QualityTarget,
  UpdateInfo,
  UpdateProgress,
  AiAccess,
  AiChatRequest,
  AiCommandOutput,
  AiEvent,
  AiModel,
  AiProvider,
  AiToolCall,
  ChangeKind,
  ClassValue,
  ElementSource,
  ExtHostInfo,
  IpcError,
  NewTask,
  PreviewEvent,
  PreviewLog,
  PreviewStatus,
  ProjectInfo,
  ScmChange,
  ScmCommit,
  ScmRev,
  ScmStatus,
  SourceLocation,
  StartedTask,
  Task,
  TaskEvent,
  TaskLink,
  TaskLinkKind,
  TaskPatch,
  TaskStatus,
  TestCase,
  TestEvent,
  TestFile,
  TestReport,
  TestRunner,
  TestStatus,
  TestStatusSnapshot,
  TestTarget,
  TextEdit,
  VisualTarget,
  Workspace,
};

/** Vrai si l'erreur vient d'une commande Rust (forme `{ code, message }`). */
export function isIpcError(e: unknown): e is IpcError {
  return (
    typeof e === "object" &&
    e !== null &&
    typeof (e as IpcError).code === "string" &&
    typeof (e as IpcError).message === "string"
  );
}

export const ipc = {
  extHostInfo: () => invoke<ExtHostInfo>("ext_host_info"),
  workspaceCurrent: () => invoke<Workspace | null>("workspace_current"),
  workspaceOpen: (path: string) => invoke<Workspace>("workspace_open", { path }),
  workspaceClose: () => invoke<void>("workspace_close"),
  workspaceRecent: (limit = 20) => invoke<Workspace[]>("workspace_recent", { limit }),
  workspaceSetTrust: (id: string, trusted: boolean) =>
    invoke<Workspace>("workspace_set_trust", { id, trusted }),

  tasksList: () => invoke<Task[]>("tasks_list"),
  taskCreate: (task: NewTask) => invoke<Task>("task_create", { task }),
  taskUpdate: (id: string, patch: TaskPatch) => invoke<Task>("task_update", { id, patch }),
  taskMove: (id: string, status: TaskStatus, index: number) => invoke<Task>("task_move", { id, status, index }),
  taskDelete: (id: string) => invoke<void>("task_delete", { id }),
  taskLinkAdd: (taskId: string, kind: TaskLinkKind, target: string) =>
    invoke<TaskLink>("task_link_add", { taskId, kind, target }),
  taskLinkRemove: (linkId: string) => invoke<void>("task_link_remove", { linkId }),
  taskEvents: (taskId: string) => invoke<TaskEvent[]>("task_events", { taskId }),
  /**
   * Crée ou rejoint la branche `feat/…` de la tâche (dossier approuvé uniquement).
   * Erreur `git.subfolder` si le dossier est dans un dépôt plus large, sauf `allowParentRepo`.
   */
  taskStart: (id: string, allowParentRepo = false) =>
    invoke<StartedTask>("task_start", { id, allowParentRepo }),

  projectDetect: () => invoke<ProjectInfo>("project_detect"),
  /** Lance le serveur de développement ; `onEvent` reçoit la sortie, « prêt » et la fin. */
  previewStart: (onEvent: (e: PreviewEvent) => void) => {
    const channel = new Channel<PreviewEvent>();
    channel.onmessage = onEvent;
    return invoke<PreviewStatus>("preview_start", { channel });
  },
  previewStop: () => invoke<void>("preview_stop"),
  /** Reprend un aperçu déjà lancé (après rechargement), `null` s'il n'y en a pas. */
  previewAttach: (onEvent: (e: PreviewEvent) => void) => {
    const channel = new Channel<PreviewEvent>();
    channel.onmessage = onEvent;
    return invoke<PreviewStatus | null>("preview_attach", { channel });
  },

  testsDetect: () => invoke<TestTarget[]>("tests_detect"),
  /** Lance les tests ; `onEvent` reçoit la sortie puis le rapport. */
  testsRun: (runner: TestRunner, onEvent: (e: TestEvent) => void) => {
    const channel = new Channel<TestEvent>();
    channel.onmessage = onEvent;
    return invoke<TestStatusSnapshot>("tests_run", { runner, channel });
  },
  testsStop: () => invoke<void>("tests_stop"),
  /** Reprend la dernière exécution (après rechargement), `null` s'il n'y en a pas. */
  testsAttach: (onEvent: (e: TestEvent) => void) => {
    const channel = new Channel<TestEvent>();
    channel.onmessage = onEvent;
    return invoke<TestStatusSnapshot | null>("tests_attach", { channel });
  },

  /** Résout la valeur `data-dc-loc` d'un élément de l'aperçu (fichier du dossier ouvert). */
  visualLocate: (loc: string) => invoke<VisualTarget>("visual_locate", { loc }),
  /** Balise et classes de l'élément en `line:column` de `source`. */
  visualInspect: (source: string, line: number, column: number) =>
    invoke<ElementSource>("visual_inspect", { source, line, column }),
  /** Remplacement (positions UTF-16) qui donne `classes` à l'élément ; `null` : rien à changer. */
  visualSetClasses: (source: string, line: number, column: number, classes: string) =>
    invoke<TextEdit | null>("visual_set_classes", { source, line, column, classes }),

  // Contrôle de source (dossier approuvé uniquement). Chemins relatifs à la racine du dépôt.
  scmStatus: () => invoke<ScmStatus>("scm_status"),
  /** Ajoute à l'index les fichiers indiqués, ou toutes les modifications sans argument. */
  scmStage: (paths?: string[]) => invoke<void>("scm_stage", { paths: paths ?? null }),
  scmUnstage: (paths: string[]) => invoke<void>("scm_unstage", { paths }),
  /** Annule les modifications non indexées de fichiers suivis (irréversible : confirmer avant). */
  scmDiscard: (paths: string[]) => invoke<void>("scm_discard", { paths }),
  /** Contenu du fichier au dernier commit ou dans l'index ; `null` s'il n'y existe pas. */
  scmShow: (path: string, rev: ScmRev) => invoke<string | null>("scm_show", { path, rev }),
  /** Diff de l'index (tronqué), pour proposer un message de commit. */
  scmDiffStaged: () => invoke<string>("scm_diff_staged"),
  scmCommit: (message: string) => invoke<ScmCommit>("scm_commit", { message }),
  scmLog: (limit = 30) => invoke<ScmCommit[]>("scm_log", { limit }),
  scmBranches: () => invoke<string[]>("scm_branches"),
  /** Bascule sur une branche locale existante (confirmer avant). */
  scmCheckout: (branch: string) => invoke<void>("scm_checkout", { branch }),

  // Agent IA. Les clés restent dans le trousseau du système : seul `hasKey` revient ici.
  aiProviders: () => invoke<AiProvider[]>("ai_providers"),
  /** Clé vide : efface. `baseUrl` seulement pour le fournisseur « custom ». */
  aiSetKey: (provider: string, key: string | null, baseUrl: string | null = null) =>
    invoke<void>("ai_set_key", { provider, key, baseUrl }),
  aiModels: (provider: string) => invoke<AiModel[]>("ai_models", { provider }),
  /** Réponse en streaming ; se termine par l'événement `done` (aussi après `aiCancel`). */
  aiChat: (request: AiChatRequest, onEvent: (e: AiEvent) => void) => {
    const channel = new Channel<AiEvent>();
    channel.onmessage = onEvent;
    return invoke<void>("ai_chat", { request, channel });
  },
  aiCancel: (id: string) => invoke<void>("ai_cancel", { id }),
  /** Lance une commande dans le dossier ouvert (approuvé) : à n'appeler qu'après accord de l'utilisateur. */
  aiRunCommand: (command: string) => invoke<AiCommandOutput>("ai_run_command", { command }),

  // Qualité du code : analyseurs du projet (ESLint, TypeScript, Clippy).
  qualityDetect: () => invoke<QualityTarget[]>("quality_detect"),
  /** Lance tous les analyseurs prêts ; le résultat arrive par `onEvent` (`finished`). */
  qualityRun: (onEvent: (e: QualityEvent) => void) => {
    const channel = new Channel<QualityEvent>();
    channel.onmessage = onEvent;
    return invoke<QualityStatusSnapshot>("quality_run", { channel });
  },
  qualityStop: () => invoke<void>("quality_stop"),
  qualityAttach: (onEvent: (e: QualityEvent) => void) => {
    const channel = new Channel<QualityEvent>();
    channel.onmessage = onEvent;
    return invoke<QualityStatusSnapshot | null>("quality_attach", { channel });
  },

  // CI/CD (GitHub Actions). Le jeton reste dans le trousseau : seul `hasToken` revient ici.
  ciInfo: () => invoke<CiInfo>("ci_info"),
  /** Jeton vide : efface. */
  ciSetToken: (token: string) => invoke<void>("ci_set_token", { token }),
  ciRuns: (branch: string | null = null) => invoke<CiRuns>("ci_runs", { branch }),
  ciJobs: (runId: number) => invoke<CiJob[]>("ci_jobs", { runId }),
  ciRerunFailed: (runId: number) => invoke<void>("ci_rerun_failed", { runId }),
  ciJobLog: (jobId: number) => invoke<string>("ci_job_log", { jobId }),
  ciWorkflow: () => invoke<GeneratedWorkflow>("ci_workflow"),

  // Mise à jour de l'application (installeurs signés, signature vérifiée côté Rust).
  /** `null` : l'application est à jour. */
  updateCheck: () => invoke<UpdateInfo | null>("update_check"),
  /** Télécharge, vérifie et installe la version trouvée par `updateCheck`, puis redémarre l'application. */
  updateInstall: (onProgress: (p: UpdateProgress) => void) => {
    const channel = new Channel<UpdateProgress>();
    channel.onmessage = onProgress;
    return invoke<void>("update_install", { channel });
  },
};

/** Message lisible d'une erreur quelconque (commande Rust, exception JS…). */
export function errorMessage(e: unknown): string {
  if (isIpcError(e)) return e.message;
  if (e instanceof Error) return e.message;
  return String(e);
}
