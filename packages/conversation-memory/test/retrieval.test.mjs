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

test('local hybrid retrieval uses matching vectors and still checks live sources and audience', async () => {
  const withdrawn = new Set();
  const provider = {locality:'local',modelRef:'fixture:v1',calls:0,async embed() {this.calls++;return [[1,0]];}};
  assert.throws(() => new ConversationEpisodeIndex({isCurrent:()=>true,embedding:{...provider,locality:'cloud'}}), /versioned local/);
  const index = new ConversationEpisodeIndex({isCurrent:(_source,row)=>!withdrawn.has(row.id),embedding:provider});
  for (const [id,content,modelRef,vector,overrides] of [
    ['semantic','PostgreSQL migration',provider.modelRef,[1,0]],
    ['old-model','Old semantic', 'fixture:v0',[1,0]],
    ['wrong-dimension','Other embedding',provider.modelRef,[1,0,0]],
    ['restricted','Restricted note',provider.modelRef,[1,0],{sensitivity:'restricted'}],
    ['expired','Expired note',provider.modelRef,[1,0],{validUntilMs:20}],
    ['keyword','SQLite 文档',provider.modelRef,[0,1]]
  ]) index.upsert({source:stamp('index'),episode:episode(id,content,overrides),embedding:{modelRef,vector}});
  assert.throws(() => index.upsert({source:stamp('index'),episode:episode('semantic','replacement'),
    embedding:{modelRef:provider.modelRef,vector:[Infinity,0]}}), /Invalid conversation embedding/);
  assert.deepEqual((await search(index)).map(hit=>hit.episode.id),['semantic','keyword']);
  for (const isolated of [{...scope,destination:'cloud'},{...scope,audience:'subagent'}]) {
    assert.deepEqual(await search(index,{scope:isolated}),[]);
  }
  assert.equal(provider.calls,1);
  withdrawn.add('semantic');
  assert.deepEqual((await search(index)).map(hit=>hit.episode.id),['keyword']);
  assert.deepEqual([...index.candidates({text:'SQLite',scope})].map(hit=>hit.episode.id),['keyword']);
  assert.equal(provider.calls,2);
});

test('a hung local provider is bounded, cancellable and cannot queue additional in-flight work', {timeout:3000}, async () => {
  let calls = 0, signal, finish;
  const started = Promise.withResolvers();
  const index = new ConversationEpisodeIndex({isCurrent:()=>true,embedding:{
    locality:'local',modelRef:'fixture:v1',embed(input) {
      calls++;
      signal = input.signal;
      started.resolve();
      return new Promise(resolve => {finish = resolve;});
    }
  }});
  index.upsert({source:stamp('index'),episode:episode('lexical','SQLite 文档')});
  const controller = new AbortController();
  const pending = search(index,{scope:{...scope,signal:controller.signal}});
  await started.promise;
  controller.abort(new Error('user cancelled'));
  await assert.rejects(pending,/user cancelled/);
  assert.equal(signal.aborted,true);
  assert.deepEqual((await search(index)).map(hit=>hit.episode.id),['lexical']);
  assert.equal(calls,1);
  finish([[1,0]]);
  await new Promise(resolve => setImmediate(resolve));
  const fallback = await search(index);
  assert.deepEqual(fallback.map(hit=>hit.episode.id),['lexical']);
  assert.equal(calls,2);
  assert.equal(signal.aborted,true);
  finish([[1,0]]);
  await new Promise(resolve => setImmediate(resolve));
  await assert.rejects(search(index,{scope:{...scope,deadline:new Date(Date.now()+45).toISOString()}}),/deadline expired/);
  assert.equal(calls,3);
  assert.equal(signal.aborted,true);
  finish([[1,0]]);
});

test('failed or malformed local vectors leave keyword results usable', async () => {
  const variants = [() => {throw Error('provider unavailable');},() => [[0,0]],() => [[1,NaN]],() => [[1],[2]],() => [Array(2)]];
  for (const embed of variants) {
    const index = new ConversationEpisodeIndex({isCurrent:()=>true,embedding:{locality:'local',modelRef:'fixture:v1',embed}});
    index.upsert({source:stamp('index'),episode:episode('one','SQLite 文档')});
    assert.deepEqual((await search(index)).map(hit=>hit.episode.id),['one']);
  }
});

test('an original withdrawn while query embedding is pending never becomes a result', async () => {
  const admitted = Promise.withResolvers();
  const response = Promise.withResolvers();
  let current = true;
  const index = new ConversationEpisodeIndex({isCurrent:()=>current,embedding:{
    locality:'local',modelRef:'fixture:v1',embed() {
      admitted.resolve();
      return response.promise;
    }
  }});
  index.upsert({source:stamp('index'),episode:episode('removed','PostgreSQL migration'),
    embedding:{modelRef:'fixture:v1',vector:[1,0]}});
  const pending = search(index,{text:'database'});
  await admitted.promise;
  current = false;
  response.resolve([[1,0]]);
  assert.deepEqual(await pending,[]);
});
