import {createHash, randomUUID} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import type {DatabaseSync, SQLInputValue} from 'node:sqlite';
import {parseEvent, parseRequest, parseResponse, PROTOCOL_VERSION, ProtocolError, isToolNotStartedError, validateContract} from '@personal-agent/contracts';
import type {Event, Operation, Request, Response, Result, TaskSnapshot, ToolDescriptor} from '@personal-agent/contracts';
import {openStorage} from '@personal-agent/storage';
import type {Migration} from '@personal-agent/storage';
import {AuthorizationPolicy} from '@personal-agent/policy';
import {SqliteAuthorizationStore} from './authorization-store.js';
import {bindCoordinationStore} from './coordination-store.js';
import type {AtomicCoordinationStorePort} from '@personal-agent/goals/store';
import {bindFactProjectionStore} from './fact-projection-store.js';
import type {FactProjectionStore} from './fact-projection-store.js';
import {bindHostStateStore} from './host-state-store.js';
import {createRuntimeAtomicStatePort} from './atomic-host-state.js';
import {parseRuntimeWorkflowRolePlan,workflowRoleMatchesChild,RUNTIME_WORKFLOW_ROLE_PLAN_KEY,RUNTIME_WORKFLOW_ROLE_ATTEMPT_KEY} from './workflow-role-plan.js';
import type {RuntimeWorkflowRolePlan,RuntimeWorkflowRoleIntent} from './workflow-role-plan.js';
import {DEFAULT_ROLE_LABELS} from '@personal-agent/agents';
import type {SubtaskRole} from '@personal-agent/agents';
export type {RuntimeWorkflowRolePlan,RuntimeWorkflowRolePlanEntry,RuntimeWorkflowRoleIntent} from './workflow-role-plan.js';
import {activityEvent, applyTranscript, emptyTranscript, parseTranscript, TRANSCRIPT_CHECKPOINT, INJECTION_CHECKPOINT} from './task-activity.js';
import {ASSISTANT_BUILTIN_LOCKED, ASSISTANT_BUSY, ASSISTANT_LIMIT_REACHED, MAX_USER_ASSISTANTS, assistantConversationId, assistantDisplayName, assistantFromRow, assistantInstructions, optionalAssistantModelId, DEFAULT_ASSISTANTS} from './assistant-roster.js';
import type {AssistantMail, AssistantRecord} from './assistant-roster.js';
export type {AssistantMail, AssistantRecord} from './assistant-roster.js';
export {DEFAULT_ASSISTANTS, assistantConversationId} from './assistant-roster.js';
import {
  WORKER_BUILTIN_LOCKED, WORKER_BUSY, WORKER_LIMIT_REACHED, WORKER_NOT_FOUND, MAX_USER_WORKERS,
  builtinWorkerSeedRows, workerDisplayName, workerDriver, workerFromRow, workerInstructions, workerRole,
} from './worker-roster.js';
import type {WorkerRecord} from './worker-roster.js';
export type {WorkerRecord} from './worker-roster.js';
import type {TaskActivityEvent, TaskActivityInput, TaskTranscript, UserInjection} from './task-activity.js';
export type {TaskActivityEvent, TaskActivityInput, TaskTranscript, TranscriptSegment, UserInjection} from './task-activity.js';
export {publicFailureMessage, redactSecrets, summarizeValue} from './task-activity.js';
export type {TrustedHostStateStore} from './host-state-store.js';
export {readRuntimeBuildIdentity} from './build-identity.js';
export {createRuntimeStartupRecovery} from './application/startup-recovery.js';
export type {RuntimeStartupRecoveryOptions,RuntimeStartupRecovery,RuntimeStartupRecoveryReport,RuntimeStartupRecoveryItem,
  RuntimeStartupResumeRequest,RuntimeStartupHarnessEventOrigin,RuntimeStartupHarnessEventScope,RuntimeStartupHarnessEventRequest} from './application/startup-recovery.js';
export {createRuntimeAtomicStatePort} from './atomic-host-state.js';
export type {RuntimeAtomicStatePort} from './atomic-host-state.js';

export {eraseDependentGraphHistory, verifyPhysicalErasureGraphUnlink} from './fact-erasure.js';
export type {PhysicalErasureGraphUnlinkReport, VerifyPhysicalErasureGraphUnlinkInput} from './fact-erasure.js';
export {FactProjectionError} from './fact-projection-store.js';
export type {
  CompleteFactImpactRequest,
  FactProjectionLink,
  FactProjectionReceipt,
  FactProjectionRequest,
  FactProjectionStore,
  PendingFactImpact,
  StagedFactProjection
} from './fact-projection-store.js';

type TaskState = TaskSnapshot['state'];
type TaskError = NonNullable<TaskSnapshot['error']>;
type SideEffect = 'read' | 'local_write' | 'external_write';
type CompetitionLoopReadSnapshot = {taskId:string;active:boolean;observed:boolean;raw:string|undefined;value:unknown};

function freezeCheckpointJson(value:unknown):unknown {
  if(value!==null&&typeof value==='object') {
    for(const item of Object.values(value))freezeCheckpointJson(item);
    Object.freeze(value);
  }
  return value;
}

export interface ToolExecutionRecord {
  protocolVersion: string;
  policyDecision: 'not_evaluated' | 'allow' | 'deny';
  executionStarted: boolean;
  inputDigest: string;
  evidenceId: string;
  requestId: string;
  taskId: string;
  toolName: string;
  toolVersion: string;
  startedAt: string;
  finishedAt?: string;
  state: 'started' | 'confirmed' | 'failed' | 'unknown';
  errorCode?: string;
  /** A trusted host may persist a tri-state reconciliation classification without creating a new run. */
  reconciliationOutcome?: 'applied' | 'not_applied' | 'unknown';
}

export type ToolExecutionReconciliationOutcome = NonNullable<ToolExecutionRecord['reconciliationOutcome']>;

export interface SubmitTaskInput {
  goal: string;
  conversationId: string;
  attachmentRefs?: readonly string[];
  idempotencyKey: string;
}

export interface ConversationTurn {
  taskId: string;
  goal: string;
  resultSummary: string;
}

export interface ProgressInput {
  stepId: string;
  label: string;
  completedUnits?: number;
  totalUnits?: number;
}

export interface TransitionPatch {
  resultSummary?: string;
  evidenceRefs?: readonly string[];
  error?: TaskError | null;
  cancelRequested?: boolean;
}

/** Trusted native host only; the synchronous readback guard grants no execution authority. */
export interface NativeReconciliationTerminationInput {
  terminal: 'failed' | 'cancelled';
  evidenceRefs: readonly string[];
  reason: string;
  assertUnchangedAndStopped(): void;
}

export interface RunOptions {
  deadline: string;
  sideEffect: SideEffect;
  resume?: boolean;
}

export interface ToolApproval {
  argumentsDigest: string;
  approvalId: string;
  taskId: string;
  toolName: string;
  scopes: string[];
  expiresAt: string;
  revision: number;
  state: 'pending' | 'allowed' | 'denied';
  /** Private audit metadata; frozen approval.list continues to expose denied. */
  resolution?: {actor: 'system'; reason: 'expired' | 'cancelled' | 'stale'; resolvedAt: string};
}

export interface WorkerContext {
  /** Trusted Competition loop only; arbitrary host workers retain conservative timeout handling. */
  declareRuntimeToolTracking?: () => void;
  taskId: string;
  deadline: string;
  signal: AbortSignal;
  saveCheckpoint(key: string, value: unknown): void;
  loadCheckpoint(key: string): unknown;
  reportProgress(progress: ProgressInput): TaskSnapshot;
  /** Live thinking, tool and answer deltas. Optional so older workers keep compiling. */
  noteActivity?(activity: TaskActivityInput): void;
  /** Messages queued while this task is running. Drained before the next model or cloud step. */
  takeUserInjections?(): readonly {text: string; source: UserInjection['source']}[];
}

export interface WorkerResult {
  resultSummary: string;
  evidenceRefs?: readonly string[];
}

export interface ScheduleInput {
  scheduleId: string;
  goal: string;
  conversationId: string;
  runAt: string;
  timeZone: string;
  missedRunPolicy: 'run_once' | 'skip';
  taskIdempotencyKey: string;
}

export interface ScheduleSnapshot extends ScheduleInput {
  status: 'pending' | 'fired' | 'skipped' | 'cancelled';
  taskId?: string;
}

export interface ScheduleDispatch {
  scheduleId: string;
  status: 'fired' | 'skipped';
  task?: TaskSnapshot;
}

export interface RuntimeToolInvocation {
  onAuthorized?: () => void;
  toolName: string;
  toolVersion: string;
  arguments: unknown;
  taskId: string;
  runId: string;
  authorizationRef: string;
  deadline: string;
  signal: AbortSignal;
  userPresent?: boolean;
}

export interface RuntimeToolGateway {
  list(): ToolDescriptor[];
  listPublic?(): ToolDescriptor[];
  publicCapabilityConfigured?: boolean;
  invoke(invocation: RuntimeToolInvocation): Promise<unknown>;
}

/** Plain failure facts for a trusted host. No goal text, arguments or credentials. */
export interface TaskFailureNotice {
  taskId: string;
  revision: number;
  errorCode?: string;
  retryable?: boolean;
  effect: 'read' | 'write' | 'none';
  outcome: 'failed' | 'unknown';
  risk?: 'ordinary' | 'high';
  reconciliationOutcome?: 'applied' | 'not_applied' | 'unknown';
  priorSideEffects?: boolean;
  evidenceRefs: readonly string[];
  occurredAt: string;
}

export interface RuntimeOptions {
  now?: () => Date;
  /** Trusted Application lifecycle notification, after the expiry transaction commits. */
  onApprovalsExpired?: (taskIds: readonly string[]) => void;
  /**
   * Trusted composition only. Invoked after a failure commit is still visible.
   * Must not reopen the task or grant approval. Exceptions are ignored.
   */
  onTaskFailed?: (notice: TaskFailureNotice) => void;
  onTaskTerminal?: (taskId: string) => void;
  idFactory?: () => string;
  toolGateway?: RuntimeToolGateway;
  createToolGateway?: (policy: AuthorizationPolicy) => RuntimeToolGateway;
}

export interface TaskPort {
  submitTask(input: SubmitTaskInput): TaskSnapshot;
  getTask(taskId: string): TaskSnapshot;
  transitionTask(taskId: string, state: TaskState, patch?: TransitionPatch): TaskSnapshot;
  requestCancel(taskId: string, reason?: string): {taskId: string; state: TaskState; cancelAccepted: boolean};
  saveCheckpoint(taskId: string, key: string, value: unknown): void;
  saveCheckpointOnce(taskId: string, key: string, value: unknown): boolean;
  loadCheckpoint(taskId: string, key: string): unknown;
}

export interface EventPort {
  readEvents(afterSequence?: number): Event[];
}

export interface SchedulerPort {
  createSchedule(input: ScheduleInput): ScheduleSnapshot;
  getSchedule(scheduleId: string): ScheduleSnapshot;
  listSchedules(conversationId: string): ScheduleSnapshot[];
  /** Exclusive trusted owner supplies its complete desired set before dispatch/recovery. */
  reconcileSchedules(conversationId: string, desired: readonly ScheduleInput[]): ScheduleSnapshot[];
  dispatchDueSchedules(conversationId?: string): ScheduleDispatch[];
  recoverMissedSchedules(conversationId?: string): ScheduleDispatch[];
}

interface TaskRow {
  task_id: string;
  goal: string;
  conversation_id: string;
  attachment_refs_json: string;
  state: TaskState;
  revision: number;
  updated_at: string;
  steps_json: string;
  evidence_refs_json: string;
  result_summary: string | null;
  error_json: string | null;
  cancel_requested: number;
}

interface EventRow {
  sequence: number;
  event_id: string;
  stream_id: string;
  task_id: string | null;
  type: Event['type'];
  occurred_at: string;
  payload_json: string;
}

interface ScheduleRow {
  schedule_id: string;
  goal: string;
  conversation_id: string;
  run_at: string;
  time_zone: string;
  missed_run_policy: 'run_once' | 'skip';
  task_idempotency_key: string;
  status: 'pending' | 'fired' | 'skipped' | 'cancelled';
  task_id: string | null;
}

export const OPERATOR_BRAKE_CHECKPOINT = 'operator-brake:v1';
const OPERATOR_BRAKE_NAMESPACE = 'operator-brake';
const OPERATOR_BRAKE_MESSAGE = '总暂停中，新任务不会启动';
const operatorHoldStates = new Set<TaskState>(['planning', 'running', 'waiting_external', 'verifying']);
const terminal = new Set<TaskState>(['succeeded', 'failed', 'cancelled']);
const baseCapabilities: Operation[] = ['system.handshake', 'task.submit', 'task.get', 'task.list', 'conversation.list', 'approval.list', 'task.cancel', 'event.subscribe'];
const interrupted = ['planning', 'running', 'waiting_external', 'verifying', 'cancelling'] as const;
const allowed: Record<TaskState, readonly TaskState[]> = {
  created: ['planning', 'cancelling', 'failed'],
  planning: ['running', 'waiting_approval', 'waiting_external', 'waiting_reconciliation', 'cancelling', 'failed'],
  running: ['waiting_approval', 'waiting_external', 'waiting_reconciliation', 'verifying', 'cancelling', 'failed'],
  waiting_approval: ['running', 'waiting_reconciliation', 'cancelling', 'cancelled', 'failed'],
  waiting_external: ['running', 'waiting_reconciliation', 'cancelling', 'failed'],
  waiting_reconciliation: ['running', 'verifying', 'cancelling', 'cancelled', 'failed'],
  verifying: ['succeeded', 'waiting_reconciliation', 'cancelling', 'failed'],
  cancelling: ['cancelled', 'waiting_reconciliation', 'failed'],
  succeeded: [],
  failed: [],
  cancelled: []
};

export const RUNTIME_MIGRATIONS: readonly Migration[] = [{
  version: 1,
  sql: [
    "CREATE TABLE tasks (task_id TEXT PRIMARY KEY, goal TEXT NOT NULL, conversation_id TEXT NOT NULL, attachment_refs_json TEXT NOT NULL, state TEXT NOT NULL, revision INTEGER NOT NULL, updated_at TEXT NOT NULL, steps_json TEXT NOT NULL, evidence_refs_json TEXT NOT NULL, result_summary TEXT, error_json TEXT, cancel_requested INTEGER NOT NULL DEFAULT 0 CHECK (cancel_requested IN (0, 1))) STRICT;",
    "CREATE TABLE task_idempotency (idempotency_key TEXT PRIMARY KEY, input_json TEXT NOT NULL, task_id TEXT NOT NULL REFERENCES tasks(task_id)) STRICT;",
    "CREATE TABLE task_events (sequence INTEGER PRIMARY KEY AUTOINCREMENT, event_id TEXT NOT NULL UNIQUE, stream_id TEXT NOT NULL, task_id TEXT REFERENCES tasks(task_id), type TEXT NOT NULL, occurred_at TEXT NOT NULL, payload_json TEXT NOT NULL) STRICT;",
    "CREATE INDEX task_events_stream_sequence ON task_events(stream_id, sequence);",
    "CREATE TABLE task_checkpoints (task_id TEXT NOT NULL REFERENCES tasks(task_id), checkpoint_key TEXT NOT NULL, value_json TEXT NOT NULL, updated_at TEXT NOT NULL, PRIMARY KEY (task_id, checkpoint_key)) STRICT;",
    "CREATE TABLE task_schedules (schedule_id TEXT PRIMARY KEY, goal TEXT NOT NULL, conversation_id TEXT NOT NULL, run_at TEXT NOT NULL, time_zone TEXT NOT NULL, missed_run_policy TEXT NOT NULL CHECK (missed_run_policy IN ('run_once', 'skip')), task_idempotency_key TEXT NOT NULL, status TEXT NOT NULL CHECK (status IN ('pending', 'fired', 'skipped')), task_id TEXT REFERENCES tasks(task_id)) STRICT;",
    "CREATE INDEX task_schedules_due ON task_schedules(status, run_at);"
  ].join('\n')
}, {
  version: 2,
  sql: 'CREATE TABLE authorization_grants (authorization_ref TEXT PRIMARY KEY, value_json TEXT NOT NULL) STRICT;'
}, {
  version: 3,
  sql: 'CREATE TABLE tool_execution_records (evidence_id TEXT PRIMARY KEY, task_id TEXT NOT NULL REFERENCES tasks(task_id), record_json TEXT NOT NULL) STRICT; CREATE INDEX tool_execution_task ON tool_execution_records(task_id);'
}, {
  version: 4,
  sql: 'CREATE TABLE tool_approvals (approval_id TEXT PRIMARY KEY, task_id TEXT NOT NULL REFERENCES tasks(task_id), value_json TEXT NOT NULL) STRICT;'
}, {
  version: 5,
  sql: 'CREATE TABLE coordination_graphs (namespace TEXT PRIMARY KEY, snapshot_json TEXT NOT NULL) STRICT;'
}, {
  version: 6,
  sql: [
    'CREATE TABLE coordination_fact_projections (graph_namespace TEXT NOT NULL, memory_namespace TEXT NOT NULL, fact_id TEXT NOT NULL, fact_revision INTEGER NOT NULL CHECK (fact_revision > 0), event_id TEXT NOT NULL, content_hash TEXT NOT NULL, node_id TEXT NOT NULL, node_revision INTEGER NOT NULL CHECK (node_revision > 0), graph_revision INTEGER NOT NULL CHECK (graph_revision > 0), PRIMARY KEY (graph_namespace, memory_namespace, fact_id, fact_revision), UNIQUE (graph_namespace, memory_namespace, event_id)) STRICT;',
    'CREATE TABLE coordination_projection_receipts (graph_namespace TEXT NOT NULL, memory_namespace TEXT NOT NULL, consumer_key TEXT NOT NULL, batch_token TEXT NOT NULL, base_checkpoint TEXT NOT NULL, watermark TEXT NOT NULL, handled_key TEXT NOT NULL, graph_revision INTEGER NOT NULL CHECK (graph_revision >= 0), links_json TEXT NOT NULL, committed_at TEXT NOT NULL, PRIMARY KEY (graph_namespace, memory_namespace, consumer_key, batch_token)) STRICT;',
    'CREATE TABLE coordination_pending_impacts (graph_namespace TEXT NOT NULL, memory_namespace TEXT NOT NULL, consumer_key TEXT NOT NULL, batch_token TEXT NOT NULL, graph_revision INTEGER NOT NULL CHECK (graph_revision > 0), links_json TEXT NOT NULL, created_at TEXT NOT NULL, handled_at TEXT, report_json TEXT, PRIMARY KEY (graph_namespace, memory_namespace, consumer_key, batch_token)) STRICT;'
  ].join('\n')
}, {
  version: 7,
  sql: 'CREATE TABLE coordination_projection_staging (graph_namespace TEXT NOT NULL, memory_namespace TEXT NOT NULL, consumer_key TEXT NOT NULL, batch_token TEXT NOT NULL, handled_key TEXT NOT NULL, payload_json TEXT NOT NULL, staged_at TEXT NOT NULL, PRIMARY KEY (graph_namespace, memory_namespace, consumer_key, batch_token)) STRICT;'
}, {
  version: 8,
  sql: [
    'ALTER TABLE task_schedules RENAME TO task_schedules_before_cancellation;',
    "CREATE TABLE task_schedules (schedule_id TEXT PRIMARY KEY, goal TEXT NOT NULL, conversation_id TEXT NOT NULL, run_at TEXT NOT NULL, time_zone TEXT NOT NULL, missed_run_policy TEXT NOT NULL CHECK (missed_run_policy IN ('run_once', 'skip')), task_idempotency_key TEXT NOT NULL, status TEXT NOT NULL CHECK (status IN ('pending', 'fired', 'skipped', 'cancelled')), task_id TEXT REFERENCES tasks(task_id)) STRICT;",
    'INSERT INTO task_schedules SELECT * FROM task_schedules_before_cancellation;',
    'DROP TABLE task_schedules_before_cancellation;',
    'CREATE INDEX task_schedules_due ON task_schedules(status, run_at);',
    'CREATE INDEX task_schedules_conversation ON task_schedules(conversation_id);'
  ].join('\n')
}, {
  version: 9,
  sql: 'CREATE TABLE coordination_fact_erasure_receipts (graph_namespace TEXT NOT NULL, memory_namespace TEXT NOT NULL, fact_id TEXT NOT NULL, operation_id TEXT NOT NULL, expected_graph_revision INTEGER NOT NULL CHECK (expected_graph_revision >= 0), committed_at TEXT NOT NULL, PRIMARY KEY (graph_namespace, memory_namespace, fact_id), UNIQUE (graph_namespace, operation_id)) STRICT;'
}, {
  version:10,
  sql:'CREATE TABLE trusted_host_state (namespace TEXT NOT NULL,state_key TEXT NOT NULL,value_json TEXT NOT NULL,PRIMARY KEY(namespace,state_key)) STRICT;'
}, {
  version:11,
  // Query-only indexes. No task, event, checkpoint or private body is copied or rewritten.
  sql:[
    'CREATE INDEX tasks_conversation_state ON tasks(conversation_id,state,task_id);',
    'CREATE INDEX tasks_state ON tasks(state);',
    "CREATE INDEX task_events_created_task ON task_events(task_id,sequence) WHERE type='task.created';",
    "CREATE INDEX task_events_created_display ON task_events(occurred_at,task_id,sequence) WHERE type='task.created';",
    'CREATE INDEX task_checkpoints_key_task ON task_checkpoints(checkpoint_key,task_id);'
  ].join('\n')
}, {
  version:12,
  sql:"CREATE INDEX task_checkpoints_parent ON task_checkpoints(checkpoint_key,json_extract(value_json,'$.parentTaskId'),task_id);"
}, {
  version: 13,
  // Assistants are long-lived identities. Their turns remain ordinary tasks; this table does not replace the task store.
  sql: [
    "CREATE TABLE assistants (assistant_id TEXT PRIMARY KEY, display_name TEXT NOT NULL, role TEXT NOT NULL, instructions TEXT NOT NULL, conversation_id TEXT NOT NULL UNIQUE, status TEXT NOT NULL CHECK (status IN ('idle','working','waiting_approval')), active_task_id TEXT, unread_count INTEGER NOT NULL DEFAULT 0 CHECK (unread_count >= 0), last_summary TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL) STRICT;",
    'CREATE TABLE assistant_mail (mail_id TEXT PRIMARY KEY, from_assistant_id TEXT NOT NULL, to_assistant_id TEXT NOT NULL, body TEXT NOT NULL, hop INTEGER NOT NULL CHECK (hop >= 0), created_at TEXT NOT NULL, consumed_task_id TEXT) STRICT;',
    'CREATE INDEX assistant_mail_to ON assistant_mail(to_assistant_id, created_at);'
  ].join('\n')
}, {
  version: 14,
  // User-created assistants share the same roster. Origin and model are metadata; turns stay ordinary tasks.
  sql: [
    "ALTER TABLE assistants ADD COLUMN origin TEXT NOT NULL DEFAULT 'builtin';",
    'ALTER TABLE assistants ADD COLUMN model_id TEXT;'
  ].join('\n')
}, {
  version: 15,
  // Fixed + user-named workers. Distinct from peer assistants; turns remain ordinary subtasks.
  sql: [
    "CREATE TABLE workers (worker_id TEXT PRIMARY KEY, display_name TEXT NOT NULL, role TEXT NOT NULL, instructions TEXT NOT NULL, preferred_driver TEXT NOT NULL, kind TEXT NOT NULL CHECK (kind IN ('builtin','user')), status TEXT NOT NULL CHECK (status IN ('idle','working','waiting_approval')), active_task_id TEXT, last_summary TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL) STRICT;",
    'CREATE INDEX workers_kind ON workers(kind, created_at, worker_id);',
  ].join('\n')
}];

export class RuntimeError extends Error {
  constructor(public readonly code: TaskError['code'], message: string) {
    super(message);
    this.name = 'RuntimeError';
  }
}

/** An F28 role-plan validation explicitly failed before the checkpoint write began. */
export class WorkflowRolePlanNotCommittedError extends RuntimeError {}

class DeadlineExceeded extends Error {}

function canonical(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  const record = value as Record<string, unknown>;
  return '{' + Object.keys(record).sort().map(key => JSON.stringify(key) + ':' + canonical(record[key])).join(',') + '}';
}

function workflowRoleBindingDigest(binding:Record<string,unknown>):string {
  const {parentTaskId,parentDeadline,subtaskId,role,roleLabel,goal,model,reasoningEffort,thinkingDepth}=binding;
  return createHash('sha256').update(canonical({parentTaskId,parentDeadline,subtaskId,role,roleLabel,goal,
    ...(model===undefined?{}:{model}),...(reasoningEffort===undefined?{}:{reasoningEffort}),
    ...(thinkingDepth===undefined?{}:{thinkingDepth})})).digest('hex');
}

function workflowRoleAttempt(plan:RuntimeWorkflowRolePlan,expectedRevision:number,intent:RuntimeWorkflowRoleIntent) {
  if(!Number.isSafeInteger(expectedRevision)||expectedRevision<1||!intent||typeof intent.operationId!=='string'
    ||!intent.operationId.trim()||intent.operationId.length>256||typeof intent.requestDigest!=='string'
    ||!/^[a-f0-9]{64}$/u.test(intent.requestDigest)
    ||intent.requestDigest!==createHash('sha256').update(canonical({plan,expectedRevision})).digest('hex'))
    throw new WorkflowRolePlanNotCommittedError('INVALID_ARGUMENT','Original workflow role intent invalid');
  return {version:1,parentTaskId:plan.parentTaskId,operationId:intent.operationId,requestDigest:intent.requestDigest,
    planSha256:createHash('sha256').update(canonical(plan)).digest('hex'),subtasks:plan.roles.map(role=>{
      const d=role.definition;
      return {subtaskId:d.subtaskId,bindingSha256:workflowRoleBindingDigest({...d,
        roleLabel:d.roleLabel?.trim()||DEFAULT_ROLE_LABELS[d.role],parentTaskId:plan.parentTaskId,parentDeadline:plan.deadline})};
    })};
}

function toolInputDigest(taskId: string, payload: {
  toolName: string; toolVersion: string; arguments: Record<string, unknown>; scopeRef: string;
}): string {
  return createHash('sha256').update(canonical({taskId, payload})).digest('hex');
}

function requireText(value: string, name: string): string {
  if (!value.trim()) throw new RuntimeError('INVALID_ARGUMENT', name + ' must not be empty');
  return value;
}

function parseTime(value: string, name: string): number {
  const result = Date.parse(value);
  if (!Number.isFinite(result)) throw new RuntimeError('INVALID_ARGUMENT', name + ' must be an ISO 8601 time');
  return result;
}

function taskFromRow(row: TaskRow): TaskSnapshot {
  const snapshot: TaskSnapshot = {
    taskId: row.task_id,
    state: row.state,
    revision: row.revision,
    updatedAt: row.updated_at,
    steps: JSON.parse(row.steps_json) as TaskSnapshot['steps'],
    evidenceRefs: JSON.parse(row.evidence_refs_json) as string[],
    goal: row.goal,
    conversationId: row.conversation_id,
    attachmentRefs: JSON.parse(row.attachment_refs_json) as string[]
  };
  if (row.result_summary !== null) snapshot.resultSummary = row.result_summary;
  if (row.error_json !== null) snapshot.error = JSON.parse(row.error_json) as TaskError;
  if (row.cancel_requested === 1) snapshot.cancelRequested = true;
  validateContract('snapshot', snapshot);
  return snapshot;
}

function scheduleFromRow(row: ScheduleRow): ScheduleSnapshot {
  const schedule: ScheduleSnapshot = {
    scheduleId: row.schedule_id,
    goal: row.goal,
    conversationId: row.conversation_id,
    runAt: row.run_at,
    timeZone: row.time_zone,
    missedRunPolicy: row.missed_run_policy,
    taskIdempotencyKey: row.task_idempotency_key,
    status: row.status
  };
  if (row.task_id !== null) schedule.taskId = row.task_id;
  return schedule;
}

export class TaskRuntime implements TaskPort, EventPort, SchedulerPort {
  /** Host metadata shares this SQLite; this port is never registered as a wire operation. */
  bindTrustedHostState(namespace:string) {return bindHostStateStore(this.db,namespace);}

  /** Trusted host only. The guard and complete-value CAS share the same SQLite
   * write transaction as Policy grants and original TaskRuntime checkpoints.
   * The guard must synchronously read current authorities and must not mutate. */
  compareAndSetTrustedHostStateGuarded(namespace:string,key:string,expectedRevision:number|undefined,next:unknown,
    guard:()=>void):boolean {
    if(typeof guard!=='function')throw new RuntimeError('INVALID_ARGUMENT','Synchronous host authorization guard required');
    return this.transaction(()=>{
      const result:unknown=guard();
      if(result!==undefined){void Promise.resolve(result).catch(()=>undefined);
        throw new RuntimeError('UNAUTHORIZED','Host authorization guard must be synchronous');}
      return createRuntimeAtomicStatePort(this,namespace).compareAndSet(key,expectedRevision,next);
    });
  }
  readonly policy: AuthorizationPolicy;
  private readonly db: DatabaseSync;
  private readonly competitionLoopReads=new WeakMap<object,CompetitionLoopReadSnapshot>();
  private readonly now: () => Date;
  private readonly idFactory: () => string;
  private readonly toolGateway: RuntimeToolGateway | undefined;
  private readonly sessionRef = 'runtime-' + randomUUID();
  private readonly active = new Map<string, AbortController>();
  private readonly runtimeToolTracking = new Set<string>();
  private readonly activeToolExecutions = new Map<string,string>();
  private activitySequence = 0;
  private readonly activityListeners = new Set<(event: TaskActivityEvent) => void>();
  private readonly transcripts = new Map<string, TaskTranscript>();
  private readonly unflushedDeltas = new Map<string, number>();
  private approvalExpiryTimer: ReturnType<typeof setTimeout> | undefined;
  private readonly onApprovalsExpired: RuntimeOptions['onApprovalsExpired'];
  private readonly onTaskFailed: RuntimeOptions['onTaskFailed'];
  private readonly onTaskTerminal: RuntimeOptions['onTaskTerminal'];
  private closed = false;

  /** Trusted host handoff observation only; Policy remains the authorization source. */
  isToolExecutionActive(record:Pick<ToolExecutionRecord,'taskId'|'evidenceId'|'inputDigest'>):boolean {
    const current=this.activeToolExecutions.get(JSON.stringify([record.taskId,record.evidenceId]));
    return current!==undefined && current===record.inputDigest;
  }

  /** Process-local workers. The desktop brake aborts these before it returns. */
  activeTaskIds(): string[] {return [...this.active.keys()];}

  private operatorBrakeStore() {return this.bindTrustedHostState(OPERATOR_BRAKE_NAMESPACE);}

  private readOperatorBrake(): {paused?: boolean} | undefined {
    const value = this.operatorBrakeStore().get('record');
    return value && typeof value === 'object' && !Array.isArray(value) ? value as {paused?: boolean} : undefined;
  }

  /** Durable across process restart. The desktop brake is the writer of the full record. */
  isOperatorPaused(): boolean {return this.readOperatorBrake()?.paused === true;}

  /** Trusted host only. Merges the flag into the existing brake record. */
  setOperatorPause(paused: boolean): void {
    if (typeof paused !== 'boolean') throw new RuntimeError('INVALID_ARGUMENT', 'Operator pause must be boolean');
    const current = this.readOperatorBrake() ?? {};
    this.operatorBrakeStore().set('record', {...current, version: 1, paused, holds: Array.isArray((current as {holds?: unknown}).holds) ? (current as {holds: unknown[]}).holds : []});
  }

  /**
   * Stop one live task without making cancellation terminal.
   * The existing task checkpoint is kept, and operator-brake:v1 records the hold
   * so resumeOperatorHold can reopen it. In-flight tool calls see the worker AbortSignal.
   */
  holdForOperatorPause(taskId: string): TaskSnapshot {
    const held = this.transaction(() => {
      const task = this.getTask(taskId);
      if (terminal.has(task.state) || task.cancelRequested || task.state === 'cancelling') return task;
      const cursor = this.loadCheckpoint(taskId, 'competition-loop') ?? this.loadCheckpoint(taskId, 'agent-loop');
      const existing = this.loadCheckpoint(taskId, OPERATOR_BRAKE_CHECKPOINT) as {
        version?: string; taskId?: string; originalState?: TaskState; originalRevision?: number; heldAt?: string; cursor?: unknown;
      } | undefined;
      if (!operatorHoldStates.has(task.state)) {
        if (task.state === 'waiting_reconciliation' && existing?.version === '1.0' && existing.taskId === taskId) {
          if (cursor !== undefined && existing.cursor === undefined) {
            this.saveCheckpoint(taskId, OPERATOR_BRAKE_CHECKPOINT, {...existing, cursor});
          }
        }
        return this.getTask(taskId);
      }
      this.saveCheckpoint(taskId, OPERATOR_BRAKE_CHECKPOINT, {
        version: '1.0', taskId, originalState: task.state, originalRevision: task.revision, heldAt: this.timestamp(),
        ...(cursor === undefined ? {} : {cursor}),
      });
      return this.updateTask(taskId, 'waiting_reconciliation', {
        error: {code: 'RESULT_UNKNOWN', message: 'Operator pause held the task at its checkpoint', retryable: true},
      }, true);
    });
    this.active.get(taskId)?.abort();
    return structuredClone(held);
  }

  /** Tasks parked by the operator brake and still waiting to continue. */
  listOperatorHolds(): TaskSnapshot[] {
    const items: TaskSnapshot[] = [];
    let before: number | undefined;
    for (let page = 0; page < 20; page += 1) {
      const result = this.listTaskCheckpointPage({
        limit: 100, states: ['waiting_reconciliation'],
        ...(before === undefined ? {} : {beforeSequence: before}),
      }, [OPERATOR_BRAKE_CHECKPOINT]);
      items.push(...result.items.filter(task => task.cancelRequested !== true
        && this.loadCheckpoint(task.taskId, OPERATOR_BRAKE_CHECKPOINT) !== undefined));
      if (result.nextBeforeSequence === undefined) break;
      before = result.nextBeforeSequence;
    }
    return items;
  }

  /**
   * Reopen a held task onto the existing resume path.
   * Confirmed reads stay. A read aborted by this pause can continue.
   * An in-flight write stays in reconciliation and is not replayed.
   */
  resumeOperatorHold(taskId: string): TaskSnapshot {
    return structuredClone(this.transaction(() => {
      const task = this.getTask(taskId);
      const marker = this.loadCheckpoint(taskId, OPERATOR_BRAKE_CHECKPOINT) as {version?: string; taskId?: string} | undefined;
      if (!marker || marker.version !== '1.0' || marker.taskId !== taskId) {
        throw new RuntimeError('NOT_FOUND', 'Operator pause checkpoint is missing');
      }
      if (this.isOperatorPaused() || task.cancelRequested || task.state !== 'waiting_reconciliation' || this.active.has(taskId)) {
        throw new RuntimeError('REVISION_CONFLICT', 'Paused task cannot resume');
      }
      const deadline = this.loadCheckpoint(taskId, 'application-deadline');
      if (typeof deadline === 'string' && Date.parse(deadline) <= this.now().getTime()) {
        throw new RuntimeError('TIMEOUT', 'Original task deadline cannot be extended for continuation');
      }
      if (this.loadCheckpoint(taskId, 'competition-cloud-unknown') || this.loadCheckpoint(taskId, 'competition-cloud-inflight')) {
        throw new RuntimeError('UNAUTHORIZED', 'Cloud result is unknown');
      }
      const descriptors = this.toolGateway?.list() ?? [];
      for (const record of this.readToolExecutions(taskId)) {
        if (record.state === 'confirmed' && record.executionStarted && record.policyDecision === 'allow'
          && this.loadCheckpoint(taskId, 'tool-result-' + record.evidenceId) !== undefined) continue;
        const descriptor = descriptors.find(item => item.name === record.toolName && item.version === record.toolVersion);
        const read = descriptor?.sideEffect === 'read';
        const cancelled = record.state === 'failed' && record.errorCode === 'CANCELLED';
        const abandonedRead = read && record.state === 'started' && !this.isToolExecutionActive(record);
        if ((read && cancelled) || abandonedRead || (!record.executionStarted && cancelled)) continue;
        throw new RuntimeError('UNAUTHORIZED', 'In-flight write still needs reconciliation before resume');
      }
      return this.updateTask(taskId, 'waiting_approval', {error: null}, false);
    }));
  }

  /** Process-local activity; startup recovery must never adopt a live worker. */
  isTaskActive(taskId:string):boolean {
    requireText(taskId,'taskId');
    return this.active.has(taskId) || [...this.activeToolExecutions.keys()].some(key=>JSON.parse(key)[0]===taskId);
  }

  /** Trusted recovery metadata only; no additional wire operation. */
  listCheckpointKeys(taskId:string):string[] {
    this.getTask(taskId);
    return (this.db.prepare('SELECT checkpoint_key FROM task_checkpoints WHERE task_id = ? ORDER BY checkpoint_key')
      .all(taskId) as unknown as {checkpoint_key:string}[]).map(row=>row.checkpoint_key);
  }

  readToolDescriptors():ToolDescriptor[] {return structuredClone(this.toolGateway?.list()??[]);}

  constructor(path: string, options: RuntimeOptions = {}) {
    this.db = openStorage(path, RUNTIME_MIGRATIONS);
    this.now = options.now ?? (() => new Date());
    this.idFactory = options.idFactory ?? randomUUID;
    this.policy = new AuthorizationPolicy(new SqliteAuthorizationStore(this.db));
    this.toolGateway = options.createToolGateway?.(this.policy) ?? options.toolGateway;
    this.onApprovalsExpired = options.onApprovalsExpired;
    this.onTaskFailed = options.onTaskFailed;
    this.onTaskTerminal = options.onTaskTerminal;
    this.expirePendingApprovals();
    if (!this.db.prepare('SELECT 1 FROM assistants LIMIT 1').get()) {
      this.ensureAssistants();
    }
    if (!this.db.prepare('SELECT 1 FROM workers LIMIT 1').get()) {
      this.ensureWorkers();
    }
  }

  /** Trusted host only; provisioning never clears an existing graph. */
  provisionCoordinationStore(namespace: string): AtomicCoordinationStorePort {
    return bindCoordinationStore(this.db, namespace, true);
  }

  /** Does not provision: missing graphs report NOT_FOUND when used. */
  bindCoordinationStore(namespace: string): AtomicCoordinationStorePort {
    return bindCoordinationStore(this.db, namespace, false);
  }

  /** Trusted host only; provisions the graph without publishing a Runtime capability. */
  provisionFactProjectionStore(namespace: string): FactProjectionStore {
    bindCoordinationStore(this.db, namespace, true);
    return bindFactProjectionStore(this.db, namespace);
  }

  /** Does not provision: projection or pending reads report NOT_FOUND for a missing graph. */
  bindFactProjectionStore(namespace: string): FactProjectionStore {
    return bindFactProjectionStore(this.db, namespace);
  }

  close(): void {
    if (this.active.size) throw new RuntimeError('REVISION_CONFLICT', 'Cannot close runtime while workers are active');
    this.closed = true;
    clearTimeout(this.approvalExpiryTimer);
    this.db.close();
  }

  private timestamp(): string {
    return this.now().toISOString();
  }

  private transaction<T>(work: () => T): T {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const result = work();
      this.db.exec('COMMIT');
      return result;
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  private taskRow(taskId: string): TaskRow {
    const row = this.db.prepare('SELECT task_id, goal, conversation_id, attachment_refs_json, state, revision, updated_at, steps_json, evidence_refs_json, result_summary, error_json, cancel_requested FROM tasks WHERE task_id = ?').get(taskId) as unknown as TaskRow | undefined;
    if (!row) throw new RuntimeError('NOT_FOUND', 'Task not found');
    return row;
  }

  getTask(taskId: string): TaskSnapshot {
    return this.publicTask(taskFromRow(this.taskRow(requireText(taskId, 'taskId'))));
  }

  private publicTask(task:TaskSnapshot):TaskSnapshot {
    if(this.loadCheckpoint(task.taskId,'private-copy-erasure')!==undefined) {
      const masked={...task,goal:'[private-derived body withheld]',steps:[],attachmentRefs:[]};
      delete masked.resultSummary;delete masked.error;
      return structuredClone(masked);
    }
    return structuredClone(task);
  }

  private snapshotSequence(): number {
    const row = this.db.prepare('SELECT COALESCE(MAX(sequence), 0) AS sequence FROM task_events').get() as {sequence: number};
    return row.sequence;
  }

  listTasks(input: {conversationId?: string; states?: TaskState[]; beforeSequence?: number; snapshotSequence?: number; limit?: number}): Result<'task.list'> {
    return this.selectTaskPage(input);
  }

  /** Includes incomplete turns so a newer cancellation or change of subject is never skipped. */
  previousConversationTaskId(conversationId:string,beforeTaskId?:string):string|undefined {
    const id=requireText(conversationId,'conversationId');
    const cutoff=beforeTaskId===undefined?this.snapshotSequence()+1:
      (this.db.prepare("SELECT sequence FROM task_events WHERE type='task.created' AND task_id=?").get(beforeTaskId) as {sequence:number}|undefined)?.sequence;
    if(cutoff===undefined)return undefined;
    return (this.db.prepare("SELECT t.task_id FROM tasks t JOIN task_events e ON e.task_id=t.task_id AND e.type='task.created' WHERE t.conversation_id=? AND e.sequence<? ORDER BY e.sequence DESC LIMIT 1")
      .get(id,cutoff) as {task_id:string}|undefined)?.task_id;
  }

  /** Latest task that stored this checkpoint field. Callers still have to check the binding. */
  findLatestCheckpointValue(checkpointKey: string, jsonField: string, value: string): string | undefined {
    if (!/^[a-zA-Z][a-zA-Z0-9_-]{0,40}$/.test(jsonField)) throw new RuntimeError('INVALID_ARGUMENT', 'checkpoint field is invalid');
    const row = this.db.prepare(`SELECT task_id FROM task_checkpoints WHERE checkpoint_key = ? AND json_valid(value_json) AND json_extract(value_json, '$.' || ?) = ? ORDER BY updated_at DESC LIMIT 1`)
      .get(requireText(checkpointKey, 'checkpoint key'), jsonField, value) as {task_id: string} | undefined;
    return row?.task_id;
  }

  /** Host-only candidate selection. Checkpoint presence is only a query filter; callers must
   * still validate the original binding/identity before treating a candidate as a child. */
  listTaskCheckpointPage(input:Parameters<TaskRuntime['listTasks']>[0],checkpointKeys:string[],parentTaskIds?:readonly string[]):Result<'task.list'> {
    if(!Array.isArray(checkpointKeys)||!checkpointKeys.length||checkpointKeys.length>8
      ||checkpointKeys.some(key=>typeof key!=='string'||!key||key.length>128))
      throw new RuntimeError('INVALID_ARGUMENT','Invalid checkpoint candidate keys');
    if(parentTaskIds!==undefined&&(!Array.isArray(parentTaskIds)||parentTaskIds.length>100
      ||parentTaskIds.some(id=>typeof id!=='string'||!id.trim()||id.trim()!==id||id.length>512)
      ||new Set(parentTaskIds).size!==parentTaskIds.length))
      throw new RuntimeError('INVALID_ARGUMENT','Invalid parent checkpoint scope');
    return this.selectTaskPage(input,checkpointKeys,parentTaskIds);
  }

  private selectTaskPage(input:Parameters<TaskRuntime['listTasks']>[0],checkpointKeys?:string[],parentTaskIds?:readonly string[]):Result<'task.list'> {
    const limit = input.limit ?? 50;
    const latestSequence = this.snapshotSequence();
    const snapshotSequence = input.snapshotSequence ?? latestSequence;
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100) throw new RuntimeError('INVALID_ARGUMENT', 'limit must be between 1 and 100');
    if (!Number.isSafeInteger(snapshotSequence) || snapshotSequence < 0 || snapshotSequence > latestSequence) throw new RuntimeError('INVALID_ARGUMENT', 'Invalid snapshot sequence');
    const clauses = ["e.type = 'task.created'", 'e.sequence <= ?'];
    const params: SQLInputValue[] = [snapshotSequence];
    if (input.beforeSequence !== undefined) { clauses.push('e.sequence < ?'); params.push(input.beforeSequence); }
    if (input.conversationId !== undefined) { clauses.push('t.conversation_id = ?'); params.push(requireText(input.conversationId, 'conversationId')); }
    if (input.states?.length) { clauses.push(`t.state IN (${input.states.map(() => '?').join(', ')})`); params.push(...input.states); }
    if(checkpointKeys){
      const checkpointClauses=[`checkpoint_key IN (${checkpointKeys.map(()=>'?').join(',')})`];params.push(...checkpointKeys);
      if(parentTaskIds!==undefined){
        checkpointClauses.push(parentTaskIds.length?`json_extract(value_json,'$.parentTaskId') IN (${parentTaskIds.map(()=>'?').join(',')})`:'0');
        params.push(...parentTaskIds);
      }
      clauses.push(`t.task_id IN (SELECT task_id FROM task_checkpoints WHERE ${checkpointClauses.join(' AND ')})`);
    }
    const rows = this.db.prepare(`SELECT t.task_id, t.goal, t.conversation_id, t.attachment_refs_json, t.state, t.revision, t.updated_at, t.steps_json, t.evidence_refs_json, t.result_summary, t.error_json, t.cancel_requested, e.sequence AS created_sequence FROM tasks t JOIN task_events e ON e.task_id = t.task_id WHERE ${clauses.join(' AND ')} ORDER BY e.sequence DESC LIMIT ?`).all(...params, limit + 1) as unknown as Array<TaskRow & {created_sequence: number}>;
    const more = rows.length > limit;
    const page = rows.slice(0, limit);
    return {items: page.map(row=>this.publicTask(taskFromRow(row))), snapshotSequence, ...(more ? {nextBeforeSequence: page.at(-1)!.created_sequence} : {})};
  }

  /** Host-only display pagination. Full task/Evidence history stays in SQLite; the frozen
   * conversation.list response and task.list cursor semantics are not changed. */
  readTaskDisplayPage(input: {conversationId?: string; snapshotSequence?: number; limit?: number;
    before?: {createdAt:string;key:string}; after?: {createdAt:string;key:string}} = {}): {
      items: Array<TaskSnapshot & {createdAt:string}>; snapshotSequence:number; hasMore:boolean;
    } {
    const limit=input.limit??40,latest=this.snapshotSequence(),snapshotSequence=input.snapshotSequence??latest;
    if(!Number.isSafeInteger(limit)||limit<1||limit>100)throw new RuntimeError('INVALID_ARGUMENT','Invalid display page limit');
    if(!Number.isSafeInteger(snapshotSequence)||snapshotSequence<0||snapshotSequence>latest)
      throw new RuntimeError('INVALID_ARGUMENT','Invalid display snapshot sequence');
    if(input.before&&input.after)throw new RuntimeError('INVALID_ARGUMENT','Conflicting display cursors');
    const cursor=input.before??input.after;
    if(cursor&&(typeof cursor.createdAt!=='string'||!Number.isFinite(Date.parse(cursor.createdAt))
      ||typeof cursor.key!=='string'||cursor.key.length>512))throw new RuntimeError('INVALID_ARGUMENT','Invalid display cursor');
    const clauses=["e.type='task.created'",'e.sequence<=?'],params:SQLInputValue[]=[snapshotSequence];
    if(input.conversationId!==undefined){clauses.push('t.conversation_id=?');params.push(requireText(input.conversationId,'conversationId'));}
    if(cursor){const comparison=input.after?'>':'<';clauses.push(`(e.occurred_at ${comparison} ? OR (e.occurred_at=? AND ('task:'||t.task_id) ${comparison} ?))`);
      params.push(cursor.createdAt,cursor.createdAt,cursor.key);}
    const order=input.after?'ASC':'DESC';params.push(limit+1);
    // Start with the ordered creation index. Joining from conversation_id first makes SQLite
    // materialize/sort every matching body before LIMIT (52ms for the 10k synthetic fixture).
    const rows=this.db.prepare(`SELECT t.*,e.occurred_at AS display_created_at FROM task_events e INDEXED BY task_events_created_display JOIN tasks t ON t.task_id=e.task_id
      WHERE ${clauses.join(' AND ')} ORDER BY e.occurred_at ${order},e.task_id ${order} LIMIT ?`).all(...params) as unknown as Array<TaskRow&{display_created_at:string}>;
    return {items:rows.slice(0,limit).map(row=>({...this.publicTask(taskFromRow(row)),createdAt:row.display_created_at})),
      snapshotSequence,hasMore:rows.length>limit};
  }

  listConversations(input: {conversationId?: string; beforeSequence?: number; snapshotSequence?: number; limit?: number}): Result<'conversation.list'> {
    const limit = input.limit ?? 20;
    const latestSequence = this.snapshotSequence();
    const snapshotSequence = input.snapshotSequence ?? latestSequence;
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100) throw new RuntimeError('INVALID_ARGUMENT', 'limit must be between 1 and 100');
    if (!Number.isSafeInteger(snapshotSequence) || snapshotSequence < 0 || snapshotSequence > latestSequence) throw new RuntimeError('INVALID_ARGUMENT', 'Invalid snapshot sequence');
    const conversationId = input.conversationId === undefined ? undefined : requireText(input.conversationId, 'conversationId');
    const params:SQLInputValue[]=[snapshotSequence];
    if(conversationId!==undefined)params.push(conversationId);
    if(input.beforeSequence!==undefined)params.push(input.beforeSequence);
    params.push(limit+1);
    // Select conversation identities in SQL first. Only the selected conversations hydrate full
    // tasks; the existing wire still returns their complete history for compatibility.
    const candidates=this.db.prepare(`SELECT t.conversation_id,MAX(e.sequence) AS sequence FROM tasks t JOIN task_events e ON e.task_id=t.task_id AND e.type='task.created'
      WHERE e.sequence<=? ${conversationId!==undefined?'AND t.conversation_id=?':''} GROUP BY t.conversation_id
      ${input.beforeSequence!==undefined?'HAVING MAX(e.sequence)<?':''} ORDER BY sequence DESC LIMIT ?`).all(...params) as unknown as Array<{conversation_id:string;sequence:number}>;
    const more=candidates.length>limit,page=candidates.slice(0,limit);
    return {items:page.map(entry=>{
      const rows=this.db.prepare("SELECT t.* FROM tasks t JOIN task_events e ON e.task_id=t.task_id AND e.type='task.created' WHERE t.conversation_id=? AND e.sequence<=? ORDER BY e.sequence")
        .all(entry.conversation_id,snapshotSequence) as unknown as TaskRow[];
      const tasks=rows.map(row=>this.publicTask(taskFromRow(row)));
      return {conversationId:entry.conversation_id,updatedAt:tasks.reduce((latest,task)=>task.updatedAt>latest?task.updatedAt:latest,tasks[0]!.updatedAt),taskCount:tasks.length,tasks};
    }),snapshotSequence,...(more?{nextBeforeSequence:page.at(-1)!.sequence}:{})};
  }

  listApprovals(input: {approvalId?: string; taskId?: string; state?: 'pending' | 'allowed' | 'denied'; beforeRowId?: number; limit?: number}): Result<'approval.list'> {
    this.expirePendingApprovals();
    const limit = input.limit ?? 50;
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100) throw new RuntimeError('INVALID_ARGUMENT', 'limit must be between 1 and 100');
    const clauses: string[] = []; const params: SQLInputValue[] = [];
    if (input.approvalId !== undefined) { clauses.push('approval_id = ?'); params.push(requireText(input.approvalId, 'approvalId')); }
    if (input.taskId !== undefined) { clauses.push('task_id = ?'); params.push(requireText(input.taskId, 'taskId')); }
    if (input.state !== undefined) { clauses.push("json_extract(value_json, '$.state') = ?"); params.push(input.state); }
    if (input.beforeRowId !== undefined) { clauses.push('rowid < ?'); params.push(input.beforeRowId); }
    const where = clauses.length ? ' WHERE ' + clauses.join(' AND ') : '';
    const rows = this.db.prepare(`SELECT rowid, value_json FROM tool_approvals${where} ORDER BY rowid DESC LIMIT ?`).all(...params, limit + 1) as Array<{rowid: number; value_json: string}>;
    const approvals = rows.map(row => ({rowId: row.rowid, value: JSON.parse(row.value_json) as ToolApproval}));
    const more = approvals.length > limit; const page = approvals.slice(0, limit);
    return {items: page.map(({value}) => ({approvalId: value.approvalId, taskId: value.taskId, revision: value.revision, action: value.toolName, scopes: [...value.scopes], expiresAt: value.expiresAt, state: value.state, argumentsDigest: value.argumentsDigest, argumentSummary: 'redacted' as const})), snapshotSequence: this.snapshotSequence(), ...(more ? {nextBeforeRowId: page.at(-1)!.rowId} : {})};
  }

  readConversationHistory(conversationId: string, beforeTaskId: string | undefined, limit = 20): ConversationTurn[] {
    const normalizedConversationId = requireText(conversationId, 'conversationId');
    const normalizedTaskId = beforeTaskId === undefined ? undefined : requireText(beforeTaskId, 'beforeTaskId');
    if (!Number.isInteger(limit) || limit <= 0) throw new Error('limit must be a positive integer');

    if(normalizedTaskId)this.getTask(normalizedTaskId);
    const currentEvent = normalizedTaskId ? this.db.prepare(
      `SELECT sequence FROM task_events
       WHERE task_id = ? AND type = 'task.created'
       ORDER BY sequence ASC LIMIT 1`,
    ).get(normalizedTaskId) as {sequence?: number} | undefined : {sequence:this.snapshotSequence()+1};
    if (!currentEvent || typeof currentEvent.sequence !== 'number') return [];

    const rows = this.db.prepare(
      `SELECT t.task_id AS taskId, t.goal, t.result_summary AS resultSummary
       FROM tasks t
       JOIN task_events e ON e.task_id = t.task_id AND e.type = 'task.created'
       WHERE t.conversation_id = ?
         AND t.state = 'succeeded'
         AND t.result_summary IS NOT NULL
         AND e.sequence < ?
       ORDER BY e.sequence DESC LIMIT ?`,
    ).all(normalizedConversationId, currentEvent.sequence, limit) as unknown as ConversationTurn[];

    return rows.reverse().filter(row=>!['private-copy-erasure','private-memory:consumption:v1','private-derived-output','knowledge-recheck-result']
      .some(key=>this.loadCheckpoint(row.taskId,key)!==undefined)).map(row => ({
      taskId: row.taskId,
      goal: row.goal,
      resultSummary: row.resultSummary,
    }));
  }

  /** Host-only conversation source at the original task cutoff; never a new wire operation. */
  readConversationContextHistory(conversationId:string,beforeTaskId?:string):Array<{
    taskId:string;goal:string;state:TaskState;createdAt:string;resultSummary?:string}> {
    requireText(conversationId,'conversationId');
    if(beforeTaskId)this.getTask(beforeTaskId);
    const cutoff=beforeTaskId ? (this.db.prepare("SELECT sequence FROM task_events WHERE task_id=? AND type='task.created' ORDER BY sequence LIMIT 1")
      .get(beforeTaskId) as {sequence:number}|undefined)?.sequence : this.snapshotSequence()+1;
    if(cutoff===undefined)return [];
    const rows=this.db.prepare(`SELECT t.task_id AS taskId,t.goal,e.occurred_at AS createdAt,
      (SELECT s.payload_json FROM task_events s WHERE s.task_id=t.task_id AND s.sequence < ?
        AND s.type IN ('task.created','task.state_changed') ORDER BY s.sequence DESC LIMIT 1) AS snapshot
      FROM tasks t JOIN task_events e ON e.task_id=t.task_id AND e.type='task.created'
      WHERE t.conversation_id=? AND e.sequence < ? ORDER BY e.sequence`).all(cutoff,conversationId,cutoff) as unknown as
      Array<{taskId:string;goal:string;createdAt:string;snapshot:string}>;
    return rows.filter(row=>!['private-copy-erasure','private-memory:consumption:v1','private-derived-output','knowledge-recheck-result']
      .some(key=>this.loadCheckpoint(row.taskId,key)!==undefined)).map(row=>{
        const snapshot=JSON.parse(row.snapshot) as TaskSnapshot;
        return {taskId:row.taskId,goal:row.goal,createdAt:row.createdAt,state:snapshot.state,
          ...(snapshot.state==='succeeded'&&snapshot.resultSummary ? {resultSummary:snapshot.resultSummary} : {})};
      });
  }

  /** Host-only metadata inventory. Descendants are copies, never inherited consumption licenses. */
  listBindings(input:{limit?:number;afterTaskId?:string}={}):{items:{taskId:string;binding:Record<string,unknown>}[];nextAfterTaskId?:string} {
    const limit=input.limit??100;
    if(!Number.isSafeInteger(limit)||limit<1||limit>100)throw new RuntimeError('INVALID_ARGUMENT','Invalid binding page size');
    const rows=this.db.prepare("SELECT task_id, checkpoint_key, value_json FROM task_checkpoints WHERE checkpoint_key IN ('private-memory:consumption:v1','subtask-parent') ORDER BY task_id")
      .all() as {task_id:string;checkpoint_key:string;value_json:string}[];
    const bindings=new Map<string,Record<string,unknown>>();
    const parents=new Map<string,string>();
    for(const row of rows) {
      const value=JSON.parse(row.value_json) as Record<string,unknown>;
      if(row.checkpoint_key==='subtask-parent' && typeof value.parentTaskId==='string')parents.set(row.task_id,value.parentTaskId);
      else if(row.checkpoint_key==='private-memory:consumption:v1') {
        if(value.taskId!==row.task_id || value.destination!=='agentarts')throw new RuntimeError('REVISION_CONFLICT','Invalid private copy binding');
        bindings.set(row.task_id,value);
      }
    }
    for(const [child,parent] of parents) {
      if(bindings.has(child))continue;
      let ancestor:string|undefined=parent;
      const seen=new Set([child]);
      while(ancestor && !seen.has(ancestor)) {
        seen.add(ancestor);
        const binding=bindings.get(ancestor);
        if(binding) {bindings.set(child,{...binding,taskId:child,derivedFromTaskId:ancestor,copyOnly:true});break;}
        ancestor=parents.get(ancestor);
      }
    }
    const entries=[...bindings].sort(([a],[b])=>a<b?-1:a>b?1:0)
      .filter(([id])=>input.afterTaskId===undefined||id>input.afterTaskId);
    const items=entries.slice(0,limit).map(([taskId,binding])=>({taskId,binding:structuredClone(binding)}));
    return {items,...(entries.length>limit?{nextAfterTaskId:items.at(-1)!.taskId}:{})};
  }

  readCopyErasureReceipt(taskId:string):{taskId:string;factId:string;bindingDigest:string;state:'purged'}|undefined {
    const marker=this.loadCheckpoint(taskId,'private-copy-erasure') as {taskId:string;factId:string;bindingDigest:string;state:string}|undefined;
    if(!marker || marker.state!=='purged')return undefined;
    const current=this.privateCopyIdentity(taskId);
    if(marker.taskId!==taskId || marker.factId!==current.factId || marker.bindingDigest!==current.bindingDigest)return undefined;
    return {taskId,factId:marker.factId,bindingDigest:marker.bindingDigest,state:'purged'};
  }

  private privateCopyIdentity(taskId:string):{factId:string;bindingDigest:string} {
    let afterTaskId:string|undefined;
    for(;;) {
      const page=this.listBindings({limit:100,...(afterTaskId?{afterTaskId}:{})});
      const item=page.items.find(item=>item.taskId===taskId);
      if(item) {
        const fact=item.binding.fact as {ref?:{id?:unknown}}|undefined;
        if(typeof fact?.ref?.id!=='string')throw new RuntimeError('REVISION_CONFLICT','Invalid private fact identity');
        return {factId:fact.ref.id,bindingDigest:createHash('sha256').update(JSON.stringify(item.binding)).digest('hex')};
      }
      if(!page.nextAfterTaskId)throw new RuntimeError('NOT_FOUND','Private copy binding not found');
      afterTaskId=page.nextAfterTaskId;
    }
  }

  /** Redacts bodies in the original database, retaining authorization/execution/Evidence metadata. */
  eraseTaskCopies(input:{taskId:string;factId:string;bindingDigest:string;deadline:string;signal:AbortSignal;externalCopiesPurged?:boolean}):{state:'withheld'|'purged'} {
    if(input.signal.aborted || !Number.isFinite(Date.parse(input.deadline)) || this.now().getTime()>=Date.parse(input.deadline)) {
      throw new RuntimeError('CANCELLED','Copy erasure cancelled or expired');
    }
    const identity=this.privateCopyIdentity(input.taskId);
    if(identity.factId!==input.factId||identity.bindingDigest!==input.bindingDigest)throw new RuntimeError('REVISION_CONFLICT','Copy binding changed');
    return this.transaction(()=> {
      const task=this.getTask(input.taskId);
      const pending=!['succeeded','failed','cancelled'].includes(task.state)
        || input.externalCopiesPurged===false
        || this.readToolExecutions(input.taskId).some(record=>record.state==='started'||record.state==='unknown');
      const state=pending?'withheld':'purged';
      this.saveCheckpoint(input.taskId,'private-copy-erasure',{taskId:input.taskId,...identity,state});
      if(pending)return {state};
      // Metadata-only allowlist: unknown checkpoint bodies are conservatively removed.
      const rows=this.db.prepare('SELECT checkpoint_key,value_json FROM task_checkpoints WHERE task_id=?').all(input.taskId) as {checkpoint_key:string;value_json:string}[];
      const preserved=/^(private-memory:consumption:v1|private-copy-erasure|application-profile|application-deadline|subtask-execution-binding|subtask-coordination-binding|windows-host-attempt:|trusted-readback-evidence:)/u;
      for(const row of rows) {
        if(preserved.test(row.checkpoint_key))continue;
        if(row.checkpoint_key==='subtask-parent') {
          const {parentTaskId,subtaskId}=JSON.parse(row.value_json) as {parentTaskId:string;subtaskId:string};
          this.db.prepare('UPDATE task_checkpoints SET value_json=? WHERE task_id=? AND checkpoint_key=?')
            .run(JSON.stringify({parentTaskId,subtaskId,redacted:true}),input.taskId,row.checkpoint_key);
          continue;
        }
        this.db.prepare('UPDATE task_checkpoints SET value_json=? WHERE task_id=? AND checkpoint_key=?')
          .run(JSON.stringify({redacted:true,bodyDigest:createHash('sha256').update(row.value_json).digest('hex')}),input.taskId,row.checkpoint_key);
      }
      this.db.prepare('UPDATE tasks SET goal=?,result_summary=NULL,error_json=NULL,steps_json=? WHERE task_id=?')
        .run('[private-derived body erased]','[]',input.taskId);
      this.transcripts.delete(input.taskId);
      this.unflushedDeltas.delete(input.taskId);
      const events=this.db.prepare('SELECT sequence,type,payload_json FROM task_events WHERE task_id=?').all(input.taskId) as {sequence:number;type:Event['type'];payload_json:string}[];
      for(const event of events)this.db.prepare('UPDATE task_events SET payload_json=? WHERE sequence=?')
        .run(JSON.stringify(this.redactEventBody(event.type,JSON.parse(event.payload_json))),event.sequence);
      this.db.prepare('UPDATE task_idempotency SET input_json=? WHERE task_id=?')
        .run(JSON.stringify({redacted:true,taskId:input.taskId}),input.taskId);
      return {state};
    });
  }

  private redactEventBody(type:Event['type'],body:unknown):unknown {
    if(['task.created','task.state_changed','task.completed','task.failed','task.cancelled'].includes(type)) {
      const task=body as TaskSnapshot;
      const redacted={...task,goal:'[private-derived body withheld]',steps:[],attachmentRefs:[]};
      delete redacted.resultSummary;delete redacted.error;
      return redacted;
    }
    if(type==='task.progress')return {...body as object,label:'[private-derived progress withheld]'};
    // Other events contain ids, counts and states, never arbitrary tool result bodies.
    return body;
  }

  readToolExecutions(taskId: string): ToolExecutionRecord[] {
    this.getTask(taskId);
    return this.db.prepare('SELECT record_json FROM tool_execution_records WHERE task_id = ? ORDER BY rowid').all(taskId).map(row => JSON.parse(row.record_json as string) as ToolExecutionRecord);
  }

  readEvidence(taskId: string): import('@personal-agent/contracts').ProtocolContracts['evidence'][] {
    const execution=this.readToolExecutions(taskId).map(record => {
      const evidence: import('@personal-agent/contracts').ProtocolContracts['evidence'] = {
        evidenceId: record.evidenceId, kind: 'execution', sourceRef: record.toolName,
        capturedAt: record.finishedAt ?? record.startedAt,
        summary: 'Tool execution ' + record.state + '; policy=' + record.policyDecision
          + (record.reconciliationOutcome ? '; reconciliation=' + record.reconciliationOutcome : ''),
        verification: 'conditional', sensitivity: 'internal',
      };
      validateContract('evidence', evidence);
      return evidence;
    });
    const readback=this.db.prepare("SELECT value_json FROM task_checkpoints WHERE task_id = ? AND checkpoint_key LIKE 'trusted-readback-evidence:%' ORDER BY checkpoint_key")
      .all(taskId).map(row=>{
        const evidence=JSON.parse(row.value_json as string) as import('@personal-agent/contracts').ProtocolContracts['evidence'];
        validateContract('evidence',evidence);return evidence;
      });
    return [...execution,...readback];
  }

  getApproval(approvalId: string): ToolApproval {
    const row = this.db.prepare('SELECT value_json FROM tool_approvals WHERE approval_id = ?').get(approvalId);
    if (!row) throw new RuntimeError('NOT_FOUND', 'Approval not found');
    return JSON.parse(row.value_json as string) as ToolApproval;
  }

  requestToolApproval(approvalId: string, taskId: string, tool: ToolDescriptor, expiresAt: string, argumentsDigest: string): ToolApproval {
    parseTime(expiresAt, 'expiresAt');
    this.expirePendingApprovals();
    const result = this.transaction(() => {
      const existing = this.db.prepare('SELECT value_json FROM tool_approvals WHERE approval_id = ?').get(approvalId);
      if (existing) {
        const approval = JSON.parse(existing.value_json as string) as ToolApproval;
        if (approval.taskId !== taskId || approval.toolName !== tool.name || approval.argumentsDigest !== argumentsDigest) throw new RuntimeError('REVISION_CONFLICT', 'Approval identity conflict');
        return approval;
      }
      if (this.getTask(taskId).state !== 'running') throw new RuntimeError('REVISION_CONFLICT', 'Task is not running');
      const approval: ToolApproval = {approvalId, taskId, toolName: tool.name, scopes: [...tool.requiredScopes], expiresAt, revision: 1, state: 'pending', argumentsDigest};
      this.db.prepare('INSERT INTO tool_approvals (approval_id, task_id, value_json) VALUES (?, ?, ?)').run(approvalId, taskId, JSON.stringify(approval));
      this.updateTask(taskId, 'waiting_approval', {}, true);
      this.emit('approval.requested', {approvalId, taskId, revision: 1, action: tool.name}, taskId);
      return approval;
    });
    this.expirePendingApprovals();
    return this.getApproval(result.approvalId);
  }

  /** Host-question invalidation resolves the same pending approval without issuing a grant. */
  invalidatePendingApproval(approvalId:string,reason:'cancelled'|'stale',cause?:unknown):void {
    // Only fixed local scope errors may become public task errors; arbitrary provider errors can contain private data.
    const nativeUnavailable='当前外部进程隔离后端或原授权不可用，未降级为普通进程';
    const nativeCauses=new Set([
      nativeUnavailable,
      '外部进程隔离宿主已关闭，命令尚未启动（未降级为普通进程）',
      '工作目录或 Node 路径不可用，命令尚未启动（未降级为普通进程）',
      '缺少 Windows 进程沙箱宿主组件或校验失败，命令尚未启动（未降级为普通进程）',
      '当前 Windows 环境不支持 PSEC/AppContainer 隔离 API，命令尚未启动（未降级为普通进程）',
      'Windows 进程隔离自检未通过，命令尚未启动（未降级为普通进程）',
      '工作区配置、权限策略或原授权已变化，命令尚未启动（未降级为普通进程）',
    ]);
    const safeCauses=new Set(['Mail conversation read is outside the active manual batch','Mail page is outside the original manual batch',...nativeCauses]);
    let causeMessage:string|undefined,nativeCauseCode:TaskError['code']|undefined;
    try {
      const message=cause&&typeof cause==='object'?Object.getOwnPropertyDescriptor(cause,'message'):undefined;
      if(message&&Object.hasOwn(message,'value')&&typeof message.value==='string'&&safeCauses.has(message.value)) {
        causeMessage=message.value;
        const code=Object.getOwnPropertyDescriptor(cause,'code');
        if(nativeCauses.has(causeMessage)&&code&&Object.hasOwn(code,'value')&&code.value==='UNSUPPORTED_CAPABILITY')
          nativeCauseCode='UNSUPPORTED_CAPABILITY';
      }
    } catch { /* Untrusted accessors and proxies cannot disclose a provider body or replace invalidation. */ }
    const resolved=this.transaction(()=>{
      const approval=this.getApproval(approvalId);
      if(approval.state!=='pending')return [];
      approval.state='denied';approval.revision++;approval.resolution={actor:'system',reason,resolvedAt:this.timestamp()};
      this.policy.revoke(approvalId);
      this.db.prepare('UPDATE tool_approvals SET value_json = ? WHERE approval_id = ?').run(JSON.stringify(approval),approvalId);
      const task=this.getTask(approval.taskId);
      const evidenceId=approvalId+'-question-invalidation';
      const record:ToolExecutionRecord={evidenceId,inputDigest:createHash('sha256').update(approvalId).digest('hex'),
        protocolVersion:PROTOCOL_VERSION,requestId:approvalId,taskId:approval.taskId,toolName:approval.toolName,toolVersion:'approval',
        startedAt:this.timestamp(),finishedAt:this.timestamp(),state:'failed',errorCode:reason==='cancelled'?'CANCELLED':nativeCauseCode??'REVISION_CONFLICT',
        policyDecision:'deny',executionStarted:false};
      this.db.prepare('INSERT INTO tool_execution_records (evidence_id, task_id, record_json) VALUES (?, ?, ?)')
        .run(evidenceId,approval.taskId,JSON.stringify(record));
      if(task.state==='waiting_approval'&&!task.cancelRequested){
        const taskExecutions=this.readToolExecutions(task.taskId);
        const unknown=taskExecutions.some(value=>value.state==='started'||value.state==='unknown')
          ||Boolean(this.loadCheckpoint(task.taskId,'competition-cloud-inflight'))||Boolean(this.loadCheckpoint(task.taskId,'competition-cloud-unknown'));
        const approvalStarted=taskExecutions.some(value=>value.requestId===approvalId&&value.executionStarted===true);
        const provenNotStarted=!unknown&&!approvalStarted;
        const finalMessage=unknown||approvalStarted
          ?'原授权请求已失效；已有操作结果仍待核实，不会重新执行。'
          :(provenNotStarted?causeMessage:undefined)??'原授权请求已失效，本次操作未执行；请在当前对话重新提出。';
        this.updateTask(task.taskId,unknown||approvalStarted?'waiting_reconciliation':reason==='cancelled'?'cancelled':'failed',
          {evidenceRefs:[...new Set([...task.evidenceRefs,evidenceId])],error:{code:unknown||approvalStarted?'RESULT_UNKNOWN':reason==='cancelled'?'CANCELLED':nativeCauseCode??'REVISION_CONFLICT',retryable:false,
            message:finalMessage}},true);
      }
      return [approval];
    });
    this.afterApprovalExpiry(resolved);
  }

  /** The Runtime owns expiry, including pending approvals left by an earlier process. */
  expirePendingApprovals(): ToolApproval[] {
    const expired = this.transaction(() => {
      const time = this.now().getTime();
      const pending = this.db.prepare("SELECT value_json FROM tool_approvals WHERE json_extract(value_json, '$.state') = 'pending'")
        .all().map(row => JSON.parse(row.value_json as string) as ToolApproval);
      return pending.filter(approval => !Number.isFinite(Date.parse(approval.expiresAt)) || Date.parse(approval.expiresAt) <= time)
        .map(approval => this.expireApprovalInTransaction(approval));
    });
    this.afterApprovalExpiry(expired);
    return structuredClone(expired);
  }

  private expireApprovalInTransaction(approval: ToolApproval): ToolApproval {
    approval.state = 'denied';
    approval.revision++;
    approval.resolution = {actor:'system',reason:'expired',resolvedAt:this.timestamp()};
    this.policy.revoke(approval.approvalId);
    this.db.prepare('UPDATE tool_approvals SET value_json = ? WHERE approval_id = ?')
      .run(JSON.stringify(approval), approval.approvalId);
    const task = this.getTask(approval.taskId);
    const evidenceId = approval.approvalId + '-expiration';
    const record: ToolExecutionRecord = {evidenceId, inputDigest:createHash('sha256').update(approval.approvalId).digest('hex'),
      protocolVersion:PROTOCOL_VERSION,requestId:approval.approvalId,taskId:approval.taskId,
      toolName:approval.toolName,toolVersion:'approval',startedAt:this.timestamp(),finishedAt:this.timestamp(),
      state:'failed',errorCode:'TIMEOUT',policyDecision:'deny',executionStarted:false};
    this.db.prepare('INSERT INTO tool_execution_records (evidence_id, task_id, record_json) VALUES (?, ?, ?)')
      .run(evidenceId, approval.taskId, JSON.stringify(record));
    if (task.state === 'waiting_approval' && !task.cancelRequested) {
      const unknown = this.readToolExecutions(task.taskId).some(value => value.state === 'started' || value.state === 'unknown')
        || Boolean(this.loadCheckpoint(task.taskId,'competition-cloud-inflight'))
        || Boolean(this.loadCheckpoint(task.taskId,'competition-cloud-unknown'));
      this.updateTask(task.taskId, unknown ? 'waiting_reconciliation' : 'failed', {
        evidenceRefs:[...new Set([...task.evidenceRefs,evidenceId])],
        error:{code:unknown?'RESULT_UNKNOWN':'TIMEOUT',retryable:false,
          message:unknown?'操作授权已过期；原操作结果仍待核实，不会重新执行。':'操作授权已过期，本次操作未获允许；请重新发起任务。'},
      }, true);
    }
    return approval;
  }

  private afterApprovalExpiry(expired: readonly ToolApproval[]): void {
    clearTimeout(this.approvalExpiryTimer);
    this.approvalExpiryTimer = undefined;
    const taskIds = [...new Set(expired.map(value => value.taskId))];
    for (const taskId of taskIds) this.active.get(taskId)?.abort();
    if (taskIds.length && this.onApprovalsExpired) queueMicrotask(() => {
      if (!this.closed) {try {this.onApprovalsExpired?.(taskIds);} catch {/* Expiry already committed; never grant on callback failure. */}}
    });
    if (this.closed) return;
    const pending = this.db.prepare("SELECT value_json FROM tool_approvals WHERE json_extract(value_json, '$.state') = 'pending'")
      .all().map(row => JSON.parse(row.value_json as string) as ToolApproval);
    if (!pending.length) return;
    const nearest = pending.reduce((value, approval) => Math.min(value, Date.parse(approval.expiresAt)), Infinity);
    const expire = () => {
      if (this.closed) return;
      try {this.expirePendingApprovals();}
      catch {
        // A transient storage error must not authorize anything or lose the next attempt.
        this.approvalExpiryTimer = setTimeout(expire, 1000);
        this.approvalExpiryTimer.unref();
      }
    };
    this.approvalExpiryTimer = setTimeout(expire, Math.max(1, Math.min(2_147_483_647, nearest - this.now().getTime())));
    this.approvalExpiryTimer.unref();
  }

  respondApproval(approvalId: string, decision: 'allow_once' | 'deny', expectedRevision: number): {accepted: boolean; approvalState: 'allowed' | 'denied'} {
    this.expirePendingApprovals();
    const expired: ToolApproval[] = [];
    const result = this.transaction<{accepted: boolean; approvalState: 'allowed' | 'denied'} | undefined>(() => {
      const approval = this.getApproval(approvalId);
      if (approval.resolution?.reason === 'expired') return undefined;
      const state = decision === 'allow_once' ? 'allowed' : 'denied';
      if (approval.state !== 'pending') {
        if (approval.state !== state || expectedRevision !== approval.revision - 1) throw new RuntimeError('REVISION_CONFLICT', 'Approval was already resolved');
        return {accepted: true, approvalState: state};
      }
      if (approval.revision !== expectedRevision) throw new RuntimeError('REVISION_CONFLICT', 'Approval revision mismatch');
      if (this.getTask(approval.taskId).state !== 'waiting_approval') throw new RuntimeError('REVISION_CONFLICT', 'Task is not awaiting approval');
      if (!Number.isFinite(Date.parse(approval.expiresAt)) || Date.parse(approval.expiresAt) <= this.now().getTime()) {
        expired.push(this.expireApprovalInTransaction(approval));
        return undefined;
      }
      approval.state = state;
      approval.revision++;
      if (state === 'allowed') this.policy.grant({authorizationRef: approvalId, taskId: approval.taskId, toolName: approval.toolName, scopes: approval.scopes, expiresAt: approval.expiresAt, maxUses: 1, argumentsDigest: approval.argumentsDigest});
      this.db.prepare('UPDATE tool_approvals SET value_json = ? WHERE approval_id = ?').run(JSON.stringify(approval), approvalId);
      if (state === 'denied') {
        const evidenceId = approvalId + '-decision';
        const record: ToolExecutionRecord = {evidenceId, inputDigest: createHash('sha256').update(approvalId).digest('hex'), protocolVersion: PROTOCOL_VERSION,
          requestId: approvalId, taskId: approval.taskId, toolName: approval.toolName, toolVersion: 'approval',
          startedAt: this.timestamp(), finishedAt: this.timestamp(), state: 'failed', errorCode: 'SCOPE_DENIED', policyDecision: 'deny', executionStarted: false};
        this.db.prepare('INSERT INTO tool_execution_records (evidence_id, task_id, record_json) VALUES (?, ?, ?)').run(evidenceId, approval.taskId, JSON.stringify(record));
        this.updateTask(approval.taskId, 'cancelled', {evidenceRefs: [...this.getTask(approval.taskId).evidenceRefs, evidenceId]}, true);
      }
      return {accepted: true, approvalState: state};
    });
    this.afterApprovalExpiry(expired);
    if (!result) throw new RuntimeError('TIMEOUT', '操作授权已过期，本次操作未获允许');
    return result;
  }

  private saveToolExecution(record: ToolExecutionRecord, result?: unknown): void {
    this.transaction(() => {
      if (record.state === 'confirmed') this.saveCheckpoint(record.taskId, 'tool-result-' + record.evidenceId, {result: result ?? null});
      this.db.prepare('INSERT INTO tool_execution_records (evidence_id, task_id, record_json) VALUES (?, ?, ?) ON CONFLICT(evidence_id) DO UPDATE SET record_json = excluded.record_json').run(record.evidenceId, record.taskId, JSON.stringify(record));
      const task = taskFromRow(this.taskRow(record.taskId));
      if (!task.evidenceRefs.includes(record.evidenceId)) task.evidenceRefs.push(record.evidenceId);
      task.revision++;
      task.updatedAt = this.timestamp();
      this.writeSnapshot(task);
    });
  }

  async send(input: Request, signal: AbortSignal): Promise<Response> {
    const request = parseRequest(structuredClone(input));
    try {
      if (signal.aborted) throw new RuntimeError('CANCELLED', 'Call was aborted');
      if (Date.parse(request.deadline) <= this.now().getTime()) throw new RuntimeError('TIMEOUT', 'Request deadline expired');
      let data: unknown;
      switch (request.operation) {
        case 'system.handshake':
          if (request.payload.supportedMajor !== 1) throw new RuntimeError('PROTOCOL_MISMATCH', 'Unsupported protocol major');
          data = {
            protocolVersion: PROTOCOL_VERSION,
            capabilities: this.toolGateway ? [...baseCapabilities, 'capability.list', 'tool.invoke', 'authorization.respond'] : baseCapabilities,
            sessionRef: this.sessionRef
          };
          break;
        case 'task.submit': {
          const task = this.submitTask({
            goal: request.payload.goal,
            conversationId: request.payload.conversationId,
            attachmentRefs: request.payload.attachmentRefs ?? [],
            idempotencyKey: request.idempotencyKey
          });
          data = {taskId: task.taskId, state: task.state, revision: task.revision};
          break;
        }
        case 'task.get':
          data = this.getTask(request.payload.taskId);
          break;
        case 'task.list':
          data = this.listTasks(request.payload);
          break;
        case 'conversation.list':
          data = this.listConversations(request.payload);
          break;
        case 'approval.list':
          data = this.listApprovals(request.payload);
          break;
        case 'task.cancel':
          data = this.requestCancel(request.payload.taskId, request.payload.reason);
          break;
        case 'authorization.respond':
          data = this.respondApproval(request.payload.approvalId, request.payload.decision, request.payload.expectedRevision);
          break;
        case 'event.subscribe': {
          if (request.payload.streamId !== 'tasks') throw new RuntimeError('NOT_FOUND', 'Event stream not found');
          const afterSequence = request.payload.afterSequence ?? 0;
          this.validateEventCursor(afterSequence);
          data = {subscriptionId: 'subscription-' + randomUUID(), replayFrom: afterSequence + 1};
          break;
        }
        case 'capability.list': {
          if (!this.toolGateway || this.toolGateway.publicCapabilityConfigured === false) throw new RuntimeError('UNSUPPORTED_CAPABILITY', 'Tool gateway is not configured');
          const manifests = request.payload.kind === undefined || request.payload.kind === 'tool'
            ? (this.toolGateway.listPublic?.() ?? this.toolGateway.list())
            : [];
          data = {
            manifests,
            health: manifests.map(manifest => ({id: manifest.name, state: 'ready' as const}))
          };
          break;
        }
        case 'tool.invoke': {
          if (this.isOperatorPaused()) {
            if (request.taskId) {
              try {
                const task = this.getTask(request.taskId);
                const runId = request.idempotencyKey ?? this.idFactory();
                const existing = this.db.prepare('SELECT 1 FROM tool_execution_records WHERE evidence_id = ?').get(runId);
                if (!existing && !terminal.has(task.state)) {
                  const now = this.timestamp();
                  this.saveToolExecution({
                    protocolVersion: PROTOCOL_VERSION,
                    policyDecision: 'deny',
                    executionStarted: false,
                    inputDigest: toolInputDigest(request.taskId, request.payload),
                    evidenceId: runId,
                    requestId: request.requestId,
                    taskId: request.taskId,
                    toolName: request.payload.toolName,
                    toolVersion: request.payload.toolVersion,
                    startedAt: now,
                    finishedAt: now,
                    state: 'failed',
                    errorCode: 'CANCELLED',
                  });
                }
              } catch { /* Task lookup failure still surfaces the pause error below. */ }
            }
            throw new RuntimeError('CANCELLED', OPERATOR_BRAKE_MESSAGE);
          }
          if (!this.toolGateway) throw new RuntimeError('UNSUPPORTED_CAPABILITY', 'Tool gateway is not configured');
          if (!request.taskId) throw new RuntimeError('INVALID_ARGUMENT', 'tool.invoke requires a taskId');
          const task = this.getTask(request.taskId);
          if (task.state !== 'running') {
            throw new RuntimeError('REVISION_CONFLICT', 'Tools can only be invoked for a running task');
          }
          const readonlyRetry = this.loadCheckpoint(request.taskId, 'repair-readonly-retry:v1') as
            {readOnly?: boolean; toolName?: string; toolVersion?: string} | undefined;
          if (readonlyRetry?.readOnly === true) {
            const invokedDescriptor = (this.toolGateway.list() ?? []).find(
              item => item.name === request.payload.toolName && item.version === request.payload.toolVersion,
            );
            if (!invokedDescriptor || invokedDescriptor.sideEffect !== 'read') {
              throw new RuntimeError('SCOPE_DENIED', 'Read-only repair retry task cannot invoke write tools');
            }
            if (typeof readonlyRetry.toolName === 'string' && request.payload.toolName !== readonlyRetry.toolName) {
              throw new RuntimeError('SCOPE_DENIED', 'Read-only repair retry task is restricted to the original read tool');
            }
            if (typeof readonlyRetry.toolVersion === 'string' && request.payload.toolVersion !== readonlyRetry.toolVersion) {
              throw new RuntimeError('SCOPE_DENIED', 'Read-only repair retry task is restricted to the original read tool version');
            }
          }
          const runId = request.idempotencyKey ?? this.idFactory();
          const executionEpoch = this.readExecutionEpoch(request.taskId);
          const assertCurrentExecution = () => {
            this.assertExecutionEpoch(request.taskId!, executionEpoch);
            const loop = this.loadCheckpoint(request.taskId!, 'competition-loop') as {executionEpoch?: number} | undefined;
            if (loop?.executionEpoch !== undefined) this.assertExecutionEpoch(request.taskId!, loop.executionEpoch);
            const original = this.loadCheckpoint(request.taskId!, 'execution-epoch:run:' + runId) as number | undefined;
            if (original !== undefined) this.assertExecutionEpoch(request.taskId!, original);
            const parent = this.loadCheckpoint(request.taskId!, 'execution-parent-epoch') as {taskId: string; epoch: number} | undefined;
            if (parent) this.assertExecutionEpoch(parent.taskId, parent.epoch);
          };
          assertCurrentExecution();
          this.saveCheckpointOnce(request.taskId, 'execution-epoch:run:' + runId, executionEpoch);
          const inputDigest = toolInputDigest(request.taskId, request.payload);
          const previousRow = this.db.prepare('SELECT record_json FROM tool_execution_records WHERE evidence_id = ?').get(runId);
          if (previousRow) {
            const previous = JSON.parse(previousRow.record_json as string) as ToolExecutionRecord;
            if (previous.inputDigest !== inputDigest) throw new RuntimeError('REVISION_CONFLICT', 'Tool run ID was reused with different input');
            if (previous.state === 'confirmed') {
              const saved = this.loadCheckpoint(request.taskId, 'tool-result-' + runId) as {result: unknown};
              data = {runId, state: 'confirmed', result: saved.result, evidenceRefs: [runId]};
            } else if (previous.state === 'failed' || (previous.state === 'unknown' && previous.executionStarted === false && previous.policyDecision === 'deny')) {
              throw new RuntimeError('EXTERNAL_FAILURE', 'Previous tool attempt failed; it will not be repeated automatically');
            } else {
              this.transitionTask(request.taskId, 'waiting_reconciliation');
              data = {runId, state: 'unknown', evidenceRefs: [runId]};
            }
            break;
          }
          const record: ToolExecutionRecord = {
            protocolVersion: PROTOCOL_VERSION, policyDecision: 'not_evaluated', executionStarted: false,
            inputDigest,
            evidenceId: runId, requestId: request.requestId, taskId: request.taskId,
            toolName: request.payload.toolName, toolVersion: request.payload.toolVersion,
            startedAt: this.timestamp(), state: 'started',
          };
          this.saveToolExecution(record);
          const activeIdentity=JSON.stringify([request.taskId,runId]);
          this.activeToolExecutions.set(activeIdentity,inputDigest);
          try {
            const result = await this.toolGateway.invoke({
              toolName: request.payload.toolName,
              toolVersion: request.payload.toolVersion,
              arguments: request.payload.arguments,
              taskId: request.taskId,
              runId,
              authorizationRef: request.payload.scopeRef,
              deadline: request.deadline,
              signal,
              onAuthorized: () => { assertCurrentExecution(); record.policyDecision = 'allow'; record.executionStarted = true; this.saveToolExecution(record); },
            });
            this.saveToolExecution({...record, state: 'confirmed', finishedAt: this.timestamp()}, result);
            data = {runId, state: 'confirmed', result, evidenceRefs: [runId]};
            this.emit('tool.completed', {runId, state: 'confirmed', evidenceRefs: [runId]}, request.taskId);
          } catch (error) {
            const notStarted = isToolNotStartedError(error);
            if (notStarted) record.executionStarted = false;
            // A prior unknown can prevent this call from starting. Report the
            // conflict on this run without attributing the prior write to it.
            const failure = notStarted && error.code === 'RESULT_UNKNOWN'
              ? new ProtocolError('REVISION_CONFLICT',error.message) : error;
            const errorCode = failure instanceof ProtocolError ? failure.code : 'EXTERNAL_FAILURE';
            if (!record.executionStarted) record.policyDecision = 'deny';
            this.saveToolExecution({...record, state: errorCode === 'RESULT_UNKNOWN' ? 'unknown' : 'failed', errorCode, finishedAt: this.timestamp()});
            if (failure instanceof ProtocolError && failure.code === 'RESULT_UNKNOWN') {
              this.transitionTask(request.taskId, 'waiting_reconciliation', {
                error: {code: 'RESULT_UNKNOWN', message: failure.message, retryable: false}
              });
              data = {runId, state: 'unknown', evidenceRefs: [runId]};
              this.emit('tool.completed', {runId, state: 'unknown', evidenceRefs: [runId]}, request.taskId);
              break;
            }
            throw failure;
          } finally {
            this.activeToolExecutions.delete(activeIdentity);
          }
          break;
        }
        default:
          throw new RuntimeError('UNSUPPORTED_CAPABILITY', 'Operation is not configured in this Runtime');
      }
      const response = {
        kind: 'response',
        protocolVersion: PROTOCOL_VERSION,
        requestId: request.requestId,
        outcome: 'ok',
        data,
        evidenceRefs: []
      } as Response;
      return structuredClone(parseResponse(response, request.operation, request.requestId));
    } catch (error) {
      const response = {
        kind: 'response',
        protocolVersion: PROTOCOL_VERSION,
        requestId: request.requestId,
        outcome: 'error',
        error: {
          code: error instanceof RuntimeError || error instanceof ProtocolError ? error.code : 'EXTERNAL_FAILURE',
          message: error instanceof Error ? error.message : 'Runtime request failed',
          retryable: error instanceof ProtocolError ? error.retryable : false,
          ...(error instanceof ProtocolError && error.retryAfterMs !== undefined ? {retryAfterMs: error.retryAfterMs} : {})
        },
        evidenceRefs: []
      } as Response;
      return structuredClone(parseResponse(response, request.operation, request.requestId));
    }
  }

  private emit(type: Event['type'], payload: unknown, taskId?: string): Event {
    const eventId = this.idFactory();
    const occurredAt = this.timestamp();
    const result = this.db.prepare('INSERT INTO task_events (event_id, stream_id, task_id, type, occurred_at, payload_json) VALUES (?, ?, ?, ?, ?, ?)').run(
      eventId,
      'tasks',
      taskId ?? null,
      type,
      occurredAt,
      JSON.stringify(payload)
    );
    const event = parseEvent({
      kind: 'event',
      protocolVersion: '1.0.0',
      eventId,
      streamId: 'tasks',
      sequence: Number(result.lastInsertRowid),
      ...(taskId ? {taskId} : {}),
      type,
      occurredAt,
      payload
    });
    if ((type === 'task.completed' || type === 'task.failed' || type === 'task.cancelled') && taskId) {
      try { this.onTaskTerminal?.(taskId); } catch { /* Terminal listener cleanup must not break event persistence. */ }
    }
    return event;
  }

  private submitInTransaction(input: SubmitTaskInput): TaskSnapshot {
    const normalized = {
      goal: requireText(input.goal, 'goal'),
      conversationId: requireText(input.conversationId, 'conversationId'),
      attachmentRefs: [...(input.attachmentRefs ?? [])]
    };
    const idempotencyKey = requireText(input.idempotencyKey, 'idempotencyKey');
    const inputJson = canonical(normalized);
    const previous = this.db.prepare('SELECT input_json, task_id FROM task_idempotency WHERE idempotency_key = ?').get(idempotencyKey) as unknown as {input_json: string; task_id: string} | undefined;
    if (previous) {
      if (previous.input_json !== inputJson) throw new RuntimeError('REVISION_CONFLICT', 'Idempotency key was reused with different input');
      return taskFromRow(this.taskRow(previous.task_id));
    }
    if (this.isOperatorPaused()) throw new RuntimeError('CANCELLED', OPERATOR_BRAKE_MESSAGE);
    const taskId = this.idFactory();
    const updatedAt = this.timestamp();
    this.db.prepare('INSERT INTO tasks (task_id, goal, conversation_id, attachment_refs_json, state, revision, updated_at, steps_json, evidence_refs_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').run(
      taskId,
      normalized.goal,
      normalized.conversationId,
      JSON.stringify(normalized.attachmentRefs),
      'created',
      1,
      updatedAt,
      '[]',
      '[]'
    );
    this.db.prepare('INSERT INTO task_idempotency (idempotency_key, input_json, task_id) VALUES (?, ?, ?)').run(idempotencyKey, inputJson, taskId);
    const task = taskFromRow(this.taskRow(taskId));
    this.emit('task.created', task, taskId);
    return task;
  }

  submitTask(input: SubmitTaskInput): TaskSnapshot {
    return structuredClone(this.transaction(() => this.submitInTransaction(input)));
  }

  /** Trusted host operation: task/idempotency and its launch intent commit together. */
  submitTaskWithCheckpoint(input: SubmitTaskInput, checkpointKey: string, value: unknown): TaskSnapshot {
    const key = requireText(checkpointKey, 'checkpoint key');
    const encoded = JSON.stringify(value);
    if (encoded === undefined) throw new RuntimeError('INVALID_ARGUMENT', 'Checkpoint must be JSON serializable');
    return structuredClone(this.transaction(() => {
      const task = this.submitInTransaction(input);
      const existing = this.loadCheckpoint(task.taskId, key);
      if (existing !== undefined) {
        if (canonical(existing) !== canonical(JSON.parse(encoded))) {
          throw new RuntimeError('REVISION_CONFLICT', 'Task checkpoint identity conflict');
        }
        return task;
      }
      if (task.state !== 'created') {
        throw new RuntimeError('REVISION_CONFLICT', 'Task checkpoint is missing after execution started');
      }
      this.saveCheckpoint(task.taskId, key, JSON.parse(encoded));
      return task;
    }));
  }

  /** Reserve one original host attempt and its child IDs atomically. Existing attempts never replay. */
  beginWorkflowRolePlanAttempt(input:RuntimeWorkflowRolePlan,expectedRevision:number,intent:RuntimeWorkflowRoleIntent):boolean {
    const plan=parseRuntimeWorkflowRolePlan(input),attempt=workflowRoleAttempt(plan,expectedRevision,intent);
    return this.transaction(()=>{
      const existing=this.loadCheckpoint(plan.parentTaskId,RUNTIME_WORKFLOW_ROLE_ATTEMPT_KEY);
      if(existing!==undefined) {
        if(canonical(existing)!==canonical(attempt))throw new WorkflowRolePlanNotCommittedError('REVISION_CONFLICT','Original role-plan attempt changed');
        return false;
      }
      const parent=this.getTask(plan.parentTaskId);
      if(parent.revision!==expectedRevision||parent.cancelRequested||terminal.has(parent.state)||parent.state==='cancelling'
        ||Date.parse(plan.deadline)<=this.now().getTime()||this.loadCheckpoint(plan.parentTaskId,'application-deadline')!==plan.deadline
        ||this.loadCheckpoint(plan.parentTaskId,RUNTIME_WORKFLOW_ROLE_PLAN_KEY)!==undefined)
        throw new WorkflowRolePlanNotCommittedError('REVISION_CONFLICT','Original parent state or deadline changed');
      for(const {subtaskId} of attempt.subtasks)if(this.findTaskByIdempotencyKey(`subagent-dispatch-${plan.parentTaskId}-${subtaskId}`))
        throw new WorkflowRolePlanNotCommittedError('REVISION_CONFLICT','Role attempt must precede child creation');
      if(Date.parse(plan.deadline)<=this.now().getTime())throw new WorkflowRolePlanNotCommittedError('TIMEOUT','Role attempt expired before persistence');
      this.saveCheckpoint(plan.parentTaskId,RUNTIME_WORKFLOW_ROLE_ATTEMPT_KEY,attempt);return true;
    });
  }

  /** Trusted host only: caller must first authorize the exact plan and current model catalog.
   * Checking the reserved child IDs and freezing the plan happen in one SQLite transaction. */
  freezeWorkflowRolePlan(input:RuntimeWorkflowRolePlan,expectedRevision:number,intent:RuntimeWorkflowRoleIntent):RuntimeWorkflowRolePlan {
    const plan=parseRuntimeWorkflowRolePlan(input);
    const attempt=workflowRoleAttempt(plan,expectedRevision,intent);
    return structuredClone(this.transaction(()=>{
      const parent=this.getTask(plan.parentTaskId),existing=this.loadCheckpoint(plan.parentTaskId,RUNTIME_WORKFLOW_ROLE_PLAN_KEY);
      if(canonical(this.loadCheckpoint(plan.parentTaskId,RUNTIME_WORKFLOW_ROLE_ATTEMPT_KEY))!==canonical(attempt))
        throw new WorkflowRolePlanNotCommittedError('REVISION_CONFLICT','Original role-plan attempt is unavailable or changed');
      if(parent.revision!==expectedRevision||parent.cancelRequested||terminal.has(parent.state)||parent.state==='cancelling'
        ||Date.parse(plan.deadline)<=this.now().getTime()||this.loadCheckpoint(plan.parentTaskId,'application-deadline')!==plan.deadline)
        throw new WorkflowRolePlanNotCommittedError('REVISION_CONFLICT','Original parent state or deadline changed');
      if(existing!==undefined) {
        if(canonical(existing)!==canonical(plan))throw new WorkflowRolePlanNotCommittedError('REVISION_CONFLICT','Original workflow role plan changed');
        return parseRuntimeWorkflowRolePlan(existing);
      }
      for(const role of plan.roles) {
        if(this.findTaskByIdempotencyKey(`subagent-dispatch-${plan.parentTaskId}-${role.definition.subtaskId}`))
          throw new WorkflowRolePlanNotCommittedError('REVISION_CONFLICT','Role plan must precede child creation');
      }
      if(Date.parse(plan.deadline)<=this.now().getTime())throw new WorkflowRolePlanNotCommittedError('TIMEOUT','Role plan expired before persistence');
      this.saveCheckpoint(plan.parentTaskId,RUNTIME_WORKFLOW_ROLE_PLAN_KEY,plan);
      return plan;
    }));
  }

  /** The existing subagent creation path. F28-reserved children fail closed until
   * the original worker has a real pre-execution authorization and model gate. */
  submitTaskWithSubagentBinding(input:SubmitTaskInput,binding:unknown):TaskSnapshot {
    if(!binding||typeof binding!=='object'||Array.isArray(binding))throw new RuntimeError('INVALID_ARGUMENT','Subagent binding required');
    const encoded=JSON.stringify(binding);
    if(encoded===undefined)throw new RuntimeError('INVALID_ARGUMENT','Subagent binding must be JSON');
    const value=JSON.parse(encoded) as Record<string,unknown>;
    if(typeof value.parentTaskId!=='string'||typeof value.subtaskId!=='string'
      ||input.idempotencyKey!==`subagent-dispatch-${value.parentTaskId}-${value.subtaskId}`
      ||input.conversationId!==`desktop-subtask:${value.parentTaskId}`||typeof value.roleLabel!=='string'||typeof value.goal!=='string'
      ||input.goal!==`[${value.roleLabel}] ${value.goal}`)
      throw new RuntimeError('INVALID_ARGUMENT','Subagent parent and identity must match');
    return structuredClone(this.transaction(()=>{
      const raw=this.loadCheckpoint(value.parentTaskId as string,RUNTIME_WORKFLOW_ROLE_PLAN_KEY);
      const plan=raw===undefined?undefined:parseRuntimeWorkflowRolePlan(raw);
      const attempt=this.loadCheckpoint(value.parentTaskId as string,RUNTIME_WORKFLOW_ROLE_ATTEMPT_KEY);
      if(attempt!==undefined) {
        if(!attempt||typeof attempt!=='object'||Array.isArray(attempt))
          throw new RuntimeError('UNSUPPORTED_CAPABILITY','Original role-plan attempt is invalid');
        const pending=attempt as {version?:unknown;parentTaskId?:unknown;subtasks?:unknown};
        if(pending.version!==1||pending.parentTaskId!==value.parentTaskId||!Array.isArray(pending.subtasks)
          ||pending.subtasks.length!==3||pending.subtasks.some(item=>!item||typeof item!=='object'||Array.isArray(item)
            ||typeof item.subtaskId!=='string'||!item.subtaskId.trim()||typeof item.bindingSha256!=='string'||!/^[a-f0-9]{64}$/u.test(item.bindingSha256))
          ||new Set(pending.subtasks.map(item=>item.subtaskId)).size!==3)
          throw new RuntimeError('UNSUPPORTED_CAPABILITY','Original role-plan attempt is invalid');
        const reserved=pending.subtasks.find(item=>item.subtaskId===value.subtaskId);
        if(reserved) {
          if(reserved.bindingSha256!==workflowRoleBindingDigest(value))throw new RuntimeError('REVISION_CONFLICT','Subagent changed its original workflow role');
          throw new RuntimeError('UNSUPPORTED_CAPABILITY','F28 role dispatch requires a trusted pre-execution model gate');
        }
      }
      const role=plan?.roles.find(item=>item.definition.subtaskId===value.subtaskId);
      if(role&&(!plan||!workflowRoleMatchesChild(plan,role,value)))
        throw new RuntimeError('REVISION_CONFLICT','Subagent changed its original workflow role');
      // The current Competition worker does not yet verify the frozen catalog,
      // budget and verification policy before its first model call. Fail closed.
      if(role)throw new RuntimeError('UNSUPPORTED_CAPABILITY','F28 role dispatch requires a trusted pre-execution model gate');
      const previous=this.findTaskByIdempotencyKey(input.idempotencyKey);
      // Existing child replay keeps the original subagent behavior: identity is
      // checked against its launch binding, not against a reconstructed task input
      // (which may omit historical attachmentRefs).
      const task=previous??this.submitInTransaction(input),old=this.loadCheckpoint(task.taskId,'subtask-parent');
      if(previous&&old===undefined)throw new RuntimeError('REVISION_CONFLICT','Existing child has no original subagent binding');
      if(old!==undefined) {
        const prior=old as Record<string,unknown>;
        if(!prior||typeof prior!=='object'||prior.parentTaskId!==value.parentTaskId||prior.subtaskId!==value.subtaskId
          ||task.conversationId!==input.conversationId||task.goal!==input.goal||!Object.hasOwn(DEFAULT_ROLE_LABELS,String(prior.role))
          ||prior.parentDeadline!==value.parentDeadline||['role','goal','model','reasoningEffort','thinkingDepth'].some(key=>prior[key]!==value[key])
          ||(typeof prior.roleLabel==='string'&&prior.roleLabel.trim()?prior.roleLabel.trim():DEFAULT_ROLE_LABELS[prior.role as SubtaskRole])!==value.roleLabel)
          throw new RuntimeError('REVISION_CONFLICT','Original subagent binding changed');
      }
      if(old===undefined) {
        if(task.state!=='created')throw new RuntimeError('REVISION_CONFLICT','Subagent binding missing after execution started');
        this.saveCheckpoint(task.taskId,'subtask-parent',value);
      }
      return task;
    }));
  }

  /** Trusted host read for binding an existing task before checking mutable state. */
  findTaskByIdempotencyKey(idempotencyKey: string): TaskSnapshot | undefined {
    const row = this.db.prepare('SELECT task_id FROM task_idempotency WHERE idempotency_key = ?')
      .get(requireText(idempotencyKey, 'idempotencyKey')) as {task_id: string} | undefined;
    return row ? this.getTask(row.task_id) : undefined;
  }

  /** Compare the persisted request with the exact trusted source invocation. */
  matchesToolExecutionInput(record: ToolExecutionRecord, input: {
    arguments: Record<string, unknown>; scopeRef: string;
  }): boolean {
    return record.inputDigest === toolInputDigest(record.taskId, {
      toolName: record.toolName, toolVersion: record.toolVersion,
      arguments: input.arguments, scopeRef: input.scopeRef,
    });
  }

  /**
   * Atomically projects a trusted host reconciliation into the original run,
   * its Evidence record and the existing task recovery state. This method never
   * creates a second run or changes the authorization/idempotency identity.
   */
  reconcileToolExecution(taskId: string, evidenceId: string,
    outcome: ToolExecutionReconciliationOutcome, result?: unknown, readbackEvidenceRefs:readonly string[]=[],
    options: {deferTaskCompletion?: boolean} = {}): TaskSnapshot {
    requireText(taskId, 'taskId');
    requireText(evidenceId, 'evidenceId');
    if (!['applied', 'not_applied', 'unknown'].includes(outcome)) {
      throw new RuntimeError('INVALID_ARGUMENT', 'Invalid tool reconciliation outcome');
    }
    if (options.deferTaskCompletion && outcome !== 'applied') {
      throw new RuntimeError('INVALID_ARGUMENT', 'Only an applied tool result can resume its worker');
    }
    let encodedResult: string | undefined;
    try { encodedResult = result === undefined ? undefined : JSON.stringify(result); }
    catch { throw new RuntimeError('INVALID_ARGUMENT', 'Tool reconciliation result must be JSON serializable'); }
    if (result !== undefined && encodedResult === undefined) {
      throw new RuntimeError('INVALID_ARGUMENT', 'Tool reconciliation result must be JSON serializable');
    }
    return structuredClone(this.transaction(() => {
      const task = taskFromRow(this.taskRow(taskId));
      const row = this.db.prepare('SELECT record_json FROM tool_execution_records WHERE evidence_id = ? AND task_id = ?')
        .get(evidenceId, taskId) as {record_json?: string} | undefined;
      if (!row?.record_json) throw new RuntimeError('NOT_FOUND', 'Tool execution record not found');
      const record = JSON.parse(row.record_json) as ToolExecutionRecord;
      if (record.taskId !== taskId || record.evidenceId !== evidenceId) {
        throw new RuntimeError('REVISION_CONFLICT', 'Tool execution identity mismatch');
      }
      if (record.reconciliationOutcome !== undefined && record.reconciliationOutcome!=='unknown') {
        if (record.reconciliationOutcome !== outcome) {
          throw new RuntimeError('REVISION_CONFLICT', 'Tool execution was reconciled with a different outcome');
        }
        const previous=this.loadCheckpoint(taskId,'tool-reconciliation-'+evidenceId) as {result?:unknown}|undefined;
        if(result!==undefined && (!previous || canonical(previous.result)!==canonical(result))) {
          throw new RuntimeError('REVISION_CONFLICT','Reconciliation result differs from the original receipt');
        }
        return task;
      }
      if (task.state !== 'waiting_reconciliation') {
        throw new RuntimeError('REVISION_CONFLICT', 'Task is not waiting for reconciliation');
      }
      if (record.state !== 'started' && record.state !== 'unknown') {
        throw new RuntimeError('REVISION_CONFLICT', 'Tool execution is not recoverable');
      }
      // A poll saying unknown is an observation, not an immutable outcome.
      // Keep the original run available for a later verified host readback.
      if (outcome === 'unknown') return task;
      if (!record.executionStarted || record.policyDecision !== 'allow') {
        throw new RuntimeError('UNAUTHORIZED', 'Execution was not authorized');
      }
      const observed=this.readEvidence(taskId);
      if(readbackEvidenceRefs.some(ref=>!observed.some(item=>item.evidenceId===ref && item.kind==='observation' && item.verification==='verified'))) {
        throw new RuntimeError('UNAUTHORIZED','Reconciliation readback Evidence is not bound to this task');
      }
      const reconciledEvidenceRefs=[...new Set([...task.evidenceRefs,evidenceId,...readbackEvidenceRefs])];
      const finishedAt = this.timestamp();
      const nextRecord: ToolExecutionRecord = {
        ...record,
        finishedAt,
        reconciliationOutcome: outcome,
        state: outcome === 'applied' ? 'confirmed' : outcome === 'not_applied' ? 'failed' : 'unknown',
      };
      if (outcome === 'applied') delete nextRecord.errorCode;
      else nextRecord.errorCode = outcome === 'not_applied' ? 'NOT_APPLIED' : 'RESULT_UNKNOWN';
      if (encodedResult !== undefined) {
        this.db.prepare('INSERT INTO task_checkpoints (task_id, checkpoint_key, value_json, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(task_id, checkpoint_key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at').run(
          taskId, 'tool-reconciliation-' + evidenceId, JSON.stringify({result}), finishedAt);
        if (outcome === 'applied') {
          this.db.prepare('INSERT INTO task_checkpoints (task_id, checkpoint_key, value_json, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(task_id, checkpoint_key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at').run(
            taskId, 'tool-result-' + evidenceId, JSON.stringify({result}), finishedAt);
        }
      }
      this.db.prepare('UPDATE tool_execution_records SET record_json = ? WHERE evidence_id = ? AND task_id = ?')
        .run(JSON.stringify(nextRecord), evidenceId, taskId);
      if (outcome === 'applied') {
        if (options.deferTaskCompletion) {
          // The workflow owner must finish result/marker persistence before either
          // continuing or confirming cancellation. A tool write is not task success.
          return this.updateTask(taskId, 'waiting_reconciliation', {
            resultSummary: record.toolName + ' reconciliation confirmed; workflow continuation is pending',
            error: null,
            evidenceRefs: reconciledEvidenceRefs,
          }, false);
        }
        this.updateTask(taskId, 'verifying', {
          resultSummary: record.toolName + ' reconciliation confirmed the original execution',
          error: null,
          evidenceRefs: reconciledEvidenceRefs,
        }, true);
        return this.updateTask(taskId, 'succeeded', {
          resultSummary: record.toolName + ' reconciliation confirmed the original execution',
          error: null,
          evidenceRefs: reconciledEvidenceRefs,
        }, true);
      }
      if (outcome === 'not_applied') {
        if (task.cancelRequested) {
          return this.updateTask(taskId, 'cancelled', {
            error: null,
            evidenceRefs: reconciledEvidenceRefs,
            cancelRequested: true,
          }, true);
        }
        return this.updateTask(taskId, 'failed', {
          error: {code: 'EXTERNAL_FAILURE', message: record.toolName + ' reconciliation found no applied result', retryable: false},
          evidenceRefs: reconciledEvidenceRefs,
        }, true);
      }
      return this.updateTask(taskId, 'waiting_reconciliation', {
        error: {code: 'RESULT_UNKNOWN', message: 'Workspace patch reconciliation could not confirm the result', retryable: false},
        evidenceRefs: task.evidenceRefs.includes(evidenceId) ? task.evidenceRefs : [...task.evidenceRefs, evidenceId],
      }, false);
    }));
  }

  private writeSnapshot(snapshot: TaskSnapshot): void {
    this.db.prepare('UPDATE tasks SET state = ?, revision = ?, updated_at = ?, steps_json = ?, evidence_refs_json = ?, result_summary = ?, error_json = ?, cancel_requested = ? WHERE task_id = ?').run(
      snapshot.state,
      snapshot.revision,
      snapshot.updatedAt,
      JSON.stringify(snapshot.steps),
      JSON.stringify(snapshot.evidenceRefs),
      snapshot.resultSummary ?? null,
      snapshot.error ? JSON.stringify(snapshot.error) : null,
      snapshot.cancelRequested ? 1 : 0,
      snapshot.taskId
    );
  }

  private updateTask(taskId: string, state: TaskState, patch: TransitionPatch, requireTransition: boolean): TaskSnapshot {
    const current = taskFromRow(this.taskRow(taskId));
    if (requireTransition && !allowed[current.state].includes(state)) {
      throw new RuntimeError('REVISION_CONFLICT', 'Illegal task transition from ' + current.state + ' to ' + state);
    }
    const next = structuredClone(current);
    next.state = state;
    next.revision++;
    next.updatedAt = this.timestamp();
    if (patch.resultSummary !== undefined) next.resultSummary = patch.resultSummary;
    if (patch.evidenceRefs !== undefined) next.evidenceRefs = [...patch.evidenceRefs];
    if (patch.error !== undefined) {
      if (patch.error === null) delete next.error;
      else next.error = structuredClone(patch.error);
    }
    if (patch.cancelRequested !== undefined) next.cancelRequested = patch.cancelRequested;
    validateContract('snapshot', next);
    this.writeSnapshot(next);
    this.emit('task.state_changed', next, taskId);
    const terminalType = state === 'succeeded' ? 'task.completed' : state === 'failed' ? 'task.failed' : state === 'cancelled' ? 'task.cancelled' : undefined;
    if (terminalType) this.emit(terminalType, next, taskId);
    if (state === 'failed') this.notifyTaskFailed(next);
    return next;
  }

  private taskFailureNotice(task: TaskSnapshot): TaskFailureNotice {
    const records = this.readToolExecutions(task.taskId);
    const last = records[records.length - 1];
    const tools = this.toolGateway?.list() ?? [];
    const descriptor = last ? tools.find(tool => tool.name === last.toolName && tool.version === last.toolVersion) : undefined;
    const side = descriptor?.sideEffect;
    const effect = side === 'read' ? 'read' : side === 'local_write' || side === 'external_write' ? 'write' : 'none';
    const priorSideEffects = records.slice(0, -1).some(record => {
      if (record.executionStarted || record.state === 'confirmed' || record.state === 'unknown') return true;
      const priorDescriptor = tools.find(tool => tool.name === record.toolName && tool.version === record.toolVersion);
      return priorDescriptor !== undefined && priorDescriptor.sideEffect !== 'read';
    });
    const unknown = task.error?.code === 'RESULT_UNKNOWN' || last?.state === 'unknown' || last?.reconciliationOutcome === 'unknown';
    return {
      taskId: task.taskId, revision: task.revision, effect, outcome: unknown ? 'unknown' : 'failed',
      ...(task.error?.code ? {errorCode: task.error.code} : {}),
      ...(task.error?.retryable === undefined ? {} : {retryable: task.error.retryable}),
      ...(side === 'external_write' ? {risk: 'high' as const} : {}),
      ...(last?.reconciliationOutcome ? {reconciliationOutcome: last.reconciliationOutcome} : {}),
      ...(priorSideEffects ? {priorSideEffects: true} : {}),
      evidenceRefs: [...task.evidenceRefs], occurredAt: task.updatedAt,
    };
  }

  /** After the caller commits. A rolled-back failure is ignored when the task is no longer failed. */
  private notifyTaskFailed(task: TaskSnapshot): void {
    if (!this.onTaskFailed) return;
    let notice: TaskFailureNotice;
    try { notice = this.taskFailureNotice(task); }
    catch { return; }
    queueMicrotask(() => {
      if (this.closed) return;
      try {
        const current = this.getTask(notice.taskId);
        const stillFailed = current.state === 'failed';
        if (!stillFailed || current.revision < notice.revision) return;
        this.onTaskFailed?.(notice);
      } catch { /* The failure is already durable. */ }
    });
  }

  transitionTask(taskId: string, state: TaskState, patch: TransitionPatch = {}): TaskSnapshot {
    return structuredClone(this.transaction(() => this.updateTask(requireText(taskId, 'taskId'), state, patch, true)));
  }

  /** End an original native reconciliation after its trusted host has proved it stopped.
   * Unknown tool outcomes remain unknown; this commits neither tool success nor replay. */
  finishNativeReconciliation(taskId:string,expectedRevision:number,input:NativeReconciliationTerminationInput):TaskSnapshot {
    requireText(taskId,'taskId');
    if(!Number.isSafeInteger(expectedRevision) || expectedRevision<0 || !input
      || !['failed','cancelled'].includes(input.terminal) || typeof input.reason!=='string' || !input.reason.trim()
      || !Array.isArray(input.evidenceRefs) || input.evidenceRefs.some(ref=>typeof ref!=='string' || !ref.trim())
      || typeof input.assertUnchangedAndStopped!=='function')throw new RuntimeError('INVALID_ARGUMENT','Native termination input is invalid');
    const {terminal:nextState,reason,assertUnchangedAndStopped}=input,evidenceRefs=[...input.evidenceRefs];
    return structuredClone(this.transaction(()=>{
      const original=taskFromRow(this.taskRow(taskId));
      if(original.revision!==expectedRevision || !['waiting_reconciliation','cancelling'].includes(original.state)
        || this.isTaskActive(taskId) || this.loadCheckpoint(taskId,'native-reconciliation-termination:v1')!==undefined)
        throw new RuntimeError('REVISION_CONFLICT','Original native task revision, state or activity changed');
      const readFacts=()=>({task:taskFromRow(this.taskRow(taskId)),records:this.readToolExecutions(taskId),
        checkpoints:this.db.prepare('SELECT checkpoint_key, value_json, updated_at FROM task_checkpoints WHERE task_id = ? ORDER BY checkpoint_key')
          .all(taskId)});
      const facts=canonical(readFacts());
      const inflight=this.loadCheckpoint(taskId,'competition-cloud-inflight'),unknown=this.loadCheckpoint(taskId,'competition-cloud-unknown'),
        received=this.loadCheckpoint(taskId,'competition-cloud-received'),marker=this.loadCheckpoint(taskId,'competition-cloud-terminal-error');
      let cloudDisposition:'no_unresolved_cloud'|'transport_terminal_error'='no_unresolved_cloud';
      const present=(value:unknown)=>value!==undefined && value!==null;
      if(present(inflight) || present(unknown) || present(received)) {
        const fields=['sessionId','requestId','idempotencyKey','payloadDigest','accepted','serverInstanceId'];
        const validReceipt=(value:unknown):value is Record<string,unknown>=>{
          if(!value || typeof value!=='object' || Array.isArray(value))return false;
          const receipt=value as Record<string,unknown>;
          return Object.keys(receipt).every(key=>fields.includes(key))
            && ['sessionId','requestId','idempotencyKey'].every(key=>typeof receipt[key]==='string' && (receipt[key] as string).length>0)
            && typeof receipt.payloadDigest==='string' && /^[a-f0-9]{64}$/.test(receipt.payloadDigest)
            && typeof receipt.accepted==='boolean' && (receipt.serverInstanceId===undefined
              || typeof receipt.serverInstanceId==='string' && /^[A-Za-z0-9_-]{1,128}$/.test(receipt.serverInstanceId));
        };
        const terminalMarker=marker as {version?:unknown;kind?:unknown;receipt?:unknown}|undefined;
        if(!validReceipt(inflight) || !validReceipt(received) || canonical(inflight)!==canonical(received)
          || present(unknown) && (!validReceipt(unknown) || canonical(unknown)!==canonical(received))
          || !terminalMarker || terminalMarker.version!=='1.0' || terminalMarker.kind!=='wss_terminal_error'
          || Object.keys(terminalMarker).some(key=>!['version','kind','receipt'].includes(key))
          || !validReceipt(terminalMarker.receipt) || canonical(terminalMarker.receipt)!==canonical(received))
          throw new RuntimeError('RESULT_UNKNOWN','Original cloud invocation has no exact terminal transport proof');
        cloudDisposition='transport_terminal_error';
      }
      // The host re-reads the original session/readback, local task, and complete owner/peer set here,
      // inside this same SQLite transaction. It must not dispatch, mutate, or return a Promise.
      const guardResult:unknown=assertUnchangedAndStopped();
      if(guardResult!==undefined)throw new RuntimeError('INVALID_ARGUMENT','Native termination guard must be synchronous and read-only');
      if(this.isTaskActive(taskId) || canonical(readFacts())!==facts)
        throw new RuntimeError('REVISION_CONFLICT','Original native reconciliation facts changed during readback');
      const refs=[...new Set([...original.evidenceRefs,...evidenceRefs])];
      this.saveCheckpoint(taskId,'native-reconciliation-termination:v1',{version:'1.0',taskId,
        originalRevision:expectedRevision,originalState:original.state,terminal:nextState,reason,evidenceRefs:refs,
        originalFactsDigest:createHash('sha256').update(facts).digest('hex'),cloudDisposition,
        toolOutcomesPreserved:true,cloudMarkersPreserved:true,toolReexecuted:false,cloudResent:false,terminatedAt:this.timestamp()});
      return this.updateTask(taskId,nextState,{resultSummary:reason,evidenceRefs:refs,
        ...(nextState==='cancelled'?{cancelRequested:true}:original.error?{}:
          {error:{code:'RESULT_UNKNOWN',message:'Native execution stopped; original operation outcomes remain unresolved',retryable:false}})},true);
    }));
  }
  /** Read-only exact binding of a durable failure, including a legacy held terminal continuation. */
  readReceivedCloudFailureBinding(taskId:string,allowHistorical=false):string|undefined {
    const task=this.getTask(taskId),inflight=this.loadCheckpoint(taskId,'competition-cloud-inflight'),received=this.loadCheckpoint(taskId,'competition-cloud-received');
    const held=task.state==='waiting_reconciliation';
    if((task.state!=='failed' && !held) || !task.error || this.active.has(taskId) || this.loadCheckpoint(taskId,'competition-cloud-unknown')
      || this.loadCheckpoint(taskId,'private-copy-erasure')
      || !inflight || !received || typeof inflight!=='object' || typeof received!=='object')return undefined;
    const left=inflight as Record<string,unknown>,right=received as Record<string,unknown>;
    const fields=['sessionId','requestId','idempotencyKey','payloadDigest','accepted','serverInstanceId'];
    if(fields.some(key=>left[key]!==right[key]) || Object.keys(left).some(key=>!fields.includes(key)) || Object.keys(right).some(key=>!fields.includes(key))
      || ['sessionId','requestId','idempotencyKey'].some(key=>typeof left[key]!=='string' || !(left[key] as string).length)
      || typeof left.payloadDigest!=='string' || !/^[a-f0-9]{64}$/.test(left.payloadDigest)
      || typeof left.accepted!=='boolean' || (left.serverInstanceId!==undefined && (typeof left.serverInstanceId!=='string' || !/^[A-Za-z0-9_-]{1,128}$/.test(left.serverInstanceId))))return undefined;
    const loop=this.loadCheckpoint(taskId,'competition-loop') as {step?:number;pending?:unknown;
      continuation?:{proposalId?:string;state?:string};receipts?:{runId?:string;proposal?:{proposalId?:string;toolName?:string;toolVersion?:string;arguments?:Record<string,unknown>};continuation?:unknown}[]}|undefined;
    const marker=this.loadCheckpoint(taskId,'competition-cloud-terminal-error') as {version?:string;kind?:string;receipt?:unknown}|undefined;
    const matchedTerminalMarker=marker?.version==='1.0' && marker.kind==='wss_terminal_error'
      && Object.keys(marker).sort().join(',')==='kind,receipt,version' && isDeepStrictEqual(marker.receipt,received);
    if(marker!==undefined && !matchedTerminalMarker || !allowHistorical && !matchedTerminalMarker)return undefined;
    if(loop?.pending!==undefined)return undefined;
    const records=this.readToolExecutions(taskId),caches=records.map(record=>this.loadCheckpoint(taskId,'tool-result-'+record.evidenceId));
    if(records.some((record,index)=>record.state!=='confirmed' || !record.executionStarted || record.policyDecision!=='allow'
      || !caches[index] || typeof caches[index]!=='object' || !Object.hasOwn(caches[index] as object,'result')))return undefined;
    const withheld=this.loadCheckpoint(taskId,'competition-export-withheld'),deadline=this.loadCheckpoint(taskId,'application-deadline');
    const parent=this.loadCheckpoint(taskId,'subtask-parent') as {parentTaskId?:string;parentDeadline?:string}|undefined;
    const configuration=this.loadCheckpoint(taskId,'competition-configuration-binding');
    const childConfiguration=this.loadCheckpoint(taskId,'subtask-coordination-binding');
    const dispatchBinding=this.loadCheckpoint(taskId,'competition-cloud-dispatch-binding');
    const dispatchContext=this.loadCheckpoint(taskId,'competition-cloud-dispatch-context') as {snapshotVersion?:string;taskId?:string;configurationRef?:string;
      invocation?:unknown;request?:{phase?:string;revision?:number;deadline?:string};loop?:{checkpointDigest?:string;step?:number}}|undefined;
    // Historical waiting is eligible only for an exact terminal marker after an
    // original confirmed continuation. A generic received response is insufficient.
    if(held) {
      const matches=Array.isArray(loop?.receipts)?loop.receipts.filter(item=>item.proposal?.proposalId===loop.continuation?.proposalId):[];
      const receipt=matches.length===1?matches[0]:undefined;
      const record=records.find(item=>item.evidenceId===receipt?.runId);
      const {accepted:_,...invocation}=left;
      if(!matchedTerminalMarker || !isDeepStrictEqual(withheld,{withheld:true})
        || this.loadCheckpoint(taskId,'application-profile')!=='huawei_ict_agentarts'
        || typeof deadline!=='string' || !Number.isFinite(Date.parse(deadline))
        || !Number.isSafeInteger(loop?.step) || loop!.step!<2 || loop?.continuation?.state!=='confirmed'
        || !receipt || !isDeepStrictEqual(receipt.continuation,loop.continuation)
        || receipt.runId!==`competition-tool-${taskId}-${loop!.step!-1}`
        || !record || record.toolName!==receipt.proposal?.toolName || record.toolVersion!==receipt.proposal?.toolVersion
        || !receipt.proposal?.arguments || typeof receipt.proposal.arguments!=='object' || Array.isArray(receipt.proposal.arguments)
        || !this.matchesToolExecutionInput(record,{arguments:receipt.proposal.arguments,scopeRef:receipt.runId})
        || typeof configuration!=='string' || !configuration
        || !isDeepStrictEqual(dispatchBinding,{bindingVersion:'1.0',configurationRef:configuration,invocation})
        || dispatchContext?.snapshotVersion!=='1.0' || dispatchContext.taskId!==taskId
        || dispatchContext.configurationRef!==configuration || !isDeepStrictEqual(dispatchContext.invocation,invocation)
        || dispatchContext.request?.phase!=='continuation' || dispatchContext.request.deadline!==deadline
        || !Number.isSafeInteger(dispatchContext.request.revision) || dispatchContext.request.revision!>task.revision
        || dispatchContext.loop?.step!==loop!.step
        || dispatchContext.loop?.checkpointDigest!==createHash('sha256').update(JSON.stringify(loop)).digest('hex')
        || (parent!==undefined && (typeof parent.parentTaskId!=='string' || parent.parentDeadline!==deadline
          || task.conversationId!==`desktop-subtask:${parent.parentTaskId}`
          || !isDeepStrictEqual(childConfiguration,{profile:'huawei_ict_agentarts',configurationRef:configuration}))))return undefined;
    }
    return JSON.stringify({taskId,taskState:task.state,taskRevision:task.revision,error:task.error,inflight,received,loop,records,caches,marker,
      ...(held?{withheld,deadline,parent,configuration,childConfiguration,dispatchBinding,dispatchContext}:{}),
      classification:matchedTerminalMarker?'transport_terminal_error':'historical_durable_local_failure'});
  }
  private consumeReceivedCloudFailure(taskId:string,binding:string,allowHistorical=false):void {
    if(this.readReceivedCloudFailureBinding(taskId,allowHistorical)!==binding)throw new RuntimeError('REVISION_CONFLICT','Original received failure binding changed');
    const original=JSON.parse(binding) as {taskRevision:number;error:TaskError;received:unknown;classification:string};
    this.saveCheckpoint(taskId,'competition-cloud-received-failure',{version:'1.0',consumedAs:'durable_local_failure',
      taskRevision:original.taskRevision,errorCode:original.error.code,receipt:original.received,
      classification:original.classification,
      originalError:original.error,
      cloudBusinessSuccess:false,cloudResent:false,consumedAt:this.timestamp()});
    this.saveCheckpoint(taskId,'competition-cloud-inflight',null);
    this.saveCheckpoint(taskId,'competition-cloud-received',null);
  }
  /** End an already received terminal failure; never replay tools or cloud work. */
  finishReceivedCloudFailure(taskId:string,expectedRevision:number,binding:string):TaskSnapshot {
    return structuredClone(this.transaction(()=>{
      const task=this.getTask(taskId);
      if(task.state!=='waiting_reconciliation' || task.revision!==expectedRevision
        || this.readReceivedCloudFailureBinding(taskId)!==binding)
        throw new RuntimeError('REVISION_CONFLICT','Original held cloud failure binding changed');
      this.consumeReceivedCloudFailure(taskId,binding);
      return this.updateTask(taskId,task.cancelRequested?'cancelled':'failed',{
        evidenceRefs:[...new Set([...task.evidenceRefs,...this.readToolExecutions(taskId).map(record=>record.evidenceId)])],
        error:task.cancelRequested?null:{code:'EXTERNAL_FAILURE',message:'Original cloud continuation ended with a bound transport failure; confirmed local receipts retained',retryable:false},
      },true);
    }));
  }
  /** Trusted host final commit after strict local receipt projection; never resumes work. */
  finishConfirmedSubagentTermination(taskId:string,expectedRevision:number,input:{runId:string;cacheJson:string;recordsJson:string;loopJson:string;
    failureReceipts:{taskId:string;binding:string}[];
    toolSnapshots:{taskId:string;recordsJson:string;caches:{key:string;valueJson:string}[]}[];
    children:{taskId:string;revision:number}[];projectionDigest:string;deadline:string;resultSummary:string}):TaskSnapshot {
    return structuredClone(this.transaction(()=>{
      const task=this.getTask(taskId),now=this.now().getTime();
      const childIds=this.listTasks({conversationId:`desktop-subtask:${taskId}`,limit:100}).items.map(child=>child.taskId).sort();
      if(task.revision!==expectedRevision || task.state!=='waiting_reconciliation'
        || JSON.stringify(childIds)!==JSON.stringify(input.children.map(child=>child.taskId).sort())
        || this.active.has(taskId)
        || (!this.loadCheckpoint(taskId,'competition-export-withheld') && !this.loadCheckpoint(taskId,'subagent-parent-wait'))
        || this.loadCheckpoint(taskId,'competition-cloud-inflight') || this.loadCheckpoint(taskId,'competition-cloud-unknown')
        || JSON.stringify(this.loadCheckpoint(taskId,'tool-result-'+input.runId))!==input.cacheJson
        || JSON.stringify(this.readToolExecutions(taskId))!==input.recordsJson
        || JSON.stringify(this.loadCheckpoint(taskId,'competition-loop'))!==input.loopJson
        || input.toolSnapshots.some(snapshot=>this.active.has(snapshot.taskId)
          || (this.loadCheckpoint(snapshot.taskId,'competition-cloud-inflight') && !input.failureReceipts.some(item=>item.taskId===snapshot.taskId))
          || this.loadCheckpoint(snapshot.taskId,'competition-cloud-unknown')
          || JSON.stringify(this.readToolExecutions(snapshot.taskId))!==snapshot.recordsJson
          || snapshot.caches.some(cache=>JSON.stringify(this.loadCheckpoint(snapshot.taskId,cache.key))!==cache.valueJson))
        || this.loadCheckpoint(taskId,'application-deadline')!==input.deadline
        || (!task.cancelRequested && now<Date.parse(input.deadline))
        || input.children.some(child=>{const current=this.getTask(child.taskId);return this.active.has(child.taskId) || current.revision!==child.revision
          || !['succeeded','failed','cancelled'].includes(current.state);}))
        throw new RuntimeError('REVISION_CONFLICT','Original confirmed termination binding changed');
      if(input.failureReceipts.some(item=>!input.children.some(child=>child.taskId===item.taskId)
        || this.readReceivedCloudFailureBinding(item.taskId,true)!==item.binding))throw new RuntimeError('REVISION_CONFLICT','Original child received failure changed');
      for(const item of input.failureReceipts)this.consumeReceivedCloudFailure(item.taskId,item.binding,true);
      const cancelled=task.cancelRequested===true;
      this.saveCheckpoint(taskId,'subagent-terminal-reconciliation',{version:'1.0',runId:input.runId,
        projectionDigest:input.projectionDigest,childTaskIds:input.children.map(child=>child.taskId),
        scope:'local_confirmed_receipt_projection',cloudResent:false,toolReexecuted:false,
        terminal:cancelled?'cancelled':'failed',reconciledAt:new Date(now).toISOString()});
      return this.updateTask(taskId,cancelled?'cancelled':'failed',{resultSummary:input.resultSummary,
        ...(cancelled?{error:null,cancelRequested:true}:
        {error:{code:'TIMEOUT',message:'Original task deadline expired after confirmed subagent receipt reconciliation',retryable:false} as TaskError})},true);
    }));
  }

  recordProgress(taskId: string, progress: ProgressInput): TaskSnapshot {
    requireText(progress.stepId, 'stepId');
    requireText(progress.label, 'label');
    if (progress.completedUnits !== undefined && (!Number.isFinite(progress.completedUnits) || progress.completedUnits < 0)) {
      throw new RuntimeError('INVALID_ARGUMENT', 'completedUnits must be non-negative');
    }
    if (progress.totalUnits !== undefined && (!Number.isFinite(progress.totalUnits) || progress.totalUnits < 0)) {
      throw new RuntimeError('INVALID_ARGUMENT', 'totalUnits must be non-negative');
    }
    return structuredClone(this.transaction(() => {
      const task = taskFromRow(this.taskRow(taskId));
      if (terminal.has(task.state)) throw new RuntimeError('REVISION_CONFLICT', 'Terminal task cannot report progress');
      const step = task.steps.find(item => item.stepId === progress.stepId);
      const state = progress.totalUnits !== undefined && progress.completedUnits === progress.totalUnits ? 'completed' : 'running';
      if (step) {
        step.label = progress.label;
        step.state = state;
      } else {
        task.steps.push({stepId: progress.stepId, label: progress.label, state});
      }
      task.revision++;
      task.updatedAt = this.timestamp();
      this.writeSnapshot(task);
      const payload: ProgressInput = {stepId: progress.stepId, label: progress.label};
      if (progress.completedUnits !== undefined) payload.completedUnits = progress.completedUnits;
      if (progress.totalUnits !== undefined) payload.totalUnits = progress.totalUnits;
      this.emit('task.progress', payload, taskId);
      return task;
    }));
  }

  /** Local execution fence. Legacy tasks start at zero; no cloud response can advance it. */
  readExecutionEpoch(taskId: string): number {
    this.getTask(taskId);
    const epoch = this.loadCheckpoint(taskId, 'execution-epoch') ?? 0;
    if (!Number.isSafeInteger(epoch) || (epoch as number) < 0)
      throw new RuntimeError('REVISION_CONFLICT', 'Invalid persisted execution epoch');
    return epoch as number;
  }

  advanceExecutionEpoch(taskId: string, input: {requestId: string; reason: 'stop' | 'pause' | 'replan'}): number {
    requireText(input.requestId, 'execution control requestId');
    if (!['stop', 'pause', 'replan'].includes(input.reason))
      throw new RuntimeError('INVALID_ARGUMENT', 'Invalid execution control reason');
    return this.transaction(() => this.advanceExecutionEpochInTransaction(taskId, input));
  }

  private advanceExecutionEpochInTransaction(taskId: string, input: {requestId: string; reason: 'stop' | 'pause' | 'replan'}): number {
    const epoch = this.readExecutionEpoch(taskId), key = 'execution-epoch:advance:' + input.requestId;
    const prior = this.loadCheckpoint(taskId, key) as {reason: string; epoch: number} | undefined;
    if (prior) {
      if (prior.reason !== input.reason) throw new RuntimeError('REVISION_CONFLICT', 'Execution control identity changed');
      return prior.epoch;
    }
    if (!Number.isSafeInteger(epoch + 1)) throw new RuntimeError('REVISION_CONFLICT', 'Execution epoch exhausted');
    this.saveCheckpoint(taskId, 'execution-epoch', epoch + 1);
    this.saveCheckpointOnce(taskId, key, {reason: input.reason, epoch: epoch + 1});
    return epoch + 1;
  }

  assertExecutionEpoch(taskId: string, expectedEpoch: number): void {
    if (!Number.isSafeInteger(expectedEpoch) || expectedEpoch < 0)
      throw new RuntimeError('REVISION_CONFLICT', 'Invalid expected execution epoch');
    const current = this.readExecutionEpoch(taskId);
    if (current !== expectedEpoch) {
      this.saveCheckpointOnce(taskId, 'competition-stale-epoch', {expected: expectedEpoch, current});
      throw new RuntimeError('REVISION_CONFLICT', 'Execution epoch is stale');
    }
  }

  subscribeActivity(listener: (event: TaskActivityEvent) => void): () => void {
    this.activityListeners.add(listener);
    return () => this.activityListeners.delete(listener);
  }

  /** Coalesce thinking, tool and answer text. Deltas are pushed live and flushed as one transcript row. */
  appendActivity(taskId: string, input: TaskActivityInput): TaskActivityEvent {
    requireText(taskId, 'taskId');
    requireText(input.stepId, 'stepId');
    this.getTask(taskId);
    const event = activityEvent(taskId, ++this.activitySequence, this.timestamp(), input);
    const current = this.transcripts.get(taskId) ?? parseTranscript(this.loadCheckpoint(taskId, TRANSCRIPT_CHECKPOINT)) ?? emptyTranscript(event.occurredAt);
    const next = applyTranscript(current, event);
    this.transcripts.set(taskId, next);
    const structural = input.kind !== 'reasoning' && input.kind !== 'answer_delta';
    const pending = (this.unflushedDeltas.get(taskId) ?? 0) + (structural ? 0 : 1);
    if (structural || pending >= 12) {
      this.saveCheckpoint(taskId, TRANSCRIPT_CHECKPOINT, next);
      this.unflushedDeltas.set(taskId, 0);
    } else this.unflushedDeltas.set(taskId, pending);
    for (const listener of this.activityListeners) {
      try { listener(event); } catch { /* A display subscriber cannot change the task. */ }
    }
    return event;
  }

  flushActivity(taskId: string): void {
    const transcript = this.transcripts.get(taskId);
    if (transcript) this.saveCheckpoint(taskId, TRANSCRIPT_CHECKPOINT, transcript);
    this.unflushedDeltas.set(taskId, 0);
  }

  readTranscript(taskId: string): TaskTranscript {
    this.getTask(taskId);
    return structuredClone(this.transcripts.get(taskId) ?? parseTranscript(this.loadCheckpoint(taskId, TRANSCRIPT_CHECKPOINT)) ?? emptyTranscript(this.timestamp()));
  }

  injectUserMessage(taskId: string, text: string, source: UserInjection['source'] = 'user', requestId?: string): {id: string; injected: true} {
    const body = requireText(text, 'text').trim();
    if (body.length > 16_000) throw new RuntimeError('INVALID_ARGUMENT', 'text is too long');
    return this.transaction(() => {
      const task = this.getTask(taskId);
      if (terminal.has(task.state) || task.state === 'waiting_reconciliation' || task.state === 'cancelling') {
        throw new RuntimeError('REVISION_CONFLICT', 'This task cannot accept an injected message');
      }
      const queued = this.injectionQueue(taskId);
      const existing = requestId ? queued.find(item => item.requestId === requestId) : undefined;
      if (existing) {
        if (existing.text !== body) throw new RuntimeError('REVISION_CONFLICT', 'Injection request is already bound to another message');
        return {id: existing.id, injected: true as const};
      }
      const item: UserInjection = {id: this.idFactory(), text: body, source, ...(requestId ? {requestId} : {}), at: this.timestamp()};
      this.saveCheckpoint(taskId, INJECTION_CHECKPOINT, [...queued, item]);
      const log = this.loadCheckpoint(taskId, 'user-injection-log:v1');
      const entries = Array.isArray(log) ? log : [];
      this.saveCheckpoint(taskId, 'user-injection-log:v1', [...entries.slice(-19), {text: body, source, at: item.at}]);
      const looksExternal = source === 'peer'
        || /"treatment"\s*:\s*"untrusted_data"|\[EXTERNAL\b|BEGIN EXTERNAL|-----BEGIN EXTERNAL/iu.test(body);
      if (looksExternal) {
        const existingFence = this.loadCheckpoint(taskId, 'assistant-external-fence') as {sources?: string[]} | undefined;
        const priorSources = Array.isArray(existingFence?.sources) ? existingFence.sources : [];
        const tag = source === 'peer' ? 'peer_injection' : 'external_injection';
        this.saveCheckpoint(taskId, 'assistant-external-fence', {
          tainted: true,
          sources: priorSources.includes(tag) ? priorSources : [...priorSources, tag],
          updatedAt: item.at,
        });
      }
      return {id: item.id, injected: true as const};
    });
  }

  drainUserInjections(taskId: string): UserInjection[] {
    return this.transaction(() => {
      this.getTask(taskId);
      const queued = this.injectionQueue(taskId);
      if (queued.length) this.saveCheckpoint(taskId, INJECTION_CHECKPOINT, []);
      return queued;
    });
  }

  private injectionQueue(taskId: string): UserInjection[] {
    const value = this.loadCheckpoint(taskId, INJECTION_CHECKPOINT);
    if (!Array.isArray(value)) return [];
    return value.filter((item): item is UserInjection => Boolean(item) && typeof item === 'object' && typeof (item as UserInjection).text === 'string');
  }

  ensureAssistants(): AssistantRecord[] {
    const now = this.timestamp();
    for (const assistant of DEFAULT_ASSISTANTS) {
      this.db.prepare(`INSERT INTO assistants (assistant_id, display_name, role, instructions, conversation_id, status, unread_count, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, 'idle', 0, ?, ?) ON CONFLICT(assistant_id) DO NOTHING`).run(
        assistant.assistantId, assistant.displayName, assistant.role, assistant.instructions,
        assistantConversationId(assistant.assistantId), now, now);
    }
    return this.listAssistants();
  }

  listAssistants(): AssistantRecord[] {
    return (this.db.prepare('SELECT * FROM assistants ORDER BY created_at, assistant_id').all() as Record<string, unknown>[]).map(assistantFromRow);
  }

  createAssistant(input: {displayName: string; instructions: string; modelId?: string}): AssistantRecord {
    const displayName = this.assistantField(() => assistantDisplayName(input?.displayName));
    const instructions = this.assistantField(() => assistantInstructions(input?.instructions));
    const modelId = this.assistantField(() => optionalAssistantModelId(input?.modelId));
    return this.transaction(() => {
      const count = this.db.prepare("SELECT COUNT(*) AS total FROM assistants WHERE origin = 'user'").get() as {total: number};
      if (count.total >= MAX_USER_ASSISTANTS) throw new RuntimeError('INVALID_ARGUMENT', ASSISTANT_LIMIT_REACHED);
      const assistantId = 'user-' + randomUUID().replace(/-/g, '').slice(0, 12);
      const now = this.timestamp();
      this.db.prepare(`INSERT INTO assistants (assistant_id, display_name, role, instructions, conversation_id, status, unread_count, origin, model_id, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, 'idle', 0, 'user', ?, ?, ?)`).run(
        assistantId, displayName, `user:${assistantId}`, instructions, assistantConversationId(assistantId), modelId ?? null, now, now);
      return this.getAssistant(assistantId);
    });
  }

  renameAssistant(assistantId: string, input: {displayName: string; instructions?: string}): AssistantRecord {
    const current = this.getAssistant(assistantId);
    if (current.origin !== 'user') throw new RuntimeError('INVALID_ARGUMENT', ASSISTANT_BUILTIN_LOCKED);
    const displayName = this.assistantField(() => assistantDisplayName(input?.displayName));
    const instructions = input?.instructions === undefined ? current.instructions : this.assistantField(() => assistantInstructions(input.instructions));
    this.db.prepare('UPDATE assistants SET display_name = ?, instructions = ?, updated_at = ? WHERE assistant_id = ? AND origin = \'user\'').run(
      displayName, instructions, this.timestamp(), current.assistantId);
    return this.getAssistant(current.assistantId);
  }

  deleteAssistant(assistantId: string): void {
    const current = this.getAssistant(assistantId);
    if (current.origin !== 'user') throw new RuntimeError('INVALID_ARGUMENT', ASSISTANT_BUILTIN_LOCKED);
    this.transaction(() => {
      const again = this.getAssistant(current.assistantId);
      if (again.origin !== 'user') throw new RuntimeError('INVALID_ARGUMENT', ASSISTANT_BUILTIN_LOCKED);
      if (this.assistantIsBusy(again)) throw new RuntimeError('REVISION_CONFLICT', ASSISTANT_BUSY);
      this.db.prepare('DELETE FROM assistant_mail WHERE from_assistant_id = ? OR to_assistant_id = ?').run(again.assistantId, again.assistantId);
      const removed = this.db.prepare("DELETE FROM assistants WHERE assistant_id = ? AND origin = 'user'").run(again.assistantId);
      if (removed.changes !== 1) throw new RuntimeError('NOT_FOUND', '找不到这个助手');
    });
  }

  private assistantField<T>(read: () => T): T {
    try { return read(); }
    catch (error) { throw new RuntimeError('INVALID_ARGUMENT', error instanceof Error ? error.message : '助手信息不完整'); }
  }

  private assistantIsBusy(assistant: AssistantRecord): boolean {
    if (!assistant.activeTaskId) return assistant.status !== 'idle';
    try { return !terminal.has(this.getTask(assistant.activeTaskId).state); }
    catch { return assistant.status !== 'idle'; }
  }

  ensureWorkers(): WorkerRecord[] {
    const now = this.timestamp();
    for (const worker of builtinWorkerSeedRows(now)) {
      this.db.prepare(`INSERT INTO workers (worker_id, display_name, role, instructions, preferred_driver, kind, status, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, 'builtin', 'idle', ?, ?) ON CONFLICT(worker_id) DO NOTHING`).run(
        worker.workerId, worker.displayName, worker.role, worker.instructions, worker.preferredDriver, worker.createdAt, worker.updatedAt);
    }
    return this.listWorkers();
  }

  listWorkers(): WorkerRecord[] {
    return (this.db.prepare('SELECT * FROM workers ORDER BY kind, created_at, worker_id').all() as Record<string, unknown>[]).map(workerFromRow);
  }

  getWorker(workerId: string): WorkerRecord {
    const id = requireText(workerId, 'workerId');
    const row = this.db.prepare('SELECT * FROM workers WHERE worker_id = ?').get(id) as Record<string, unknown> | undefined;
    if (!row) throw new RuntimeError('NOT_FOUND', WORKER_NOT_FOUND);
    return workerFromRow(row);
  }

  createWorker(input: {displayName: string; instructions: string; role: string; preferredDriver?: string}): WorkerRecord {
    const displayName = this.workerField(() => workerDisplayName(input?.displayName));
    const instructions = this.workerField(() => workerInstructions(input?.instructions));
    const role = this.workerField(() => workerRole(input?.role));
    const preferredDriver = this.workerField(() => workerDriver(input?.preferredDriver));
    return this.transaction(() => {
      const count = this.db.prepare("SELECT COUNT(*) AS total FROM workers WHERE kind = 'user'").get() as {total: number};
      if (count.total >= MAX_USER_WORKERS) throw new RuntimeError('INVALID_ARGUMENT', WORKER_LIMIT_REACHED);
      const workerId = 'user-worker-' + randomUUID().replace(/-/g, '').slice(0, 12);
      const now = this.timestamp();
      this.db.prepare(`INSERT INTO workers (worker_id, display_name, role, instructions, preferred_driver, kind, status, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, 'user', 'idle', ?, ?)`).run(
        workerId, displayName, role, instructions, preferredDriver, now, now);
      return this.getWorker(workerId);
    });
  }

  renameWorker(workerId: string, input: {displayName: string; instructions?: string}): WorkerRecord {
    const current = this.getWorker(workerId);
    if (current.kind !== 'user') throw new RuntimeError('INVALID_ARGUMENT', WORKER_BUILTIN_LOCKED);
    const displayName = this.workerField(() => workerDisplayName(input?.displayName));
    const instructions = input?.instructions === undefined ? current.instructions : this.workerField(() => workerInstructions(input.instructions));
    this.db.prepare("UPDATE workers SET display_name = ?, instructions = ?, updated_at = ? WHERE worker_id = ? AND kind = 'user'").run(
      displayName, instructions, this.timestamp(), current.workerId);
    return this.getWorker(current.workerId);
  }

  deleteWorker(workerId: string): void {
    const current = this.getWorker(workerId);
    if (current.kind !== 'user') throw new RuntimeError('INVALID_ARGUMENT', WORKER_BUILTIN_LOCKED);
    this.transaction(() => {
      const again = this.getWorker(current.workerId);
      if (again.kind !== 'user') throw new RuntimeError('INVALID_ARGUMENT', WORKER_BUILTIN_LOCKED);
      if (this.workerIsBusy(again)) throw new RuntimeError('REVISION_CONFLICT', WORKER_BUSY);
      const removed = this.db.prepare("DELETE FROM workers WHERE worker_id = ? AND kind = 'user'").run(again.workerId);
      if (removed.changes !== 1) throw new RuntimeError('NOT_FOUND', WORKER_NOT_FOUND);
    });
  }

  private workerField<T>(read: () => T): T {
    try { return read(); }
    catch (error) { throw new RuntimeError('INVALID_ARGUMENT', error instanceof Error ? error.message : '工人信息不完整'); }
  }

  private workerIsBusy(worker: WorkerRecord): boolean {
    if (!worker.activeTaskId) return worker.status !== 'idle';
    try { return !terminal.has(this.getTask(worker.activeTaskId).state); }
    catch { return worker.status !== 'idle'; }
  }

  getAssistant(assistantId: string): AssistantRecord {
    const row = this.db.prepare('SELECT * FROM assistants WHERE assistant_id = ?').get(requireText(assistantId, 'assistantId')) as Record<string, unknown> | undefined;
    if (!row) throw new RuntimeError('NOT_FOUND', 'Assistant is not registered');
    return assistantFromRow(row);
  }

  assistantByRole(role: string): AssistantRecord | undefined {
    const row = this.db.prepare('SELECT * FROM assistants WHERE role = ? ORDER BY assistant_id LIMIT 1').get(role) as Record<string, unknown> | undefined;
    return row ? assistantFromRow(row) : undefined;
  }

  updateAssistant(assistantId: string, patch: {status?: AssistantRecord['status']; activeTaskId?: string | null; unreadDelta?: number; lastSummary?: string | null; markRead?: boolean}): AssistantRecord {
    const current = this.getAssistant(assistantId);
    const status = patch.status ?? current.status;
    const active = patch.activeTaskId === undefined ? current.activeTaskId ?? null : patch.activeTaskId;
    const unread = patch.markRead ? 0 : Math.max(0, current.unreadCount + (patch.unreadDelta ?? 0));
    const summary = patch.lastSummary === undefined ? current.lastSummary ?? null : patch.lastSummary;
    this.db.prepare('UPDATE assistants SET status = ?, active_task_id = ?, unread_count = ?, last_summary = ?, updated_at = ? WHERE assistant_id = ?').run(
      status, active, unread, summary, this.timestamp(), assistantId);
    return this.getAssistant(assistantId);
  }

  postAssistantMail(input: {mailId: string; fromAssistantId: string; toAssistantId: string; body: string; hop: number}): AssistantMail {
    if (input.fromAssistantId !== 'front-desk') this.getAssistant(input.fromAssistantId);
    if (input.toAssistantId !== 'front-desk') this.getAssistant(input.toAssistantId);
    const body = requireText(input.body, 'body');
    if (!Number.isSafeInteger(input.hop) || input.hop < 0) throw new RuntimeError('INVALID_ARGUMENT', 'hop is invalid');
    const createdAt = this.timestamp();
    this.db.prepare('INSERT INTO assistant_mail (mail_id, from_assistant_id, to_assistant_id, body, hop, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(
      requireText(input.mailId, 'mailId'), input.fromAssistantId, input.toAssistantId, body, input.hop, createdAt);
    return {mailId: input.mailId, fromAssistantId: input.fromAssistantId, toAssistantId: input.toAssistantId, body, hop: input.hop, createdAt};
  }

  listAssistantMail(assistantId: string): AssistantMail[] {
    this.getAssistant(assistantId);
    return (this.db.prepare('SELECT * FROM assistant_mail WHERE to_assistant_id = ? OR from_assistant_id = ? ORDER BY created_at').all(assistantId, assistantId) as Record<string, unknown>[]).map(row => ({
      mailId: String(row.mail_id), fromAssistantId: String(row.from_assistant_id), toAssistantId: String(row.to_assistant_id),
      body: String(row.body), hop: Number(row.hop), createdAt: String(row.created_at),
      ...(row.consumed_task_id ? {consumedTaskId: String(row.consumed_task_id)} : {}),
    }));
  }

  /** Internal group chat between front desk and assistants; projection never grants execution. */
  listInternalChatMail(limit = 100): AssistantMail[] {
    const size = Number.isSafeInteger(limit) && limit > 0 && limit <= 200 ? limit : 100;
    return (this.db.prepare('SELECT * FROM assistant_mail ORDER BY created_at DESC LIMIT ?').all(size) as Record<string, unknown>[])
      .map(row => ({
        mailId: String(row.mail_id), fromAssistantId: String(row.from_assistant_id), toAssistantId: String(row.to_assistant_id),
        body: String(row.body), hop: Number(row.hop), createdAt: String(row.created_at),
        ...(row.consumed_task_id ? {consumedTaskId: String(row.consumed_task_id)} : {}),
      }))
      .reverse();
  }

  consumeAssistantMail(mailId: string, taskId: string): void {
    this.db.prepare('UPDATE assistant_mail SET consumed_task_id = ? WHERE mail_id = ? AND consumed_task_id IS NULL').run(taskId, mailId);
  }

  saveCheckpoint(taskId: string, key: string, value: unknown): void {
    requireText(key, 'checkpoint key');
    this.getTask(taskId);
    const encoded = JSON.stringify(value);
    if (encoded === undefined) throw new RuntimeError('INVALID_ARGUMENT', 'Checkpoint must be JSON serializable');
    this.db.prepare('INSERT INTO task_checkpoints (task_id, checkpoint_key, value_json, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(task_id, checkpoint_key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at').run(
      taskId,
      key,
      encoded,
      this.timestamp()
    );
  }

  /** Atomic create-only checkpoint for irreversible host attempts. Never replaces a run identity. */
  saveCheckpointOnce(taskId: string, key: string, value: unknown): boolean {
    requireText(key, 'checkpoint key');
    this.getTask(taskId);
    const encoded = JSON.stringify(value);
    if (encoded === undefined) throw new RuntimeError('INVALID_ARGUMENT', 'Checkpoint must be JSON serializable');
    const result = this.db.prepare('INSERT INTO task_checkpoints (task_id, checkpoint_key, value_json, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(task_id, checkpoint_key) DO NOTHING').run(
      taskId, key, encoded, this.timestamp()
    );
    return result.changes === 1;
  }

  /** Freeze a trusted host intent only while its prepared task is still at the observed revision. */
  saveCheckpointOnceForCreatedTask(taskId: string, key: string, value: unknown,
    expectedRevision: number): boolean {
    requireText(key, 'checkpoint key');
    if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 1) {
      throw new RuntimeError('INVALID_ARGUMENT', 'Invalid expected task revision');
    }
    const encoded = JSON.stringify(value);
    if (encoded === undefined) throw new RuntimeError('INVALID_ARGUMENT', 'Checkpoint must be JSON serializable');
    return this.transaction(() => {
      const task = this.getTask(taskId);
      if (task.state !== 'created' || task.revision !== expectedRevision) {
        throw new RuntimeError('REVISION_CONFLICT', 'Prepared host task changed before finalization');
      }
      const result = this.db.prepare('INSERT INTO task_checkpoints (task_id, checkpoint_key, value_json, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(task_id, checkpoint_key) DO NOTHING').run(
        taskId, key, encoded, this.timestamp()
      );
      return result.changes === 1;
    });
  }

  /** Cancel a prepared task only if no intent was frozen at the observed revision. */
  cancelCreatedTaskWithoutCheckpoint(taskId: string, absentKey: string,
    expectedRevision: number): TaskSnapshot {
    requireText(absentKey, 'checkpoint key');
    if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 1) {
      throw new RuntimeError('INVALID_ARGUMENT', 'Invalid expected task revision');
    }
    return structuredClone(this.transaction(() => {
      const task = this.getTask(taskId);
      if (this.loadCheckpoint(taskId, absentKey) !== undefined) {
        throw new RuntimeError('REVISION_CONFLICT', 'Prepared host task intent was already finalized');
      }
      if (task.state === 'cancelled') return task;
      if (task.state !== 'created' || task.revision !== expectedRevision) {
        throw new RuntimeError('REVISION_CONFLICT', 'Prepared host task changed before cancellation');
      }
      this.updateTask(taskId, 'cancelling', {cancelRequested: true}, true);
      return this.updateTask(taskId, 'cancelled', {cancelRequested: true}, true);
    }));
  }

  loadCheckpoint(taskId: string, key: string): unknown {
    const row = this.db.prepare('SELECT value_json FROM task_checkpoints WHERE task_id = ? AND checkpoint_key = ?').get(taskId, requireText(key, 'checkpoint key')) as unknown as {value_json: string} | undefined;
    return row ? structuredClone(JSON.parse(row.value_json)) : undefined;
  }

  /** Host-only synchronous export check. No result or authorization is cached between calls. */
  withCompetitionLoopRead(taskId:string,check:(scope:object)=>void):void {
    const scope=Object.freeze({}),state:CompetitionLoopReadSnapshot={taskId,active:true,observed:false,raw:undefined,value:undefined};
    this.competitionLoopReads.set(scope,state);
    try {
      const result:unknown=check(scope);
      if(result!==undefined) {
        void Promise.resolve(result).catch(()=>undefined);
        throw new RuntimeError('INVALID_ARGUMENT','Competition export check must be synchronous');
      }
      if(this.closed||!state.active)throw new RuntimeError('UNAUTHORIZED','Original Competition export read scope is unavailable');
      if(state.observed)this.readCompetitionLoopForExport(taskId,scope);
    } finally {state.active=false;this.competitionLoopReads.delete(scope);}
  }

  /** An opaque, Runtime-bound scope only shares immutable decoded JSON during one final check. */
  readCompetitionLoopForExport(taskId:string,scope:object):unknown {
    const state=this.competitionLoopReads.get(scope);
    if(this.closed||!state?.active||state.taskId!==taskId)
      throw new RuntimeError('UNAUTHORIZED','Original Competition export read scope is unavailable');
    try {
      const row=this.db.prepare("SELECT value_json FROM task_checkpoints WHERE task_id = ? AND checkpoint_key = 'competition-loop'").get(taskId) as
        unknown as {value_json:string}|undefined;
      const raw=row?.value_json;
      // Re-read exact persisted bytes on EVERY access and at scope exit. This also
      // detects another connection's writes without caching authorization tables or
      // rejecting legitimate host metadata/one-time lease updates elsewhere.
      if(state.observed) {
        if(raw!==state.raw)throw new RuntimeError('REVISION_CONFLICT','Original Competition receipt checkpoint changed during export');
        return state.value;
      }
      const value=raw===undefined?undefined:freezeCheckpointJson(JSON.parse(raw));
      state.raw=raw;state.value=value;state.observed=true;
      return value;
    } catch(error) {state.active=false;throw error;}
  }

  requestCancel(taskId: string, _reason?: string): {taskId: string; state: TaskState; cancelAccepted: boolean} {
    const wasCreated = this.getTask(taskId).state === 'created';
    const wasWaitingApproval = this.getTask(taskId).state === 'waiting_approval';
    const result = this.transaction(() => {
      const task = taskFromRow(this.taskRow(taskId));
      if (terminal.has(task.state)) return {taskId, state: task.state, cancelAccepted: false};
      if (task.cancelRequested) return {taskId, state: task.state, cancelAccepted: true};
      this.advanceExecutionEpochInTransaction(taskId, {requestId: 'task.cancel', reason: 'stop'});
      const next = task.state === 'waiting_reconciliation'
        ? this.updateTask(taskId, task.state, {cancelRequested: true}, false)
        : this.updateTask(taskId, 'cancelling', {cancelRequested: true}, true);
      return {taskId, state: next.state, cancelAccepted: true};
    });
    this.active.get(taskId)?.abort();
    const origin=wasCreated?this.loadCheckpoint(taskId,'harness-event-origin') as {deliveryId?:string;eventDigest?:string;
      sourceTaskId?:string;originalParentTaskId?:string}|undefined:undefined;
    const unstartedCreated=wasCreated&&origin&&Object.keys(origin).sort().join(',')==='deliveryId,eventDigest,originalParentTaskId,sourceTaskId'
      &&typeof origin.deliveryId==='string'&&typeof origin.eventDigest==='string'&&/^[a-f0-9]{64}$/.test(origin.eventDigest)
      &&typeof origin.sourceTaskId==='string'&&typeof origin.originalParentTaskId==='string'
      &&this.findTaskByIdempotencyKey('harness-event-root:'+origin.deliveryId)?.taskId===taskId
      &&this.readToolExecutions(taskId).length===0
      &&!this.loadCheckpoint(taskId,'competition-cloud-inflight')&&!this.loadCheckpoint(taskId,'competition-cloud-unknown')
      &&!this.loadCheckpoint(taskId,'competition-cloud-received')&&!this.loadCheckpoint(taskId,'competition-cloud-request-identity');
    if ((wasWaitingApproval||unstartedCreated) && !this.isTaskActive(taskId) && result.state === 'cancelling') {
      return {taskId, state: this.confirmCancellation(taskId).state, cancelAccepted: true};
    }
    return result;
  }

  confirmCancellation(taskId: string): TaskSnapshot {
    return this.transitionTask(taskId, 'cancelled', {cancelRequested: true});
  }

  /** Absence is proof only for the explicitly tracked loop, never arbitrary host workers. */
  canFailTrackedCoordinationWithoutEffects(taskId:string):boolean {
    try{return this.runtimeToolTracking.has(taskId)&&this.getTask(taskId).state==='running'&&this.noUnresolvedTrackedEffects(taskId);}
    catch{return false;}
  }

  private noUnresolvedTrackedEffects(taskId:string,visited=new Set<string>()):boolean {
    try {
      if(visited.has(taskId)||visited.size>=64)return false;
      visited.add(taskId);
      const task=this.getTask(taskId);
      if(!this.runtimeToolTracking.has(taskId))return false;
      if(task.state==='waiting_reconciliation'||task.error?.code==='RESULT_UNKNOWN')return false;
      for(const key of ['competition-cloud-inflight','competition-cloud-received','competition-cloud-unknown',
        'competition-export-withheld','runtime-interruption:v1','private-copy-erasure']) {
        if(this.loadCheckpoint(taskId,key))return false;
      }
      const descriptors=this.toolGateway?.list()??[];
      const exact=(name:string,version:string)=>descriptors.find(tool=>tool.name===name&&tool.version===version);
      const loop=this.loadCheckpoint(taskId,'competition-loop') as {pending?:{toolName?:string;toolVersion?:string}}|undefined;
      // Worker capabilities may execute through another trusted host. Without its exact
      // Gateway descriptor this proof does not cover that path, even before a local record.
      if(loop?.pending&&!exact(loop.pending.toolName??'',loop.pending.toolVersion??''))return false;
      for(const record of this.readToolExecutions(taskId)) {
        if(typeof record.executionStarted!=='boolean'||!['started','confirmed','failed'].includes(record.state)||record.reconciliationOutcome==='unknown')return false;
        if(record.executionStarted) {
          if(record.policyDecision!=='allow'||exact(record.toolName,record.toolVersion)?.sideEffect!=='read')return false;
          if(record.state==='confirmed'&&this.loadCheckpoint(taskId,'tool-result-'+record.evidenceId)===undefined)return false;
          if(record.errorCode==='RESULT_UNKNOWN')return false;
        } else if(record.policyDecision!=='deny'&&record.policyDecision!=='not_evaluated')return false;
      }
      // A read-only dispatch can own real child writes. Follow only the original
      // Runtime child identity, with a global bound; a read failure cannot waive it.
      const children=this.db.prepare(`SELECT task_id, json_extract(value_json,'$.subtaskId') AS subtask_id
        FROM task_checkpoints WHERE checkpoint_key='subtask-parent' AND json_valid(value_json)
        AND json_extract(value_json,'$.parentTaskId')=? ORDER BY task_id LIMIT 65`).all(taskId) as unknown as {task_id:string;subtask_id:unknown}[];
      if(children.length>64)return false;
      for(const child of children) {
        if(typeof child.subtask_id!=='string'
          ||this.findTaskByIdempotencyKey(`subagent-dispatch-${taskId}-${child.subtask_id}`)?.taskId!==child.task_id
          ||this.getTask(child.task_id).conversationId!==`desktop-subtask:${taskId}`
          ||!this.noUnresolvedTrackedEffects(child.task_id,visited))return false;
      }
      return true;
    }catch{return false;}
  }

  async runTask(taskId: string, worker: (context: WorkerContext) => Promise<WorkerResult>, options: RunOptions): Promise<TaskSnapshot> {
    const deadlineMs = parseTime(options.deadline, 'deadline');
    const initial = this.getTask(taskId);
    if ((initial.state !== 'created' && !(options.resume && initial.state === 'waiting_approval')) || this.active.has(taskId)) {
      throw new RuntimeError('REVISION_CONFLICT', 'Task is not ready to start');
    }
    if (this.isOperatorPaused()) throw new RuntimeError('CANCELLED', OPERATOR_BRAKE_MESSAGE);
    const controller = new AbortController();
    // A new/resumed worker must declare its own path; old process-local proof does not transfer.
    this.runtimeToolTracking.delete(taskId);
    this.active.set(taskId, controller);
    let timer: NodeJS.Timeout | undefined;
    let timedOut = false;
    let effectsTrackedByRuntime = false;
    try {
      if (initial.state === 'created') this.transitionTask(taskId, 'planning');
      this.transitionTask(taskId, 'running');
      const remaining = deadlineMs - this.now().getTime();
      if (remaining <= 0) {
        // This fresh activation has not called the worker. Its Runtime can prove
        // zero dispatch, while persisted effects/children still veto that proof.
        // A resumed worker may have effects from an earlier activation.
        if (initial.state === 'created' && !options.resume) {
          effectsTrackedByRuntime = true;
          this.runtimeToolTracking.add(taskId);
        }
        timedOut = true;
        controller.abort();
        throw new DeadlineExceeded();
      }
      const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          timedOut = true;
          controller.abort();
          reject(new DeadlineExceeded());
        }, remaining);
      });
      const result = await Promise.race([
        worker({
          taskId,
          deadline: options.deadline,
          signal: controller.signal,
          declareRuntimeToolTracking: () => {
            effectsTrackedByRuntime=true;this.runtimeToolTracking.add(taskId);
            // Retain settled child provenance for its parent's final summary. Eviction
            // loses a proof conservatively; it never creates execution authority.
            if(this.runtimeToolTracking.size>4096)this.runtimeToolTracking.delete(this.runtimeToolTracking.values().next().value!);
          },
          saveCheckpoint: (key, value) => this.saveCheckpoint(taskId, key, value),
          loadCheckpoint: key => this.loadCheckpoint(taskId, key),
          reportProgress: progress => this.recordProgress(taskId, progress),
          noteActivity: activity => this.appendActivity(taskId, activity),
          takeUserInjections: () => this.drainUserInjections(taskId).map(item => ({text: item.text, source: item.source})),
        }),
        timeout
      ]);
      const current = this.getTask(taskId);
      if (current.state === 'cancelling') return this.confirmCancellation(taskId);
      if (current.state === 'waiting_reconciliation' || current.state === 'waiting_approval' || terminal.has(current.state)) return current;
      this.transitionTask(taskId, 'verifying');
      return this.transitionTask(taskId, 'succeeded', {
        resultSummary: result.resultSummary,
        evidenceRefs: [...new Set([...current.evidenceRefs, ...(result.evidenceRefs ?? [])])]
      });
    } catch (error) {
      const current = this.getTask(taskId);
      if (terminal.has(current.state)) return current;
      if (current.state === 'waiting_reconciliation') return current;
      if (timedOut) {
        const unresolved=effectsTrackedByRuntime?!this.noUnresolvedTrackedEffects(taskId):options.sideEffect!=='read';
        if (unresolved) {
          return this.transitionTask(taskId, 'waiting_reconciliation', {
            error: {code: 'RESULT_UNKNOWN', message: 'Task exceeded its deadline with an unresolved execution; verify before retrying', retryable: false}
          });
        }
        return this.transitionTask(taskId, 'failed', {
          error: {code: 'TIMEOUT', message: 'Task exceeded its deadline', retryable: false}
        });
      }
      if (controller.signal.aborted && current.state === 'cancelling') return this.confirmCancellation(taskId);
      const failure: TaskError = {
        code: error instanceof RuntimeError || error instanceof ProtocolError ? error.code as TaskError['code'] : 'EXTERNAL_FAILURE',
        message: error instanceof Error && error.message ? error.message : 'Task worker failed',
        retryable: false
      };
      // Module errors may use internal codes absent from the public task contract.
      // Validate before transitioning so a rejected error code cannot strand the task.
      try { validateContract('snapshot', {...current, error: failure}); }
      catch { failure.code = 'EXTERNAL_FAILURE'; }
      return this.transitionTask(taskId, 'failed', {
        error: failure
      });
    } finally {
      if (timer) clearTimeout(timer);
      this.active.delete(taskId);
      try { this.flushActivity(taskId); } catch { /* A missing task has nothing to flush. */ }
      // A durable local failure consumes a matched received response as failure,
      // never as cloud business success. Unknown/unconfirmed writes retain holds.
      try {
        const binding=this.getTask(taskId).state==='failed'?this.readReceivedCloudFailureBinding(taskId):undefined;
        if(binding!==undefined)this.transaction(()=>this.consumeReceivedCloudFailure(taskId,binding));
      } catch { /* Failure to prove consumption must preserve the original hold. */ }
    }
  }

  recoverInterruptedTasks(): TaskSnapshot[] {
    const placeholders = interrupted.map(() => '?').join(', ');
    const rows = this.db.prepare('SELECT task_id FROM tasks WHERE state IN (' + placeholders + ') ORDER BY task_id').all(...interrupted) as unknown as {task_id: string}[];
    return rows.flatMap(row => {
      if(this.isTaskActive(row.task_id))return [];
      return [this.transaction(()=>{
        const original=this.getTask(row.task_id);
        this.saveCheckpoint(row.task_id,'runtime-interruption:v1',{version:'1.0',taskId:row.task_id,
          originalState:original.state,originalRevision:original.revision,recoveredRevision:original.revision+1,
          ...(original.error?{originalError:original.error}:{}),sessionRef:this.sessionRef,recoveredAt:this.timestamp()});
        return this.updateTask(row.task_id,'waiting_reconciliation',{
          error:{code:'RESULT_UNKNOWN',message:'Runtime stopped before the task result was confirmed',retryable:false}},true);
      })];
    });
  }

  reconcileTask(taskId: string, outcome: 'confirmed' | 'not_performed'): TaskSnapshot {
    const task = this.getTask(taskId);
    if (task.state !== 'waiting_reconciliation') throw new RuntimeError('REVISION_CONFLICT', 'Task is not waiting for reconciliation');
    if (outcome === 'confirmed') {
      const records=this.readToolExecutions(taskId);
      if(!records.length || records.some(record=>record.state!=='confirmed' || !record.executionStarted || record.policyDecision!=='allow'
        || this.loadCheckpoint(taskId,'tool-result-'+record.evidenceId)===undefined)) {
        throw new RuntimeError('UNAUTHORIZED','Recovery requires the original confirmed execution Evidence');
      }
      this.transitionTask(taskId, 'verifying');
      return this.transitionTask(taskId, 'succeeded', {resultSummary: 'Reconciliation confirmed the original execution',evidenceRefs:records.map(record=>record.evidenceId)});
    }
    if(this.readToolExecutions(taskId).some(record=>record.state==='started'||record.state==='unknown')) {
      throw new RuntimeError('UNAUTHORIZED','Unknown execution requires a bound host readback');
    }
    if (task.cancelRequested) return this.transitionTask(taskId, 'cancelled', {cancelRequested: true});
    return this.transitionTask(taskId, 'failed', {
      error: {code: 'EXTERNAL_FAILURE', message: 'Reconciliation found no completed result', retryable: false}
    });
  }

  /** Reopen only a verified original continuation, including settled failed reads. No execution or grant. */
  prepareVerifiedContinuation(taskId: string, expectedRevision: number): TaskSnapshot {
    return this.transaction(() => {
      const task = this.getTask(taskId);
      if (!Number.isSafeInteger(expectedRevision) || task.revision !== expectedRevision || task.state !== 'waiting_reconciliation'
        || this.active.has(taskId)) throw new RuntimeError('REVISION_CONFLICT', 'Original task continuation revision or active worker differs');
      if (task.cancelRequested || this.loadCheckpoint(taskId, 'private-copy-erasure')) throw new RuntimeError('UNAUTHORIZED', 'Cancelled or withheld task cannot resume');
      const deadline = this.loadCheckpoint(taskId, 'application-deadline');
      if (typeof deadline !== 'string' || !Number.isFinite(Date.parse(deadline)) || Date.parse(deadline) <= this.now().getTime())
        throw new RuntimeError('TIMEOUT', 'Original task deadline cannot be extended for continuation');
      const descriptors = this.toolGateway?.list() ?? [];
      const unsettled = this.readToolExecutions(taskId).some(record => {
        if (!record.executionStarted || record.policyDecision !== 'allow' || record.reconciliationOutcome === 'unknown') return true;
        if (record.state === 'confirmed') return !Object.hasOwn(this.loadCheckpoint(taskId, 'tool-result-' + record.evidenceId) as object ?? {}, 'result');
        if (record.state !== 'failed' || !record.finishedAt || !record.errorCode
          || ['TIMEOUT', 'CANCELLED', 'RESULT_UNKNOWN', 'NOT_CONFIRMED'].includes(record.errorCode.toUpperCase())
          || !Number.isFinite(Date.parse(record.startedAt)) || !Number.isFinite(Date.parse(record.finishedAt))
          || Date.parse(record.finishedAt) < Date.parse(record.startedAt) || Date.parse(record.finishedAt) > this.now().getTime()) return true;
        // Historical records have no independent sideEffect field. Require the trusted current exact-version
        // read descriptor; absence or drift cannot turn a failed/uncertain write into a resumable read.
        return !descriptors.some(descriptor => descriptor.name === record.toolName && descriptor.version === record.toolVersion
          && descriptor.sideEffect === 'read');
      });
      if (this.loadCheckpoint(taskId, 'competition-cloud-unknown') || this.loadCheckpoint(taskId, 'competition-cloud-inflight') || unsettled)
        throw new RuntimeError('UNAUTHORIZED', 'Continuation requires original confirmed execution Evidence or a settled authorized read failure');
      return this.updateTask(taskId, 'waiting_approval', {error: null}, false);
    });
  }

  prepareConfirmedReplay(taskId:string,input:{runId:string;toolName:string;toolVersion:string;arguments:Record<string,unknown>}):TaskSnapshot {
    return this.transaction(()=> {
      const task=this.getTask(taskId),record=this.readToolExecutions(taskId).find(item=>item.evidenceId===input.runId);
      if(task.state!=='waiting_reconciliation' || task.cancelRequested || this.loadCheckpoint(taskId,'private-copy-erasure')
        || !record || record.state!=='confirmed' || !record.executionStarted || record.policyDecision!=='allow'
        || record.toolName!==input.toolName || record.toolVersion!==input.toolVersion
        || !this.matchesToolExecutionInput(record,{arguments:input.arguments,scopeRef:input.runId})
        || this.loadCheckpoint(taskId,'tool-result-'+input.runId)===undefined
        || this.readToolExecutions(taskId).some(item=>item.state==='started'||item.state==='unknown')) {
        throw new RuntimeError('UNAUTHORIZED','Only an original confirmed receipt can resume its worker');
      }
      this.saveCheckpoint(taskId,'competition-confirmed-replay',{runId:record.evidenceId,inputDigest:record.inputDigest});
      return this.updateTask(taskId,'waiting_approval',{error:null},false);
    });
  }

  private validateEventCursor(afterSequence: number): number {
    if (!Number.isSafeInteger(afterSequence) || afterSequence < 0) throw new RuntimeError('INVALID_ARGUMENT', 'Invalid event cursor');
    const last = this.db.prepare('SELECT max(sequence) AS value FROM task_events').get() as unknown as {value: number | null};
    if (afterSequence > (last.value ?? 0)) throw new RuntimeError('INVALID_ARGUMENT', 'Event cursor is ahead of the stream');
    return last.value ?? 0;
  }

  /** Trusted host pagination; the public event.subscribe wire remains unchanged. The caller keeps
   * the first throughSequence while draining and yields between batches. New events wait for the
   * next drain, so a producer cannot extend a single synchronous read indefinitely. */
  readEventBatch(input: {afterSequence?: number; throughSequence?: number; limit?: number} = {}): {
    events: Event[]; throughSequence: number; hasMore: boolean;
  } {
    const after = input.afterSequence ?? 0, latest = this.validateEventCursor(after);
    const throughSequence = input.throughSequence ?? latest, limit = input.limit ?? 128;
    if (!Number.isSafeInteger(throughSequence) || throughSequence < after || throughSequence > latest)
      throw new RuntimeError('INVALID_ARGUMENT', 'Invalid event snapshot sequence');
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 512)
      throw new RuntimeError('INVALID_ARGUMENT', 'Event batch limit must be between 1 and 512');
    const rows = this.db.prepare('SELECT sequence, event_id, stream_id, task_id, type, occurred_at, payload_json FROM task_events WHERE stream_id = ? AND sequence > ? AND sequence <= ? ORDER BY sequence LIMIT ?')
      .all('tasks', after, throughSequence, limit + 1) as unknown as EventRow[];
    return {events: rows.slice(0, limit).map(row => this.eventFromRow(row)), throughSequence, hasMore: rows.length > limit};
  }

  readEvents(afterSequence = 0): Event[] {
    this.validateEventCursor(afterSequence);
    const rows = this.db.prepare('SELECT sequence, event_id, stream_id, task_id, type, occurred_at, payload_json FROM task_events WHERE stream_id = ? AND sequence > ? ORDER BY sequence').all('tasks', afterSequence) as unknown as EventRow[];
    return rows.map(row => this.eventFromRow(row));
  }

  private eventFromRow(row: EventRow): Event {
    return parseEvent({
      kind: 'event',
      protocolVersion: '1.0.0',
      eventId: row.event_id,
      streamId: row.stream_id,
      sequence: row.sequence,
      ...(row.task_id ? {taskId: row.task_id} : {}),
      type: row.type,
      occurredAt: row.occurred_at,
      payload: row.task_id && this.loadCheckpoint(row.task_id,'private-copy-erasure')!==undefined
        ?this.redactEventBody(row.type,JSON.parse(row.payload_json)):JSON.parse(row.payload_json)
    });
  }

  private validateScheduleInput(input: ScheduleInput): void {
    requireText(input.scheduleId, 'scheduleId');
    requireText(input.goal, 'goal');
    requireText(input.conversationId, 'conversationId');
    requireText(input.taskIdempotencyKey, 'taskIdempotencyKey');
    parseTime(input.runAt, 'runAt');
    try {
      new Intl.DateTimeFormat('en', {timeZone: input.timeZone}).format(this.now());
    } catch {
      throw new RuntimeError('INVALID_ARGUMENT', 'timeZone must be a supported IANA zone');
    }
    if (!['run_once', 'skip'].includes(input.missedRunPolicy)) {
      throw new RuntimeError('INVALID_ARGUMENT', 'Unknown missed run policy');
    }
  }

  createSchedule(input: ScheduleInput): ScheduleSnapshot {
    this.validateScheduleInput(input);
    const previous = this.db.prepare('SELECT schedule_id, goal, conversation_id, run_at, time_zone, missed_run_policy, task_idempotency_key, status, task_id FROM task_schedules WHERE schedule_id = ?').get(input.scheduleId) as unknown as ScheduleRow | undefined;
    if (previous) {
      const current = scheduleFromRow(previous);
      const comparable: ScheduleInput = {
        scheduleId: current.scheduleId,
        goal: current.goal,
        conversationId: current.conversationId,
        runAt: current.runAt,
        timeZone: current.timeZone,
        missedRunPolicy: current.missedRunPolicy,
        taskIdempotencyKey: current.taskIdempotencyKey
      };
      if (canonical(comparable) !== canonical(input)) throw new RuntimeError('REVISION_CONFLICT', 'Schedule ID was reused with different input');
      return structuredClone(current);
    }
    this.db.prepare('INSERT INTO task_schedules (schedule_id, goal, conversation_id, run_at, time_zone, missed_run_policy, task_idempotency_key, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(
      input.scheduleId,
      input.goal,
      input.conversationId,
      input.runAt,
      input.timeZone,
      input.missedRunPolicy,
      input.taskIdempotencyKey,
      'pending'
    );
    return this.getSchedule(input.scheduleId);
  }

  getSchedule(scheduleId: string): ScheduleSnapshot {
    const row = this.db.prepare('SELECT schedule_id, goal, conversation_id, run_at, time_zone, missed_run_policy, task_idempotency_key, status, task_id FROM task_schedules WHERE schedule_id = ?').get(requireText(scheduleId, 'scheduleId')) as unknown as ScheduleRow | undefined;
    if (!row) throw new RuntimeError('NOT_FOUND', 'Schedule not found');
    return structuredClone(scheduleFromRow(row));
  }

  listSchedules(conversationId: string): ScheduleSnapshot[] {
    const rows = this.db.prepare('SELECT schedule_id, goal, conversation_id, run_at, time_zone, missed_run_policy, task_idempotency_key, status, task_id FROM task_schedules WHERE conversation_id = ? ORDER BY run_at, schedule_id')
      .all(requireText(conversationId, 'conversationId')) as unknown as ScheduleRow[];
    return rows.map(scheduleFromRow);
  }

  /** Host-only read. Does not fire, skip, cancel, or submit a task. */
  listScheduleWindow(input: {from: string; to: string; limit?: number}): ScheduleSnapshot[] {
    const from = parseTime(input.from, 'from');
    const to = parseTime(input.to, 'to');
    if (from > to) throw new RuntimeError('INVALID_ARGUMENT', 'Schedule window is reversed');
    const limit = input.limit ?? 50;
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100) throw new RuntimeError('INVALID_ARGUMENT', 'limit must be between 1 and 100');
    const lower = new Date(from).toISOString();
    const upper = new Date(to).toISOString();
    const rows = this.db.prepare(`SELECT schedule_id, goal, conversation_id, run_at, time_zone, missed_run_policy, task_idempotency_key, status, task_id FROM task_schedules WHERE status IN ('pending', 'fired') AND run_at >= ? AND run_at < ? ORDER BY run_at, schedule_id LIMIT ?`)
      .all(lower, upper, limit) as unknown as ScheduleRow[];
    return rows.map(scheduleFromRow).filter(schedule => {
      const at = Date.parse(schedule.runAt);
      return at >= from && at < to;
    });
  }

  /** Reconcile an exclusively owned reminder conversation, not arbitrary user tasks.
   * Called after the authorized source mutation and before any scheduling tick. A restart
   * must reconstruct this set from that source before recovering overdue reminders. */
  reconcileSchedules(conversationId: string, desired: readonly ScheduleInput[]): ScheduleSnapshot[] {
    requireText(conversationId, 'conversationId');
    const inputs = new Map<string, ScheduleInput>();
    for (const input of desired) {
      this.validateScheduleInput(input);
      if (input.conversationId !== conversationId || inputs.has(input.scheduleId)) {
        throw new RuntimeError('INVALID_ARGUMENT', 'Reminder conversation or schedule identity is inconsistent');
      }
      inputs.set(input.scheduleId, structuredClone(input));
    }
    return this.transaction(() => {
      const previous = this.listSchedules(conversationId);
      for (const input of inputs.values()) {
        const row = this.db.prepare('SELECT schedule_id, goal, conversation_id, run_at, time_zone, missed_run_policy, task_idempotency_key, status, task_id FROM task_schedules WHERE schedule_id = ?')
          .get(input.scheduleId) as unknown as ScheduleRow | undefined;
        if (!row) { this.createSchedule(input); continue; }
        if (row.conversation_id !== conversationId || row.task_idempotency_key !== input.taskIdempotencyKey) {
          throw new RuntimeError('REVISION_CONFLICT', 'Schedule identity belongs to a different source');
        }
        // An already dispatched reminder is immutable and must never be fired again.
        if (row.status === 'fired' || row.status === 'skipped') continue;
        this.db.prepare('UPDATE task_schedules SET goal = ?, run_at = ?, time_zone = ?, missed_run_policy = ?, status = ? WHERE schedule_id = ?')
          .run(input.goal, input.runAt, input.timeZone, input.missedRunPolicy, 'pending', input.scheduleId);
      }
      for (const row of previous) {
        if (row.status === 'pending' && !inputs.has(row.scheduleId)) {
          this.db.prepare('UPDATE task_schedules SET status = ? WHERE schedule_id = ?').run('cancelled', row.scheduleId);
        }
      }
      return this.listSchedules(conversationId);
    });
  }

  private processDue(recovery: boolean, conversationId?: string): ScheduleDispatch[] {
    if (this.isOperatorPaused()) return [];
    const now = this.timestamp();
    if (conversationId !== undefined) requireText(conversationId, 'conversationId');
    const rows = (conversationId === undefined
      ? this.db.prepare('SELECT schedule_id FROM task_schedules WHERE status = ? AND run_at <= ? ORDER BY run_at, schedule_id').all('pending', now)
      : this.db.prepare('SELECT schedule_id FROM task_schedules WHERE status = ? AND run_at <= ? AND conversation_id = ? ORDER BY run_at, schedule_id').all('pending', now, conversationId)) as unknown as {schedule_id: string}[];
    const dispatches = rows.map(({schedule_id}) => this.transaction(() => {
      const schedule = this.getSchedule(schedule_id);
      if (schedule.status !== 'pending' || Date.parse(schedule.runAt) > Date.parse(now)) return undefined;
      if (recovery && schedule.missedRunPolicy === 'skip') {
        this.db.prepare('UPDATE task_schedules SET status = ? WHERE schedule_id = ?').run('skipped', schedule.scheduleId);
        return {scheduleId: schedule.scheduleId, status: 'skipped'} as const;
      }
      const task = this.submitInTransaction({
        goal: schedule.goal,
        conversationId: schedule.conversationId,
        idempotencyKey: schedule.taskIdempotencyKey
      });
      this.db.prepare('UPDATE task_schedules SET status = ?, task_id = ? WHERE schedule_id = ?').run('fired', task.taskId, schedule.scheduleId);
      return {scheduleId: schedule.scheduleId, status: 'fired', task} as const;
    }));
    return dispatches.filter(dispatch => dispatch !== undefined);
  }

  dispatchDueSchedules(conversationId?: string): ScheduleDispatch[] {
    return structuredClone(this.processDue(false, conversationId));
  }

  recoverMissedSchedules(conversationId?: string): ScheduleDispatch[] {
    return structuredClone(this.processDue(true, conversationId));
  }
}
