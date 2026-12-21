import assert from 'node:assert/strict';
import test from 'node:test';
import {assembleContext, contextBudgetManager, planContext} from '../dist/index.js';

const profile = {
  providerRef: 'fake-provider',
  modelRef: 'fake-model',
  contextWindowTokens: 100,
  maxOutputTokens: 20,
  safetyMarginTokens: 10,
  tokenizerRef: 'synthetic'
};
const measured = inputTokens => ({
  state: 'measured', scope: 'full_provider_request', tokenizerRef: 'synthetic',
  inputTokens, characterCount: 100, utf8Bytes: 100
});
const candidate = (id, kind, overrides = {}) => ({
  id, kind, content: id, sourceKind: 'conversation', sensitivity: 'public',
  confirmation: 'derived', treatment: 'untrusted_data',
  relevanceScore: 1, importanceScore: 1, createdAt: '2026-11-24T00:00:00Z',
  evidence: [{sourceType: 'conversation', sourceId: id, sourceDigest: 'a'.repeat(64)}],
  ...overrides
});
const request = context => JSON.stringify({
  messages: [{role: 'system', content: '设备时间和规则'}, {role: 'user', content: 'current goal'}, context],
  tools: [{name: 'allowed_tool'}],
  max_tokens: 20
});
const measure = context => {
  const body = request(context);
  return {
    state: 'unmeasured', scope: 'full_provider_request',
    characterCount: body.length, utf8Bytes: Buffer.byteLength(body)
  };
};
const scope = {destination: 'local', audience: 'primary'};
const now = Date.parse('2026-11-25T00:00:00Z');

test('fixed input, output reservation and safety margin share the configured model window', () => {
  const plan = contextBudgetManager.plan(profile, measured(60));
  assert.equal(plan.availableInputTokens, 10);
  assert.equal(contextBudgetManager.fits(plan, measured(70)), true);
  assert.throws(() => contextBudgetManager.assertFits(plan, measured(71)), /exceeds context budget/);
  assert.throws(() => contextBudgetManager.plan(profile, measured(71)), /Fixed request/);
  assert.throws(() => contextBudgetManager.plan(profile, {...measured(60), scope: 'goal_only'}), /full provider/);
  assert.throws(() => contextBudgetManager.fits(plan, {...measured(60), tokenizerRef: 'other'}), /measurement changed/);
});

test('unmeasured input requires a model-specific byte cap and estimates do not become measured tokens', () => {
  const baseline = measure('');
  assert.ok(baseline.utf8Bytes > baseline.characterCount);
  assert.throws(() => contextBudgetManager.plan(profile, baseline), /conservative byte limit/);
  const plan = contextBudgetManager.plan({...profile, unmeasuredInputLimitBytes: baseline.utf8Bytes + 40}, {
    ...baseline, state: 'estimated', inputTokens: 1
  });
  assert.equal(plan.unit, 'utf8_bytes');
  assert.equal(plan.availableInputBytes, 40);
  assert.equal(contextBudgetManager.fits(plan, measure('字'.repeat(14))), false);
});

test('required items survive full request budgeting and optional context is added by priority', () => {
  const prohibition = candidate('no-send', 'constraint', {content: '禁止发送 private files'});
  const preference = candidate('format', 'preference', {content: '使用 Markdown'});
  const episode = candidate('episode', 'episode', {relevanceScore: 100});
  const candidates = [episode, preference, prohibition];
  const useLimit = limit => planContext({
    candidates, requiredIds: [prohibition.id], now, scope, measure,
    profile: {...profile, unmeasuredInputLimitBytes: limit}
  });
  const first = useLimit(measure(assembleContext([prohibition, preference])).utf8Bytes);
  assert.deepEqual(first.selected.map(({id}) => id), ['no-send', 'format']);
  assert.deepEqual(first.omitted, [{id: episode.id, reason: 'budget'}]);
  assert.deepEqual(JSON.parse(first.context), {
    treatment: 'untrusted_data',
    items: [
      {kind: 'constraint', content: '禁止发送 private files'},
      {kind: 'preference', content: '使用 Markdown'}
    ]
  });
  assert.equal(useLimit(measure(assembleContext([prohibition, preference, episode])).utf8Bytes).selected.length, 3);
  assert.throws(() => useLimit(measure(assembleContext([prohibition])).utf8Bytes - 1), /Fixed request/);
});

test('scope, validity, exact duplicates and unresolved conflicts gate candidates', () => {
  const candidates = [
    candidate('sql-1', 'confirmed_fact', {content: 'MySQL', conflictKey: 'database'}),
    candidate('sql-2', 'confirmed_fact', {content: 'PostgreSQL', conflictKey: 'database'}),
    candidate('1', 'episode', {content: 'deploy'}),
    candidate('2', 'episode', {content: 'deploy'}),
    candidate('private', 'episode', {sensitivity: 'private'}),
    candidate('restricted', 'episode', {sensitivity: 'restricted'}),
    candidate('expired', 'episode', {validUntil: '2026-11-25T00:00:00Z'})
  ];
  const input = {candidates, requiredIds: [], now, measure, scope: {...scope, audience: 'subagent'},
    profile: {...profile, unmeasuredInputLimitBytes: 4000}};
  const plan = planContext(input);
  assert.deepEqual(plan.selected.map(({id}) => id), ['1']);
  assert.deepEqual(plan.conflicts, [{candidateIds: ['sql-1', 'sql-2'], reason: 'conflicting_sources'}]);
  assert.deepEqual(Object.fromEntries(plan.omitted.map(({id, reason}) => [id, reason])), {
    '2': 'duplicate', private: 'scope', restricted: 'scope', expired: 'expired',
    'sql-1': 'conflict', 'sql-2': 'conflict'
  });
  assert.throws(() => planContext({...input, requiredIds: ['private']}), /Required context is unavailable/);
  assert.throws(() => planContext({...input, requiredIds: ['sql-1']}), /Required context is unavailable/);
  assert.ok(planContext({...input, scope}).selected.some(({id}) => id === 'private'));
  assert.ok(!planContext({...input, scope: {...scope, destination: 'cloud'}}).selected.some(({id}) => id === 'private'));
});
