import {createHash, randomUUID} from 'node:crypto';
import {lstat, mkdir, open, unlink, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StdioClientTransport} from '@modelcontextprotocol/sdk/client/stdio.js';
import {CallToolResultSchema} from '@modelcontextprotocol/sdk/types.js';
import {ProtocolError, ToolNotStartedError, isToolNotStartedError, validateToolValue} from '@personal-agent/contracts';
import type {RegisteredTool, ToolContext} from '@personal-agent/contracts';
import type {DesktopControlAttempts} from './desktop-control.js';

export const DESKDIVE_UPSTREAM = Object.freeze({
  repository: 'https://github.com/lymvista/DeskDive',
  version: '0.4.1',
  license: 'MIT OR Apache-2.0',
  windowsArchive: 'deskdive-x86_64-pc-windows-msvc.zip',
  windowsArchiveUrl: 'https://github.com/lymvista/DeskDive/releases/download/v0.4.1/deskdive-x86_64-pc-windows-msvc.zip',
  windowsArchiveSha256: '17aafd418e6fd279a26078e4aff93f73de8f506dd3487e52297969a61e2df9fa',
});

export const DESKDIVE_TOOL_VERSION = '1.0.0';
export const DESKDIVE_SCOPE = 'computer:desktop:control';

type Json = Record<string, unknown>;
type CallContext = Pick<ToolContext, 'signal' | 'deadline'>;

const UUID_PATTERN = '^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$';
const uuid = {type: 'string', pattern: UUID_PATTERN};
const normPoint = {
  type: 'object',
  required: ['x', 'y'],
  additionalProperties: false,
  properties: {
    x: {type: 'number', minimum: 0, maximum: 1},
    y: {type: 'number', minimum: 0, maximum: 1},
  },
};
const rectSchema = {
  type: 'object',
  required: ['x', 'y', 'width', 'height'],
  additionalProperties: false,
  properties: {
    x: {type: 'integer', minimum: -32768, maximum: 32767},
    y: {type: 'integer', minimum: -32768, maximum: 32767},
    width: {type: 'integer', minimum: 1, maximum: 16384},
    height: {type: 'integer', minimum: 1, maximum: 16384},
  },
};
const actTarget = {
  type: 'object',
  minProperties: 1,
  maxProperties: 1,
  additionalProperties: false,
  properties: {
    point: normPoint,
    query: {type: 'string', minLength: 1, maxLength: 256},
  },
};
const overlayShape = {
  type: 'object',
  minProperties: 1,
  maxProperties: 1,
  additionalProperties: false,
  properties: {
    circle: {
      type: 'object',
      required: ['center', 'radius_px'],
      additionalProperties: false,
      properties: {center: normPoint, radius_px: {type: 'number', minimum: 1, maximum: 2000}},
    },
    box: {
      type: 'object',
      required: ['bounds'],
      additionalProperties: false,
      properties: {bounds: rectSchema},
    },
    arrow: {
      type: 'object',
      required: ['from', 'to'],
      additionalProperties: false,
      properties: {from: normPoint, to: normPoint},
    },
    label: {
      type: 'object',
      required: ['at', 'text'],
      additionalProperties: false,
      properties: {at: normPoint, text: {type: 'string', minLength: 1, maxLength: 240}},
    },
  },
};
const actPayload = {
  type: 'object',
  minProperties: 1,
  maxProperties: 1,
  additionalProperties: false,
  properties: {
    text: {type: 'string', minLength: 1, maxLength: 4096},
    key: {
      type: 'object',
      required: ['chord'],
      additionalProperties: false,
      properties: {chord: {type: 'array', items: {type: 'string', minLength: 1, maxLength: 32}, minItems: 1, maxItems: 6}},
    },
    click: {
      type: 'object',
      required: ['target', 'button', 'count'],
      additionalProperties: false,
      properties: {
        target: actTarget,
        button: {enum: ['left', 'right', 'middle']},
        count: {type: 'integer', minimum: 1, maximum: 3},
      },
    },
    move: {type: 'object', required: ['target'], additionalProperties: false, properties: {target: actTarget}},
    drag: {type: 'object', required: ['from', 'to'], additionalProperties: false, properties: {from: actTarget, to: actTarget}},
    scroll: {
      type: 'object',
      required: ['target', 'delta'],
      additionalProperties: false,
      properties: {target: actTarget, delta: {type: 'integer', minimum: -50, maximum: 50}},
    },
    wait: {
      type: 'object',
      required: ['secs', 'nanos'],
      additionalProperties: false,
      properties: {
        secs: {type: 'integer', minimum: 0, maximum: 10},
        nanos: {type: 'integer', minimum: 0, maximum: 999_999_999},
      },
    },
  },
};
const semanticActionPayload = {
  type: 'object',
  required: ['intent', 'target', 'expected_effect'],
  additionalProperties: false,
  properties: {
    intent: {enum: ['open_url', 'launch_app', 'focus_window', 'clipboard_paste']},
    target: {type: 'string', minLength: 1, maxLength: 1024},
    expected_effect: {type: 'string', minLength: 1, maxLength: 256},
  },
};

const schemas = {
  status: {type: 'object', properties: {}, required: [], additionalProperties: false},
  observe: {
    type: 'object',
    additionalProperties: false,
    properties: {
      monitor_id: {type: 'string', minLength: 1, maxLength: 128},
      max_size: {type: 'array', items: {type: 'integer', minimum: 64, maximum: 4096}, minItems: 2, maxItems: 2},
      roi: rectSchema,
    },
  },
  annotate: {
    type: 'object',
    required: ['targetRef', 'shapes'],
    additionalProperties: false,
    properties: {
      targetRef: uuid,
      shapes: {type: 'array', items: overlayShape, maxItems: 32},
    },
  },
  act: {
    type: 'object',
    required: ['targetRef'],
    additionalProperties: false,
    properties: {
      targetRef: uuid,
      action: actPayload,
      semantic_action: semanticActionPayload,
    },
  },
  stop: {type: 'object', properties: {}, required: [], additionalProperties: false},
} as const;

const outputSchema: Json = {
  type: 'object',
  required: ['source', 'upstreamVersion', 'state', 'goalVerified'],
  additionalProperties: false,
  properties: {
    source: {enum: ['deskdive', 'synthetic']},
    upstreamVersion: {const: DESKDIVE_UPSTREAM.version},
    state: {enum: ['status', 'observed', 'annotated', 'action_dispatched', 'review_required', 'stopped']},
    goalVerified: {const: false},
    targetRef: uuid,
    observedAt: {type: 'string'},
    expiresAt: {type: 'string'},
    observationId: {type: 'integer', minimum: 0},
    activeWindow: {type: 'object'},
    bounds: {type: 'object'},
    monitors: {type: 'array'},
    artifact: {type: 'object'},
    shapeCount: {type: 'integer', minimum: 0},
    cleared: {type: 'boolean'},
    session: {type: 'object'},
    result: {type: 'object'},
  },
};

const REQUIRED_REMOTE_TOOLS = ['desktop_observe', 'desktop_act', 'overlay_annotate', 'session_status', 'session_stop'] as const;
const SENSITIVE_WINDOW_TITLE = /password|credential|sign[ -]?in|log[ -]?in|user account control|密码|凭据|用户帐户控制|登录|登陆/iu;
const MAX_ARTIFACT_BYTES = 6 * 1024 * 1024;
const MAX_ARTIFACTS = 64;
const TARGET_TTL_MS = 30_000;

const object = (value: unknown): value is Json => !!value && typeof value === 'object' && !Array.isArray(value);
const canonical = (value: unknown): string => value !== null && typeof value === 'object'
  ? Array.isArray(value)
    ? `[${value.map(canonical).join(',')}]`
    : `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${canonical((value as Json)[key])}`).join(',')}}`
  : JSON.stringify(value);
const hash = (value: string | Buffer): string => createHash('sha256').update(value).digest('hex');

function active(context: CallContext, now: () => number): void {
  if (context.signal.aborted) throw new ProtocolError('CANCELLED', 'Skydive 桌面操作已取消');
  if (!Number.isFinite(Date.parse(context.deadline)) || !(Date.parse(context.deadline) > now())) {
    throw new ProtocolError('TIMEOUT', 'Skydive 桌面操作期限已过');
  }
}

export interface DeskDiveArtifactRead {
  taskId: string;
  artifactId: string;
  sha256?: string;
  signal: AbortSignal;
  deadline: string;
}

export interface DeskDiveArtifactMetadata {
  artifactId: string;
  taskId: string;
  runId: string;
  toolName: 'computer.skydive.observe';
  toolVersion: typeof DESKDIVE_TOOL_VERSION;
  authorizationRef: string;
  argumentsDigest: string;
  targetRef: string;
  mimeType: 'image/jpeg';
  sha256: string;
  byteLength: number;
  width: number;
  height: number;
  windowRect?: {x: number; y: number; width: number; height: number};
  capturedAt: string;
  expiresAt: string;
  deadline: string;
}

export interface DeskDiveBackend {
  readonly source: 'deskdive' | 'synthetic';
  isReady(): boolean;
  start(context: CallContext): Promise<void>;
  call(name: string, args: Record<string, unknown>, context: CallContext): Promise<unknown>;
  close(): Promise<void>;
}

export interface DeskDiveControlOptions {
  executable?: string;
  artifactDirectory?: string;
  backend?: DeskDiveBackend;
  attempts: DesktopControlAttempts;
  authorizePresence(input: {taskId: string; targetRef?: string; signal: AbortSignal; deadline: string}): Promise<boolean>;
  now?: () => number;
}

function sanitizedEnv(): Record<string, string> {
  const allowed = [
    'SYSTEMROOT', 'WINDIR', 'COMSPEC', 'PATHEXT', 'PATH',
    'TEMP', 'TMP', 'LOCALAPPDATA', 'APPDATA', 'USERPROFILE', 'HOME',
    'PROGRAMDATA', 'SYSTEMDRIVE', 'NUMBER_OF_PROCESSORS',
  ];
  const env: Record<string, string> = {};
  for (const key of allowed) {
    const match = Object.keys(process.env).find(k => k.toUpperCase() === key);
    if (match && typeof process.env[match] === 'string') env[key] = process.env[match]!;
  }
  return env;
}

export function createDeskDiveStdioBackend(executable: string): DeskDiveBackend {
  let client: Client | undefined;
  let transport: StdioClientTransport | undefined;
  let session = new AbortController();

  async function bounded<T>(context: CallContext, run: (signal: AbortSignal) => Promise<T>): Promise<T> {
    const remaining = Date.parse(context.deadline) - Date.now();
    if (!(remaining > 0)) throw new ProtocolError('TIMEOUT', 'Skydive 桌面操作期限已过');
    const timer = AbortSignal.timeout(Math.min(remaining, 2_147_483_647));
    const signal = AbortSignal.any([context.signal, session.signal, timer]);
    return run(signal);
  }

  return {
    source: 'deskdive',
    isReady: () => Boolean(client && transport && !session.signal.aborted),
    async start(context) {
      if (client && transport && !session.signal.aborted) return;
      session = new AbortController();
      const nextTransport = new StdioClientTransport({
        command: executable,
        args: ['mcp'],
        env: sanitizedEnv(),
        stderr: 'pipe',
      });
      const nextClient = new Client({name: 'personal-agent-deskdive-host', version: DESKDIVE_TOOL_VERSION}, {capabilities: {}});
      try {
        await bounded(context, async signal => {
          if (signal.aborted) throw new ProtocolError('CANCELLED', 'DeskDive 启动已取消');
          await nextClient.connect(nextTransport);
          const listed = await nextClient.listTools();
          const names = new Set((listed.tools ?? []).map(tool => tool.name));
          for (const required of REQUIRED_REMOTE_TOOLS) {
            if (!names.has(required)) {
              throw new ProtocolError('UNSUPPORTED_CAPABILITY', `DeskDive MCP 缺少必需工具：${required}`);
            }
          }
        });
        transport = nextTransport;
        client = nextClient;
      } catch (error) {
        await nextClient.close().catch(() => {});
        await nextTransport.close().catch(() => {});
        throw error instanceof ProtocolError ? error : new ProtocolError('UNSUPPORTED_CAPABILITY', '无法连接 DeskDive MCP 服务');
      }
    },
    async call(name, args, context) {
      if (!client || session.signal.aborted) throw new ProtocolError('UNSUPPORTED_CAPABILITY', 'DeskDive MCP 未启动');
      return bounded(context, async signal => {
        if (signal.aborted) throw new ProtocolError('CANCELLED', 'DeskDive 请求已取消');
        return client!.callTool({name, arguments: args}, undefined, {signal, timeout: Math.max(1000, Date.parse(context.deadline) - Date.now())});
      });
    },
    async close() {
      session.abort();
      const currentClient = client;
      const currentTransport = transport;
      client = undefined;
      transport = undefined;
      if (currentClient) {
        await currentClient.callTool({name: 'session_stop', arguments: {}}).catch(() => {});
        await currentClient.close().catch(() => {});
      }
      if (currentTransport) {
        await currentTransport.close().catch(() => {});
      }
    },
  };
}

function parseJsonText(raw: unknown): Json {
  const parsed = CallToolResultSchema.parse(raw);
  const textPart = parsed.content.find(item => item.type === 'text');
  if (parsed.isError) {
    const message = textPart && textPart.type === 'text' ? textPart.text.slice(0, 240) : 'DeskDive 拒绝了当前操作';
    throw new ProtocolError('EXTERNAL_FAILURE', message);
  }
  if (!textPart || textPart.type !== 'text') throw new ProtocolError('EXTERNAL_FAILURE', 'DeskDive 未返回结构化文本结果');
  let value: unknown;
  try {value = JSON.parse(textPart.text);} catch {throw new ProtocolError('EXTERNAL_FAILURE', 'DeskDive 返回了无效 JSON');}
  if (!object(value)) throw new ProtocolError('EXTERNAL_FAILURE', 'DeskDive 结果不是 JSON 对象');
  return value;
}

function parseObserveResult(raw: unknown): {meta: Json; jpeg: Buffer} {
  const parsed = CallToolResultSchema.parse(raw);
  if (parsed.isError) {
    const textPart = parsed.content.find(item => item.type === 'text');
    throw new ProtocolError('EXTERNAL_FAILURE', textPart && textPart.type === 'text' ? textPart.text.slice(0, 240) : 'DeskDive 截图观察失败');
  }
  const textPart = parsed.content.find(item => item.type === 'text');
  const imagePart = parsed.content.find(item => item.type === 'image');
  if (!textPart || textPart.type !== 'text' || !imagePart || imagePart.type !== 'image') {
    throw new ProtocolError('EXTERNAL_FAILURE', 'DeskDive 观察结果缺少元数据或图像');
  }
  if (imagePart.mimeType !== 'image/jpeg') throw new ProtocolError('EXTERNAL_FAILURE', 'DeskDive 返回了非 JPEG 图像格式');
  let meta: unknown;
  try {meta = JSON.parse(textPart.text);} catch {throw new ProtocolError('EXTERNAL_FAILURE', 'DeskDive 观察元数据 JSON 无效');}
  if (!object(meta) || !object(meta.envelope)) throw new ProtocolError('EXTERNAL_FAILURE', 'DeskDive 观察缺少有效 envelope');
  const jpeg = Buffer.from(imagePart.data, 'base64');
  if (jpeg.length < 4 || jpeg[0] !== 0xff || jpeg[1] !== 0xd8 || jpeg[2] !== 0xff || jpeg.length > MAX_ARTIFACT_BYTES) {
    throw new ProtocolError('EXTERNAL_FAILURE', 'DeskDive 图像字节校验失败或超出大小上限');
  }
  return {meta, jpeg};
}

/** Governed DeskDive (open-source Skydive alternative) MCP driver. Runtime owns tasks, auth & reconciliation. */
export function createDeskDiveControlHost(options: DeskDiveControlOptions) {
  const now = options.now ?? Date.now;
  let backend: DeskDiveBackend | undefined = options.backend ?? (options.executable ? createDeskDiveStdioBackend(options.executable) : undefined);
  let state: 'unavailable' | 'disconnected' | 'connecting' | 'ready' | 'stopped' | 'blocked' | 'disposed' = backend ? 'disconnected' : 'unavailable';
  let controller = new AbortController();
  let busy = false;
  let generation = 0;

  const targets = new Map<string, {
    taskId: string;
    envelope: Json;
    observationId: number;
    expiresAt: number;
    digest: string;
    windowRect?: {x: number; y: number; width: number; height: number};
  }>();
  const artifacts = new Map<string, {
    metadata: DeskDiveArtifactMetadata;
    file: string;
    generation: number;
    targetDigest: string;
    signal: AbortSignal;
  }>();
  const ongoing = new Set<string>();

  function pruneExpired(): void {
    const current = now();
    for (const [key, item] of targets) if (item.expiresAt <= current) targets.delete(key);
    for (const [key, item] of artifacts) {
      if (Date.parse(item.metadata.expiresAt) <= current) {
        artifacts.delete(key);
        void unlink(item.file).catch(() => {});
      }
    }
  }

  function artifactScope(input: DeskDiveArtifactRead) {
    if (!input || typeof input !== 'object'
      || Object.keys(input).some(key => !['taskId', 'artifactId', 'sha256', 'signal', 'deadline'].includes(key))
      || typeof input.taskId !== 'string' || !input.taskId
      || typeof input.artifactId !== 'string' || !new RegExp(UUID_PATTERN).test(input.artifactId)
      || !(input.signal instanceof AbortSignal) || typeof input.deadline !== 'string'
      || (input.sha256 !== undefined && (typeof input.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(input.sha256)))) {
      throw new ProtocolError('INVALID_ARGUMENT', 'Skydive 截图读取参数无效');
    }
    const item = artifacts.get(input.artifactId);
    if (!item || item.metadata.taskId !== input.taskId
      || (input.sha256 !== undefined && input.sha256 !== item.metadata.sha256)
      || Date.parse(input.deadline) > Date.parse(item.metadata.deadline)) {
      throw new ProtocolError('UNAUTHORIZED', 'Skydive 截图不属于本任务或已失效');
    }
    return item;
  }

  function assertArtifact(input: DeskDiveArtifactRead, item: NonNullable<ReturnType<typeof artifacts.get>>, signal: AbortSignal): void {
    active({signal, deadline: input.deadline}, now);
    const seen = targets.get(item.metadata.targetRef);
    if (state !== 'ready' || !backend?.isReady() || busy || item.generation !== generation
      || artifacts.get(input.artifactId) !== item
      || Date.parse(item.metadata.expiresAt) <= now() || Date.parse(item.metadata.deadline) <= now()
      || !seen || seen.taskId !== input.taskId || seen.digest !== item.targetDigest || seen.expiresAt <= now()) {
      throw new ProtocolError('UNAUTHORIZED', 'Skydive 截图目标范围已失效，请重新观察');
    }
  }

  async function authorizedArtifact(input: DeskDiveArtifactRead) {
    const item = artifactScope(input);
    const signal = AbortSignal.any([input.signal, item.signal, controller.signal]);
    assertArtifact(input, item, signal);
    if (await options.authorizePresence({taskId: input.taskId, targetRef: item.metadata.targetRef, signal, deadline: input.deadline}) !== true) {
      throw new ProtocolError('UNAUTHORIZED', '本任务 Skydive 截图读取许可已失效');
    }
    assertArtifact(input, item, signal);
    return {item, signal};
  }

  async function readScreenshotArtifactMetadata(input: DeskDiveArtifactRead): Promise<DeskDiveArtifactMetadata> {
    try {
      const {item, signal} = await authorizedArtifact(input);
      assertArtifact(input, item, signal);
      return structuredClone(item.metadata);
    } catch (error) {
      if (error instanceof ProtocolError) throw error;
      throw new ProtocolError('EXTERNAL_FAILURE', 'Skydive 截图元数据不可读取');
    }
  }

  async function readScreenshotArtifact(input: DeskDiveArtifactRead): Promise<DeskDiveArtifactMetadata & {bytes: Buffer}> {
    let handle: Awaited<ReturnType<typeof open>> | undefined;
    try {
      const {item, signal} = await authorizedArtifact(input);
      const link = await lstat(item.file);
      assertArtifact(input, item, signal);
      if (link.isSymbolicLink() || !link.isFile() || link.size !== item.metadata.byteLength) {
        throw new ProtocolError('REVISION_CONFLICT', 'Skydive 截图文件已变化');
      }
      handle = await open(item.file, 'r');
      const before = await handle.stat();
      assertArtifact(input, item, signal);
      if (!before.isFile() || before.size !== item.metadata.byteLength || before.size > MAX_ARTIFACT_BYTES) {
        throw new ProtocolError('REVISION_CONFLICT', 'Skydive 截图文件已变化');
      }
      const buffer = Buffer.alloc(item.metadata.byteLength + 1);
      let length = 0;
      while (length < buffer.length) {
        const chunk = await handle.read(buffer, length, buffer.length - length, length);
        assertArtifact(input, item, signal);
        if (chunk.bytesRead === 0) break;
        length += chunk.bytesRead;
      }
      const after = await handle.stat();
      assertArtifact(input, item, signal);
      const bytes = buffer.subarray(0, length);
      if (length !== item.metadata.byteLength || after.size !== item.metadata.byteLength
        || after.mtimeMs !== before.mtimeMs || hash(bytes) !== item.metadata.sha256) {
        throw new ProtocolError('REVISION_CONFLICT', 'Skydive 截图内容已变化');
      }
      await authorizedArtifact(input);
      assertArtifact(input, item, signal);
      return {...structuredClone(item.metadata), bytes: Buffer.from(bytes)};
    } catch (error) {
      if (error instanceof ProtocolError) throw error;
      throw new ProtocolError('EXTERNAL_FAILURE', 'Skydive 截图文件不可读取');
    } finally {
      await handle?.close().catch(() => {});
    }
  }

  const toolSpecs: readonly {
    shortName: keyof typeof schemas;
    description: string;
    sideEffect: 'read' | 'external_write';
    requiresPresence: boolean;
  }[] = [
    {
      shortName: 'status',
      description: '读取 DeskDive（开源 Skydive 引擎）当前会话状态、接管/暂停状态与修订计数；只读不操作桌面。',
      sideEffect: 'read',
      requiresPresence: false,
    },
    {
      shortName: 'observe',
      description: '通过 DeskDive 执行低延迟无 HUD 屏幕捕获，保存本机 JPEG 产物并返回短期 targetRef、活动窗口、显示器范围与截图元数据（可交给 computer.vision.inspect 分析）。',
      sideEffect: 'read',
      requiresPresence: true,
    },
    {
      shortName: 'annotate',
      description: '在用户桌面上绘制鼠标可穿透的视觉指引标注（圆圈 circle、方框 box、箭头 arrow、文字标签 label）；传入空数组 shapes: [] 可清除标注。需使用当前 targetRef。',
      sideEffect: 'external_write',
      requiresPresence: true,
    },
    {
      shortName: 'act',
      description: '基于当前观察 targetRef 通过 DeskDive 执行一次受控桌面动作（click/move/drag/scroll/text/key/wait 或 semantic_action）。单次消耗 targetRef；物理移动鼠标或双击 Esc 可立即接管暂停，高风险动作需本地覆盖层人工确认。',
      sideEffect: 'external_write',
      requiresPresence: true,
    },
    {
      shortName: 'stop',
      description: '立即停止 DeskDive 桌面自动化、释放按住的输入并清空当前会话目标缓存。',
      sideEffect: 'read',
      requiresPresence: false,
    },
  ];

  const tools: RegisteredTool[] = toolSpecs.map(spec => ({
    descriptor: {
      name: `computer.skydive.${spec.shortName}`,
      version: DESKDIVE_TOOL_VERSION,
      inputSchema: {...schemas[spec.shortName], description: spec.description},
      outputSchema,
      sideEffect: spec.sideEffect,
      requiredScopes: [DESKDIVE_SCOPE],
      idempotencySupport: false,
      recoverySupport: false,
      requiresPresence: spec.requiresPresence,
    },
    async execute(raw, original) {
      const input = structuredClone(raw) as Json;
      validateToolValue(schemas[spec.shortName], input);
      const write = spec.sideEffect !== 'read';
      const reject = (code: string, message: string): never => {
        throw write ? new ToolNotStartedError(code, message) : new ProtocolError(code, message);
      };
      if (spec.shortName === 'act') {
        const hasAction = input.action !== undefined;
        const hasSemantic = input.semantic_action !== undefined;
        if (hasAction === hasSemantic) {
          return reject('INVALID_ARGUMENT', 'computer.skydive.act 必须且只能传入 action 或 semantic_action 之一');
        }
      }
      const context = {...original, scopes: [...original.scopes], signal: AbortSignal.any([original.signal, controller.signal])};
      active(context, now);
      if (state !== 'ready' || !backend?.isReady()) return reject('UNSUPPORTED_CAPABILITY', 'DeskDive 桌面引擎尚未就绪');
      if (busy && spec.shortName !== 'stop') return reject('REVISION_CONFLICT', '另一个 Skydive 桌面操作正在执行');
      if (!context.authorizationRef || !context.scopes.includes(DESKDIVE_SCOPE)) {
        return reject('UNAUTHORIZED', '缺少 Skydive 桌面控制权限范围');
      }
      if (spec.requiresPresence) {
        const ok = await options.authorizePresence({
          taskId: context.taskId,
          signal: context.signal,
          deadline: context.deadline,
          ...(typeof input.targetRef === 'string' ? {targetRef: input.targetRef} : {}),
        });
        if (ok !== true) return reject('UNAUTHORIZED', '本任务 Skydive 桌面访问许可已失效');
      }
      active(context, now);
      if (state !== 'ready' || !backend.isReady()) return reject('UNSUPPORTED_CAPABILITY', '授权期间 DeskDive 引擎已停止');
      if (busy && spec.shortName !== 'stop') return reject('REVISION_CONFLICT', '另一个 Skydive 桌面操作正在执行');

      let dispatched = false;
      const acquiredBusy = spec.shortName !== 'stop';
      if (acquiredBusy) busy = true;
      ongoing.add(context.taskId);
      try {
        pruneExpired();
        if (spec.shortName === 'status') {
          const reply = parseJsonText(await backend.call('session_status', {}, context));
          active(context, now);
          return {source: backend.source, upstreamVersion: DESKDIVE_UPSTREAM.version, state: 'status', goalVerified: false, session: reply};
        }
        if (spec.shortName === 'stop') {
          const reply = parseJsonText(await backend.call('session_stop', {}, context));
          targets.clear();
          return {source: backend.source, upstreamVersion: DESKDIVE_UPSTREAM.version, state: 'stopped', goalVerified: false, result: reply};
        }
        if (spec.shortName === 'observe') {
          if (!options.artifactDirectory) return reject('UNSUPPORTED_CAPABILITY', '缺少本地截图产物保存目录');
          const args: Json = {};
          if (typeof input.monitor_id === 'string') args.monitor_id = input.monitor_id;
          if (Array.isArray(input.max_size)) args.max_size = input.max_size;
          if (object(input.roi)) args.roi = input.roi;
          const rawReply = await backend.call('desktop_observe', args, context);
          active(context, now);
          const {meta, jpeg} = parseObserveResult(rawReply);
          const activeTitle = object(meta.active_window) && typeof meta.active_window.title === 'string' ? meta.active_window.title : '';
          if (activeTitle && SENSITIVE_WINDOW_TITLE.test(activeTitle)) {
            throw new ProtocolError('UNAUTHORIZED', '当前前台窗口包含受保护的密码或登录界面，已拒绝截屏与桌面操作');
          }
          const width = Number.isSafeInteger(meta.width) ? (meta.width as number) : 0;
          const height = Number.isSafeInteger(meta.height) ? (meta.height as number) : 0;
          if (width < 1 || height < 1 || width > 16384 || height > 16384) {
            throw new ProtocolError('EXTERNAL_FAILURE', 'DeskDive 观察图像尺寸无效');
          }
          const targetRef = randomUUID();
          const observedAt = new Date(now()).toISOString();
          const expiresAtMs = Math.min(now() + TARGET_TTL_MS, Date.parse(context.deadline));
          const expiresAt = new Date(expiresAtMs).toISOString();
          const observationId = Number.isSafeInteger(meta.observation_id) ? (meta.observation_id as number) : 0;
          const bounds = object(meta.bounds)
            && ['x', 'y', 'width', 'height'].every(k => Number.isSafeInteger((meta.bounds as Json)[k]))
            ? {
              x: (meta.bounds as Json).x as number,
              y: (meta.bounds as Json).y as number,
              width: (meta.bounds as Json).width as number,
              height: (meta.bounds as Json).height as number,
            }
            : undefined;
          const observationDigest = hash(canonical({envelope: meta.envelope, observationId, width, height, bounds}));
          for (const [key, item] of targets) if (item.taskId === context.taskId) targets.delete(key);
          if (targets.size >= 64) throw new ProtocolError('REVISION_CONFLICT', 'Skydive 观察目标容量已满');
          if (artifacts.size >= MAX_ARTIFACTS) throw new ProtocolError('REVISION_CONFLICT', 'Skydive 截图产物容量已满');

          const sha256 = hash(jpeg);
          await mkdir(options.artifactDirectory, {recursive: true});
          active(context, now);
          const artifactId = randomUUID();
          const file = join(options.artifactDirectory, `${artifactId}.jpg`);
          await writeFile(file, jpeg, {flag: 'wx', mode: 0o600});
          try {
            active(context, now);
            const metadata: DeskDiveArtifactMetadata = {
              artifactId,
              taskId: context.taskId,
              runId: context.runId,
              toolName: 'computer.skydive.observe',
              toolVersion: DESKDIVE_TOOL_VERSION,
              authorizationRef: context.authorizationRef,
              argumentsDigest: context.argumentsDigest ?? hash(canonical(input)),
              targetRef,
              mimeType: 'image/jpeg',
              sha256,
              byteLength: jpeg.length,
              width,
              height,
              ...(bounds ? {windowRect: bounds} : {}),
              capturedAt: observedAt,
              expiresAt,
              deadline: context.deadline,
            };
            targets.set(targetRef, {
              taskId: context.taskId,
              envelope: structuredClone(meta.envelope as Json),
              observationId,
              expiresAt: expiresAtMs,
              digest: observationDigest,
              ...(bounds ? {windowRect: bounds} : {}),
            });
            artifacts.set(artifactId, {metadata, file, generation, targetDigest: observationDigest, signal: context.signal});
          } catch (error) {
            await unlink(file).catch(() => {});
            throw error;
          }
          return {
            source: backend.source,
            upstreamVersion: DESKDIVE_UPSTREAM.version,
            state: 'observed',
            goalVerified: false,
            targetRef,
            observedAt,
            expiresAt,
            observationId,
            ...(object(meta.active_window) ? {activeWindow: meta.active_window} : {}),
            ...(bounds ? {bounds} : {}),
            ...(Array.isArray(meta.monitors) ? {monitors: meta.monitors} : {}),
            artifact: {artifactId, mimeType: 'image/jpeg', width, height, sha256, modelVisionAvailable: false},
          };
        }

        // Write operations: annotate & act
        const targetRef = input.targetRef as string;
        const seen = targets.get(targetRef);
        if (!seen || seen.taskId !== context.taskId || seen.expiresAt <= now()) {
          return reject('UNAUTHORIZED', 'Skydive 观察目标已过期或不属于本任务，请重新调用 computer.skydive.observe');
        }
        if (!context.argumentsDigest || context.argumentsDigest !== hash(canonical(input))) {
          return reject('UNAUTHORIZED', 'Skydive 参数与原任务授权不一致');
        }
        await options.attempts.record({
          taskId: context.taskId,
          runId: context.runId,
          toolName: `computer.skydive.${spec.shortName}`,
          toolVersion: DESKDIVE_TOOL_VERSION,
          authorizationRef: context.authorizationRef,
          argumentsDigest: context.argumentsDigest,
          targetRef,
          observationDigest: seen.digest,
        }, {arguments: structuredClone(input), signal: context.signal, deadline: context.deadline});
        active(context, now);

        if (spec.shortName === 'annotate') {
          dispatched = true;
          const shapes = input.shapes as unknown[];
          const reply = parseJsonText(await backend.call('overlay_annotate', {
            envelope: seen.envelope,
            shapes,
          }, context));
          active(context, now);
          if (object(reply.envelope)) {
            seen.envelope = structuredClone(reply.envelope);
          } else {
            const nextSeq = (typeof seen.envelope.seq === 'number' ? seen.envelope.seq : 0) + 1;
            const nextRev = (typeof seen.envelope.scene_revision === 'number' ? seen.envelope.scene_revision : 0) + 1;
            seen.envelope = {...seen.envelope, seq: nextSeq, command_id: `mcp-${nextSeq}`, scene_revision: nextRev};
          }
          return {
            source: backend.source,
            upstreamVersion: DESKDIVE_UPSTREAM.version,
            state: 'annotated',
            goalVerified: false,
            targetRef,
            shapeCount: shapes.length,
            cleared: shapes.length === 0,
            result: reply,
          };
        }

        // computer.skydive.act
        targets.delete(targetRef);
        dispatched = true;
        const callArgs: Json = {
          envelope: seen.envelope,
          ...(input.action !== undefined ? {action: input.action} : {update: {semantic_action: input.semantic_action}}),
        };
        const reply = parseJsonText(await backend.call('desktop_act', callArgs, context));
        active(context, now);
        const statusText = typeof reply.status === 'string' ? reply.status.toLowerCase() : '';
        const needsReview = statusText.includes('review') || reply.review_id !== undefined || reply.outcome === 'reviewing';
        return {
          source: backend.source,
          upstreamVersion: DESKDIVE_UPSTREAM.version,
          state: needsReview ? 'review_required' : 'action_dispatched',
          goalVerified: false,
          result: reply,
        };
      } catch (error) {
        if (isToolNotStartedError(error)) throw error;
        if (error instanceof ProtocolError && error.code === 'RESULT_UNKNOWN') {
          state = 'blocked';
          targets.clear();
          artifacts.clear();
          controller.abort();
          await backend?.close().catch(() => {});
          throw error;
        }
        if (write && dispatched) {
          state = 'blocked';
          targets.clear();
          artifacts.clear();
          controller.abort();
          await backend?.close().catch(() => {});
          throw new ProtocolError('RESULT_UNKNOWN', 'Skydive 桌面写入已发送但结果未确认；已停止输入，请核实原任务，不会自动重试');
        }
        if (write) {
          throw new ToolNotStartedError(error instanceof ProtocolError ? error.code : 'EXTERNAL_FAILURE', error instanceof ProtocolError ? error.message : 'Skydive 操作尚未发送到设备');
        }
        if (error instanceof ProtocolError) throw error;
        throw new ProtocolError('EXTERNAL_FAILURE', 'Skydive 桌面读取失败');
      } finally {
        if (acquiredBusy) busy = false;
        ongoing.delete(context.taskId);
      }
    },
  }));

  const currentState = () => state;

  return {
    tools,
    readScreenshotArtifact,
    readScreenshotArtifactMetadata,
    health: () => ({state, upstream: DESKDIVE_UPSTREAM}),
    activeTasks: () => [...ongoing],
    block() {
      state = 'blocked';
      targets.clear();
      artifacts.clear();
      controller.abort();
    },
    async start(context: CallContext, startOptions?: {executable?: string}) {
      active(context, now);
      if (!backend && startOptions?.executable) {
        backend = createDeskDiveStdioBackend(startOptions.executable);
        if (state === 'unavailable') state = 'disconnected';
      }
      if (!backend || state === 'disposed' || state === 'blocked') return;
      if (state === 'ready' && backend.isReady()) return;
      state = 'connecting';
      controller = new AbortController();
      generation++;
      try {
        await backend.start(context);
        if (currentState() === 'disposed' || currentState() === 'blocked') {
          await backend.close().catch(() => {});
          return;
        }
        state = 'ready';
      } catch (error) {
        if (currentState() !== 'disposed' && currentState() !== 'blocked') state = 'unavailable';
        throw error;
      }
    },
    async testOverlay(context: CallContext) {
      active(context, now);
      if (state !== 'ready' || !backend?.isReady()) {
        throw new ProtocolError('UNSUPPORTED_CAPABILITY', 'DeskDive 引擎尚未就绪，请先准备或启动 DeskDive');
      }
      if (busy) throw new ProtocolError('REVISION_CONFLICT', '另一个 Skydive 桌面操作正在执行');
      busy = true;
      try {
        const status = parseJsonText(await backend.call('session_status', {}, context));
        active(context, now);
        const drawReply = parseJsonText(await backend.call('overlay_annotate', {
          shapes: [
            {circle: {center: {x: 0.5, y: 0.14}, radius_px: 26}},
            {label: {at: {x: 0.5, y: 0.19}, text: 'Synstar · Skydive (DeskDive) 视觉标注已连通'}},
          ],
        }, context));
        await new Promise<void>(resolve => {
          const timer = setTimeout(resolve, 900);
          context.signal.addEventListener('abort', () => { clearTimeout(timer); resolve(); }, {once: true});
        });
        await backend.call('overlay_annotate', {shapes: []}, {
          signal: new AbortController().signal,
          deadline: new Date(now() + 5000).toISOString(),
        }).catch(() => {});
        return {
          ok: true,
          version: DESKDIVE_UPSTREAM.version,
          sessionState: typeof status.state === 'string' ? status.state : 'ready',
          drawStatus: typeof drawReply.status === 'string' ? drawReply.status : 'executed',
        };
      } finally {
        busy = false;
      }
    },
    async stop() {
      targets.clear();
      artifacts.clear();
      controller.abort();
      if (backend?.isReady()) {
        try {
          await backend.call('session_stop', {}, {signal: new AbortController().signal, deadline: new Date(now() + 3000).toISOString()});
        } catch {
          // Always proceed to transport close on stop.
        }
      }
      await backend?.close();
      if (state !== 'disposed' && state !== 'blocked') state = 'stopped';
    },
    async dispose() {
      state = 'disposed';
      targets.clear();
      for (const item of artifacts.values()) void unlink(item.file).catch(() => {});
      artifacts.clear();
      controller.abort();
      await backend?.close().catch(() => {});
    },
  };
}
