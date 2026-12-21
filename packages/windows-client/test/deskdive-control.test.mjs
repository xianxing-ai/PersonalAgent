import assert from 'node:assert/strict';
import test from 'node:test';
import {createHash, randomUUID} from 'node:crypto';
import {mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {ToolNotStartedError} from '@personal-agent/contracts';
import {DESKDIVE_UPSTREAM, DESKDIVE_TOOL_VERSION, createDeskDiveControlHost} from '../dist/index.js';

const clock = Date.parse('2026-12-21T01:00:00.000Z');
const SAMPLE_JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0xff, 0xd9]);

const canonical = value => value !== null && typeof value === 'object'
  ? Array.isArray(value)
    ? `[${value.map(canonical).join(',')}]`
    : `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${canonical(value[key])}`).join(',')}}`
  : JSON.stringify(value);
const digest = value => createHash('sha256').update(value).digest('hex');

async function fixture(options = {}) {
  const dir = await mkdtemp(path.join(tmpdir(), 'pa-deskdive-test-'));
  let ready = false;
  let present = true;
  let seq = 1;
  const calls = [];
  const recorded = [];
  const backend = {
    source: 'synthetic',
    isReady: () => ready,
    async start() { ready = true; },
    async close() { ready = false; },
    async call(name, args) {
      calls.push({name, args});
      if (options.onCall) return options.onCall(name, args);
      if (name === 'session_status') {
        return {content: [{type: 'text', text: JSON.stringify({state: 'idle', generation_id: 1, scene_revision: seq})}], isError: false};
      }
      if (name === 'session_stop') {
        return {content: [{type: 'text', text: JSON.stringify({stopped: true})}], isError: false};
      }
      if (name === 'desktop_observe') {
        const id = ++seq;
        const meta = {
          monitor_id: 'primary',
          width: 1280,
          height: 720,
          observation_id: id,
          bounds: {x: 0, y: 0, width: 1280, height: 720},
          active_window: {title: 'Demo Window', process: 'demo.exe'},
          monitors: [{id: 'primary', width: 1280, height: 720}],
          envelope: {session_id: 'sess-1', generation_id: 1, seq: id, command_id: `cmd-${id}`, observation_id: id, scene_revision: id},
        };
        return {
          content: [
            {type: 'text', text: JSON.stringify(meta)},
            {type: 'image', mimeType: 'image/jpeg', data: SAMPLE_JPEG.toString('base64')},
          ],
          isError: false,
        };
      }
      if (name === 'overlay_annotate') {
        const nextEnvelope = {...args.envelope, scene_revision: (args.envelope?.scene_revision ?? 1) + 1};
        return {content: [{type: 'text', text: JSON.stringify({applied: args.shapes.length, envelope: nextEnvelope})}], isError: false};
      }
      if (name === 'desktop_act') {
        return {content: [{type: 'text', text: JSON.stringify({status: options.actStatus ?? 'completed', seq: ++seq})}], isError: false};
      }
      throw new Error(`unexpected tool ${name}`);
    },
  };
  const attempts = {
    async record(identity, execution) {
      if (options.failRecord) throw options.failRecord;
      recorded.push({identity, execution});
    },
  };
  const host = createDeskDiveControlHost({
    backend,
    artifactDirectory: dir,
    attempts,
    authorizePresence: async () => present,
    now: () => clock,
  });
  await host.start({signal: new AbortController().signal, deadline: new Date(clock + 60_000).toISOString()});

  async function run(shortName, args = {}, overrides = {}) {
    const tool = host.tools.find(item => item.descriptor.name === `computer.skydive.${shortName}`);
    const scope = {
      taskId: 'task-1',
      runId: randomUUID(),
      deadline: new Date(clock + 60_000).toISOString(),
      signal: new AbortController().signal,
      authorizationRef: 'grant-1',
      argumentsDigest: digest(canonical(args)),
      scopes: ['computer:desktop:control'],
      ...overrides,
    };
    return tool.execute(args, scope);
  }

  return {
    host,
    calls,
    recorded,
    run,
    setPresent(v) { present = v; },
    async close() {
      await host.dispose();
      await rm(dir, {recursive: true, force: true});
    },
  };
}

test('DeskDive upstream pin, status, observe, hash-bound JPEG artifact read, annotate, act, and stop', async t => {
  assert.equal(DESKDIVE_UPSTREAM.repository, 'https://github.com/lymvista/DeskDive');
  assert.equal(DESKDIVE_UPSTREAM.version, '0.4.1');
  assert.equal(DESKDIVE_UPSTREAM.license, 'MIT OR Apache-2.0');
  assert.match(DESKDIVE_UPSTREAM.windowsArchiveSha256, /^[a-f0-9]{64}$/);

  const f = await fixture();
  t.after(() => f.close());

  const status = await f.run('status');
  assert.equal(status.state, 'status');
  assert.equal(status.upstreamVersion, DESKDIVE_UPSTREAM.version);
  assert.equal(status.session.state, 'idle');

  const observed = await f.run('observe', {max_size: [1280, 720]});
  assert.equal(observed.state, 'observed');
  assert.equal(observed.goalVerified, false);
  assert.equal(observed.artifact.mimeType, 'image/jpeg');
  assert.equal(observed.artifact.width, 1280);
  assert.equal(observed.artifact.modelVisionAvailable, false);
  assert.equal(JSON.stringify(observed).includes(SAMPLE_JPEG.toString('base64')), false);

  // Trusted artifact read enforces exact taskId, sha256, and live presence
  const readBack = await f.host.readScreenshotArtifact({
    taskId: 'task-1',
    artifactId: observed.artifact.artifactId,
    sha256: observed.artifact.sha256,
    signal: new AbortController().signal,
    deadline: new Date(clock + 60_000).toISOString(),
  });
  assert.equal(Buffer.compare(readBack.bytes, SAMPLE_JPEG), 0);
  await assert.rejects(() => f.host.readScreenshotArtifact({
    taskId: 'task-other',
    artifactId: observed.artifact.artifactId,
    sha256: observed.artifact.sha256,
    signal: new AbortController().signal,
    deadline: new Date(clock + 60_000).toISOString(),
  }), {code: 'UNAUTHORIZED'});

  // Overlay annotate draws shapes and records durable attempt
  const annotated = await f.run('annotate', {
    targetRef: observed.targetRef,
    shapes: [
      {circle: {center: {x: 0.5, y: 0.5}, radius_px: 24}},
      {label: {at: {x: 0.52, y: 0.48}, text: '点击这里'}},
    ],
  });
  assert.equal(annotated.state, 'annotated');
  assert.equal(annotated.shapeCount, 2);
  assert.equal(annotated.cleared, false);
  assert.equal(f.recorded.length, 1);
  assert.equal(f.recorded[0].identity.toolName, 'computer.skydive.annotate');

  // Act consumes targetRef once and dispatches to DeskDive with updated envelope
  const acted = await f.run('act', {
    targetRef: observed.targetRef,
    action: {click: {target: {point: {x: 0.5, y: 0.5}}, button: 'left', count: 1}},
  });
  assert.equal(acted.state, 'action_dispatched');
  assert.equal(acted.goalVerified, false);
  assert.equal(f.recorded.length, 2);
  assert.equal(f.recorded[1].identity.toolName, 'computer.skydive.act');

  // Reusing consumed targetRef fails before dispatch as ToolNotStartedError
  await assert.rejects(() => f.run('act', {
    targetRef: observed.targetRef,
    action: {key: {chord: ['Enter']}},
  }), err => err instanceof ToolNotStartedError && err.code === 'UNAUTHORIZED');

  // Emergency stop succeeds and clears cached targets
  const stopped = await f.run('stop');
  assert.equal(stopped.state, 'stopped');
  assert.equal(DESKDIVE_TOOL_VERSION, '1.0.0');
});

test('DeskDive act preserves review_required state and blocks fail-closed on post-dispatch error', async t => {
  const fReview = await fixture({actStatus: 'reviewing'});
  t.after(() => fReview.close());
  const obs1 = await fReview.run('observe');
  const reviewRes = await fReview.run('act', {
    targetRef: obs1.targetRef,
    semantic_action: {intent: 'focus_window', target: 'Calculator', expected_effect: 'Calculator focused'},
  });
  assert.equal(reviewRes.state, 'review_required');
  assert.equal(reviewRes.goalVerified, false);

  let failAct = false;
  const fFail = await fixture({
    onCall(name) {
      if (name === 'desktop_act' && failAct) throw new Error('pipe broken mid-action');
      if (name === 'desktop_observe') {
        return {
          content: [
            {type: 'text', text: JSON.stringify({width: 800, height: 600, observation_id: 7, envelope: {session_id: 's', generation_id: 1, seq: 7, command_id: 'c', observation_id: 7, scene_revision: 1}})},
            {type: 'image', mimeType: 'image/jpeg', data: SAMPLE_JPEG.toString('base64')},
          ],
          isError: false,
        };
      }
      return {content: [{type: 'text', text: JSON.stringify({ok: true})}], isError: false};
    },
  });
  t.after(() => fFail.close());
  const obs2 = await fFail.run('observe');
  failAct = true;
  await assert.rejects(() => fFail.run('act', {
    targetRef: obs2.targetRef,
    action: {text: 'hello'},
  }), {code: 'RESULT_UNKNOWN'});
  assert.equal(fFail.host.health().state, 'blocked');
});

test('DeskDive observe refuses protected password/sign-in active windows before saving artifacts', async t => {
  const fSensitive = await fixture({
    onCall(name) {
      if (name === 'desktop_observe') {
        return {
          content: [
            {type: 'text', text: JSON.stringify({
              width: 800, height: 600, observation_id: 9,
              active_window: {title: '输入密码 - 示例站点', app: 'msedge'},
              envelope: {session_id: 's', generation_id: 1, seq: 9, command_id: 'c', observation_id: 9, scene_revision: 1},
            })},
            {type: 'image', mimeType: 'image/jpeg', data: SAMPLE_JPEG.toString('base64')},
          ],
          isError: false,
        };
      }
      return {content: [{type: 'text', text: JSON.stringify({ok: true})}], isError: false};
    },
  });
  t.after(() => fSensitive.close());
  await assert.rejects(() => fSensitive.run('observe'), {code: 'UNAUTHORIZED'});
});
