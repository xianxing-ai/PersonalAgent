import assert from 'node:assert/strict';
import test from 'node:test';
import {ConversationEpisodeIndex} from '../dist/index.js';

const stamp = (conversationId, generation = 1) => ({conversationId, generation, sourceDigest: 'a'.repeat(64)});
const episode = (id, content, overrides = {}) => ({
  id, content, kind:'discussion', sensitivity: 'private', createdAtMs: 10, taskId: 'task-1',
  evidence: [{sourceType: 'conversation', sourceId: id, sourceDigest: 'b'.repeat(64)}], ...overrides
});
const scope = {audience: 'primary', destination: 'local', deadline: '2099-01-01T00:00:00Z', signal: new AbortController().signal};
const search = (index, query = {}) => index.search({text:'更正 SQLite', scope, limit:5, ...query});

test('incremental BM25 scopes mixed-language results and rechecks withdrawn original sources', async () => {
  const active = new Set(['conversation-1', 'conversation-2']);
  const index = new ConversationEpisodeIndex({now:()=>30,isCurrent:source=>active.has(source.conversationId)});
  index.upsert({source:stamp('conversation-1'),episode:episode('one','SQLite 初稿')});
  index.upsert({source:stamp('conversation-2'),episode:episode('two','更正 SQLite 表结构')});
  index.upsert({source:stamp('conversation-2'),episode:episode('three','更正 SQLite 迁移脚本',{validUntilMs:20})});
  assert.deepEqual((await search(index)).map(hit=>hit.episode.id),['two','one']);
  assert.deepEqual((await search(index,{conversationId:'conversation-1'})).map(hit=>hit.episode.id),['one']);
  assert.deepEqual(await search(index,{taskId:'other'}),[]);
  assert.deepEqual(await search(index,{scope:{...scope,destination:'cloud'}}),[]);
  active.delete('conversation-2');
  assert.deepEqual((await search(index)).map(hit=>hit.episode.id),['one']);
  index.upsert({source:stamp('conversation-1',2),episode:episode('one','PostgreSQL 最终方案')});
  assert.deepEqual(await search(index),[]);
  index.remove('conversation-1','one');
  assert.deepEqual(await search(index,{text:'PostgreSQL'}),[]);
});
