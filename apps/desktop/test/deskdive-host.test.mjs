import assert from 'node:assert/strict';
import test from 'node:test';
import {randomUUID} from 'node:crypto';
import {mkdir, mkdtemp, rm} from 'node:fs/promises';
import path from 'node:path';
import {createRuntimeApplication} from '@personal-agent/runtime/application';
import {toolArgumentsDigest} from '@personal-agent/tool-gateway';
import {createDesktopDeskDiveHost} from '../electron/deskdive-host.js';
import {createComputerControlLease} from '../electron/computer-control-lease.js';
import {operationSummary} from '../electron/authorization-operation-policy.js';
import {locateDeskDiveExecutable} from '../electron/deskdive-component.js';

const SAMPLE_JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0xff, 0xd9]);

test('createDesktopDeskDiveHost integrates with Runtime, attempts checkpoint, computerControlLease, and operationSummary', async t => {
  const base = path.resolve('.cache/deskdive-host-test');
  await mkdir(base, {recursive: true});
  const directory = await mkdtemp(path.join(base, 'case-'));
  const database = path.join(directory, 'runtime.sqlite');
  let ready = false;
  let app;
  let host;

  const backend = {
    source: 'synthetic',
    isReady: () => ready,
    async start() { ready = true; },
    async close() { ready = false; },
    async call(name, args) {
      if (name === 'session_status') {
        return {content: [{type: 'text', text: JSON.stringify({state: 'idle', scene_revision: 1})}], isError: false};
      }
      if (name === 'desktop_observe') {
        return {
          content: [
            {type: 'text', text: JSON.stringify({
              width: 1280, height: 720, observation_id: 1,
              bounds: {x: 0, y: 0, width: 1280, height: 720},
              envelope: {session_id: 's1', generation_id: 1, seq: 1, command_id: 'c1', observation_id: 1, scene_revision: 1},
            })},
            {type: 'image', mimeType: 'image/jpeg', data: SAMPLE_JPEG.toString('base64')},
          ],
          isError: false,
        };
      }
      if (name === 'overlay_annotate') {
        return {content: [{type: 'text', text: JSON.stringify({applied: args.shapes.length, envelope: {...args.envelope, scene_revision: 2}})}], isError: false};
      }
      if (name === 'desktop_act') {
        return {content: [{type: 'text', text: JSON.stringify({status: 'completed'})}], isError: false};
      }
      return {content: [{type: 'text', text: JSON.stringify({stopped: true})}], isError: false};
    },
  };

  t.after(async () => {
    await host?.close();
    app?.close();
    await rm(directory, {recursive: true, force: true});
  });

  let present = true;
  host = createDesktopDeskDiveHost({
    artifactDirectory: path.join(directory, 'artifacts'),
    providerOptions: {backend},
    isEnabled: () => true,
    isObservationExportAllowed: () => true,
    hasPresence: () => present,
  });
  const lease = createComputerControlLease({getRuntime: () => app?.runtime});
  app = createRuntimeApplication({
    path: database,
    profile: 'huawei_ict_agentarts',
    tools: host.tools.map(tool => lease.wrap(tool)),
    isUserPresent: () => present,
  });
  host.bind(app);

  const deadline = new Date(Date.now() + 60_000).toISOString();
  await host.start({deadline, signal: new AbortController().signal});
  assert.equal(host.snapshot().available, true);

  const runtime = app.runtime;
  const task = runtime.submitTask({goal: 'Annotate and click with DeskDive', conversationId: 'conv-dd', idempotencyKey: randomUUID()});
  runtime.saveCheckpoint(task.taskId, 'application-deadline', deadline);
  runtime.transitionTask(task.taskId, 'planning');
  runtime.transitionTask(task.taskId, 'running');

  async function invoke(toolName, args) {
    const desc = runtime.readToolDescriptors().find(d => d.name === toolName);
    const runId = randomUUID();
    const pending = runtime.requestToolApproval(runId, task.taskId, desc, deadline, toolArgumentsDigest(args));
    runtime.respondApproval(runId, 'allow_once', pending.revision);
    runtime.transitionTask(task.taskId, 'running');
    const res = await runtime.send({
      kind: 'request',
      protocolVersion: '1.0.0',
      requestId: randomUUID(),
      taskId: task.taskId,
      deadline,
      idempotencyKey: runId,
      operation: 'tool.invoke',
      payload: {toolName, toolVersion: desc.version, arguments: args, scopeRef: runId},
    }, new AbortController().signal);
    assert.equal(res.outcome, 'ok', `${toolName} failed: ${JSON.stringify(res)}`);
    return {runId, data: res.data};
  }

  const obs = await invoke('computer.skydive.observe', {});
  assert.equal(obs.data.result.state, 'observed');
  const targetRef = obs.data.result.targetRef;

  const ann = await invoke('computer.skydive.annotate', {
    targetRef,
    shapes: [{arrow: {from: {x: 0.2, y: 0.2}, to: {x: 0.5, y: 0.5}}}],
  });
  assert.equal(ann.data.result.state, 'annotated');
  assert.equal(runtime.loadCheckpoint(task.taskId, 'skydive-desktop-attempt:' + ann.runId)?.toolName, 'computer.skydive.annotate');

  const act = await invoke('computer.skydive.act', {
    targetRef,
    action: {click: {target: {point: {x: 0.5, y: 0.5}}, button: 'left', count: 1}},
  });
  assert.equal(act.data.result.state, 'action_dispatched');
  assert.equal(runtime.loadCheckpoint(task.taskId, 'skydive-desktop-attempt:' + act.runId)?.toolName, 'computer.skydive.act');

  assert.match(operationSummary({toolName: 'computer.skydive.annotate', arguments: {shapes: [{}]}}), /绘制 1 处/);
  assert.match(operationSummary({toolName: 'computer.skydive.annotate', arguments: {shapes: []}}), /清除桌面/);
  assert.match(operationSummary({toolName: 'computer.skydive.act', arguments: {action: {click: {}}}}), /click/);
  assert.equal(locateDeskDiveExecutable({electronDir: directory, env: {}, fileExists: () => false}), undefined);
});
