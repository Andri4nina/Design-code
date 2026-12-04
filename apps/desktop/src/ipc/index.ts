// Client typé des commandes Rust (src-tauri/src/commands).
// Les types viennent de `./generated`, produits par `cargo test -p dc-core` : ne pas les écrire à la main.
import { Channel, invoke } from "@tauri-apps/api/core";

import type { ExtHostInfo } from "./generated/ExtHostInfo";
import type { IpcError } from "./generated/IpcError";
import type { NewTask } from "./generated/NewTask";
import type { PreviewEvent } from "./generated/PreviewEvent";
import type { PreviewLog } from "./generated/PreviewLog";
import type { PreviewStatus } from "./generated/PreviewStatus";
import type { ProjectInfo } from "./generated/ProjectInfo";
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
import type { Workspace } from "./generated/Workspace";

export type {
  ExtHostInfo,
  IpcError,
  NewTask,
  PreviewEvent,
  PreviewLog,
  PreviewStatus,
  ProjectInfo,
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
};

/** Message lisible d'une erreur quelconque (commande Rust, exception JS…). */
export function errorMessage(e: unknown): string {
  if (isIpcError(e)) return e.message;
  if (e instanceof Error) return e.message;
  return String(e);
}
