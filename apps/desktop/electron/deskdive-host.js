import {ProtocolError, validateToolValue} from '@personal-agent/contracts';
import {toolArgumentsDigest} from '@personal-agent/tool-gateway';
import {DESKDIVE_TOOL_VERSION, DESKDIVE_UPSTREAM, createDeskDiveControlHost} from '@personal-agent/windows-client';
import {computerControlFailure} from './computer-control-errors.js';

const VERSION = DESKDIVE_TOOL_VERSION;
const RUN = /^[A-Za-z0-9_-]{1,128}$/;
const SHA = /^[a-f0-9]{64}$/;
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const SKYDIVE_TOOL = /^computer\.skydive\.[a-z_]+$/;
const fail = (code, message) => {throw new ProtocolError(code, message);};

/** Trusted Desktop lifecycle wrapper around lymvista/DeskDive (open-source Skydive MCP engine).
 * Runtime remains the sole owner of tasks, authorization, execution records, and reconciliation. */
export function createDesktopDeskDiveHost({
  executable,
  artifactDirectory,
  createControlHost = createDeskDiveControlHost,
  providerOptions = {},
  isEnabled = () => true,
  isObservationExportAllowed = () => false,
  hasPresence = () => false,
  onUpdate = () => {},
  now = Date.now,
} = {}) {
  let application;
  let closed = false;
  let state = {
    state: executable || providerOptions.backend ? 'stopped' : 'unavailable',
    available: false,
    upstream: DESKDIVE_UPSTREAM,
    reason: executable || providerOptions.backend
      ? 'DeskDive（开源 Skydive 引擎）已安装，等待启动。'
      : '未安装 DeskDive（开源 Skydive 引擎）；可运行 npm run deskdive:prepare --workspace=@personal-agent/desktop 准备。',
  };
  const publish = change => {state = {...state, ...change}; onUpdate();};

  function active({signal, deadline}) {
    if (closed || signal?.aborted) fail('CANCELLED', 'Skydive 桌面请求已取消');
    if (!Number.isFinite(Date.parse(deadline)) || now() >= Date.parse(deadline)) fail('TIMEOUT', 'Skydive 桌面请求已过期');
  }

  const attempts = {
    async record(identity, execution) {
      if (!isEnabled() || closed || !application || !RUN.test(identity.taskId) || !RUN.test(identity.runId)
        || !SKYDIVE_TOOL.test(identity.toolName) || identity.toolVersion !== VERSION
        || !SHA.test(identity.argumentsDigest) || !SHA.test(identity.observationDigest)
        || typeof identity.authorizationRef !== 'string' || !identity.authorizationRef
        || !UUID.test(identity.targetRef ?? '')) {
        fail('INVALID_ARGUMENT', 'Skydive 桌面操作原始身份无效');
      }
      if (!execution || !execution.arguments || typeof execution.arguments !== 'object') {
        fail('UNAUTHORIZED', '缺少原始 Runtime 参数');
      }
      active(execution);
      const runtime = application.runtime;
      const task = runtime.getTask(identity.taskId);
      const record = runtime.readToolExecutions(identity.taskId).find(item => item.evidenceId === identity.runId);
      if (task.state !== 'running' || task.cancelRequested || !hasPresence(identity.taskId)
        || runtime.loadCheckpoint(identity.taskId, 'application-deadline') !== execution.deadline
        || execution.arguments.targetRef !== identity.targetRef
        || toolArgumentsDigest(execution.arguments) !== identity.argumentsDigest
        || !record || record.taskId !== identity.taskId || record.toolName !== identity.toolName || record.toolVersion !== identity.toolVersion
        || record.policyDecision !== 'allow' || record.executionStarted !== true || record.state !== 'started'
        || !runtime.matchesToolExecutionInput(record, {arguments: execution.arguments, scopeRef: identity.authorizationRef})) {
        fail('UNAUTHORIZED', 'Skydive 桌面操作不匹配原 Runtime 授权执行');
      }
      const saved = {
        taskId: identity.taskId,
        runId: identity.runId,
        toolName: identity.toolName,
        toolVersion: identity.toolVersion,
        authorizationRef: identity.authorizationRef,
        argumentsDigest: identity.argumentsDigest,
        targetRef: identity.targetRef,
        observationDigest: identity.observationDigest,
      };
      if (!runtime.saveCheckpointOnce(identity.taskId, 'skydive-desktop-attempt:' + identity.runId, saved)) {
        fail('RESULT_UNKNOWN', '此原始 Skydive 桌面操作已记录；请在原任务核实，不会重新执行');
      }
    },
  };

  const provider = createControlHost({
    ...providerOptions,
    ...(executable ? {executable} : {}),
    ...(artifactDirectory ? {artifactDirectory} : {}),
    attempts,
    authorizePresence: async ({taskId, signal, deadline}) => {
      try {
        active({signal, deadline});
        return isEnabled() && hasPresence(taskId) === true;
      } catch {
        return false;
      }
    },
    now,
  });

  const requiresToolPresence = name => provider?.tools?.find(tool => tool.descriptor.name === name)?.descriptor.requiresPresence === true;

  async function readScreenshot(method, input) {
    active(input);
    if (!isEnabled() || closed || !state.available || state.state === 'blocked' || !hasPresence(input.taskId)) {
      fail('UNAUTHORIZED', '原任务的 Skydive 截图读取许可已失效');
    }
    if (typeof provider?.[method] !== 'function') fail('UNSUPPORTED_CAPABILITY', 'Skydive 截图读取端口不可用');
    const result = await provider[method](input);
    active(input);
    if (!state.available || state.state === 'blocked' || !hasPresence(input.taskId)
      || result?.taskId !== input.taskId || result?.artifactId !== input.artifactId) {
      fail('UNAUTHORIZED', 'Skydive 截图读取期间原任务范围已变化');
    }
    return result;
  }

  return {
    bind(value) {
      if (application && application !== value) fail('REVISION_CONFLICT', 'Skydive 桌面宿主已绑定 Runtime');
      application = value;
    },
    async start(context, startOptions) {
      if (!provider || closed || !isEnabled() || state.state === 'blocked') return this.snapshot();
      const nextExec = startOptions?.executable ?? executable;
      if (!nextExec && !providerOptions.backend) return this.snapshot();
      try {
        await provider.start(context, nextExec ? {executable: nextExec} : undefined);
        executable = nextExec ?? executable;
        publish({
          state: 'ready',
          available: provider.tools.length > 0,
          failure: undefined,
          reason: `DeskDive v${DESKDIVE_UPSTREAM.version}（开源 Skydive 引擎）已就绪；支持低延迟无 HUD 截屏、屏幕穿透标注与物理接管保护。`,
        });
      } catch (error) {
        const failure = computerControlFailure(error, 'deskdive_start');
        publish({
          state: 'unavailable',
          available: false,
          failure,
          reason: `${failure.message}（${failure.code}，${failure.stage}）`,
        });
      }
      return this.snapshot();
    },
    async testOverlay(context) {
      active(context);
      if (closed || !isEnabled() || !state.available || provider.health().state !== 'ready') {
        fail('UNSUPPORTED_CAPABILITY', 'DeskDive 引擎尚未就绪，请先启动 DeskDive');
      }
      if (typeof provider.testOverlay !== 'function') {
        fail('UNSUPPORTED_CAPABILITY', '当前 DeskDive 驱动不支持覆盖层自检');
      }
      return provider.testOverlay(context);
    },
    async stop() {
      if (!provider) return this.snapshot();
      try {
        await provider.stop();
      } catch (error) {
        provider.block?.();
        const failure = computerControlFailure(error, 'deskdive_stop');
        publish({state: 'blocked', available: false, failure, reason: `${failure.message}；停止未确认，禁止新的 Skydive 操作。`});
        throw error;
      }
      const blocked = provider.health().state === 'blocked';
      publish({
        state: blocked ? 'blocked' : 'stopped',
        available: false,
        reason: blocked ? '原 Skydive 桌面操作结果未知，请先在原对话核实。' : 'DeskDive 桌面输入已停止。',
      });
      return this.snapshot();
    },
    get tools() {
      return !closed && state.state !== 'blocked' && provider?.tools?.length ? [...provider.tools] : [];
    },
    get competitionToolAvailability() {
      return (provider?.tools ?? []).map(tool => ({
        toolName: tool.descriptor.name,
        toolVersion: VERSION,
        publicEnumPaths: ['/action/click/button', '/semantic_action/intent'],
        available: async context => !closed && isEnabled() && state.available && provider?.health().state === 'ready'
          && !context.signal?.aborted && now() < Date.parse(context.deadline)
          && (tool.descriptor.name === 'computer.skydive.status' || tool.descriptor.name === 'computer.skydive.stop' || isObservationExportAllowed()),
      }));
    },
    get competitionToolExports() {
      return (provider?.tools ?? []).map(tool => ({
        toolName: tool.descriptor.name,
        toolVersion: VERSION,
        exportPolicyVersion: 'windows-skydive-observed-v1',
        accepts: ({taskId, signal}) => !closed && isEnabled() && !signal?.aborted && state.available
          && (tool.descriptor.name === 'computer.skydive.status' || tool.descriptor.name === 'computer.skydive.stop'
            || (isObservationExportAllowed() && (!requiresToolPresence(tool.descriptor.name) || hasPresence(taskId)))),
        project: ({taskId, result, signal}) => {
          if (!isEnabled() || closed || signal.aborted || !state.available) fail('UNAUTHORIZED', 'Skydive 桌面操作已停用');
          validateToolValue(tool.descriptor.outputSchema, result);
          if (!['computer.skydive.status', 'computer.skydive.stop'].includes(tool.descriptor.name)
            && (!isObservationExportAllowed() || (requiresToolPresence(tool.descriptor.name) && !hasPresence(taskId)))) {
            fail('UNAUTHORIZED', 'Skydive 观察结果出口许可已过期');
          }
          return structuredClone(result);
        },
      }));
    },
    requiresToolPresence,
    readScreenshotArtifact: input => readScreenshot('readScreenshotArtifact', input),
    readScreenshotArtifactMetadata: input => readScreenshot('readScreenshotArtifactMetadata', input),
    activeTasks: () => provider?.activeTasks?.() ?? [],
    snapshot() {
      const health = provider?.health() ?? {state: 'unavailable', upstream: DESKDIVE_UPSTREAM};
      const providerAvailable = state.available && health.state === 'ready' && !closed;
      const exportAllowed = isObservationExportAllowed();
      return {
        ...state,
        provider: health,
        providerAvailable,
        available: isEnabled() && providerAvailable && exportAllowed,
        ...(health.state === 'blocked' ? {state: 'blocked', available: false, reason: '原 Skydive 桌面操作结果未知，请先在原任务核实。'} : {}),
      };
    },
    async close() {
      closed = true;
      publish({state: 'disposed', available: false});
      await provider?.dispose();
    },
  };
}
