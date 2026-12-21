import assert from 'node:assert/strict';
import {createCipheriv, createDecipheriv, createHash, randomBytes} from 'node:crypto';
import {mkdtempSync, readFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import test from 'node:test';
import {openConversationMemory} from '../dist/index.js';

const hash = character => character.repeat(64);
const key = {goalDigest: hash('a'), modelRef: 'test/fake', policyVersion: 'v2'};
const secret = '合成私人摘要 only-in-encrypted-payload';
const segments = [{rangeDigest: hash('b'), firstMessageDigest: hash('c'), lastMessageDigest: hash('d'), content: secret}];
const episode = {
  id: 'episode-1', taskId: 'task-1', kind: 'discussion', sensitivity: 'private', createdAtMs: 10, validUntilMs: 50,
  content: secret, evidence: [{sourceType: 'conversation', sourceId: 'synthetic-private-message', sourceDigest: hash('d')}]
};

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'pa-conversation-memory-'));
  const path = join(dir, 'context-memory.sqlite');
  const master = randomBytes(32);
  const aad = ({namespace, purpose}) => Buffer.from(JSON.stringify([namespace, purpose]));
  const cipher = {
    async encrypt(input) {
      const iv = randomBytes(12);
      const encrypt = createCipheriv('aes-256-gcm', master, iv);
      encrypt.setAAD(aad(input));
      return Buffer.concat([iv, encrypt.update(input.plaintext), encrypt.final(), encrypt.getAuthTag()]);
    },
    async decrypt(input) {
      const bytes = Buffer.from(input.ciphertext);
      const decrypt = createDecipheriv('aes-256-gcm', master, bytes.subarray(0, 12));
      decrypt.setAAD(aad(input));
      decrypt.setAuthTag(bytes.subarray(-16));
      return Buffer.concat([decrypt.update(bytes.subarray(12, -16)), decrypt.final()]);
    }
  };
  const stores = new Set();
  const open = (overrides = {}) => {
    const store = openConversationMemory({path, namespace: 'test', cipher, ...overrides});
    const close = store.close;
    store.close = () => { stores.delete(store); close(); };
    stores.add(store);
    return store;
  };
  t.after(() => {
    for (const store of stores) store.close();
    rmSync(dir, {recursive: true, force: true});
  });
  return {path, cipher, open};
}

const bind = (writer, sourceDigest = hash('a'), expectedGeneration = 0) =>
  writer.bindSource({conversationId: 'conversation-1', sourceDigest, expectedGeneration, indexedAtMs: 12});

test('encrypted summaries and source references recover after restart and stay scoped', async t => {
  const {open, path} = fixture(t);
  const first = open();
  const source = bind(first.writer);
  await first.writer.saveDerivedSummary(source, key, segments, 14);
  await first.writer.saveDerivedSummary(source, key, segments, 15);
  await first.writer.saveEpisode(source, episode);
  first.close();
  const bytes = readFileSync(path);
  assert.ok(!bytes.includes(Buffer.from(secret)));
  assert.ok(!bytes.includes(Buffer.from(episode.evidence[0].sourceId)));

  const reopened = open();
  assert.deepEqual(reopened.reader.readSourceState(source.conversationId), {generation: 1, sourceDigest: hash('a')});
  assert.deepEqual(await reopened.reader.readSummary(source, key), segments);
  assert.equal(await reopened.reader.readSummary(source, {...key, policyVersion: 'v3'}), undefined);
  assert.deepEqual(await reopened.reader.readEpisodes(source, {nowMs: 20, limit: 10}), [episode]);
  assert.deepEqual(await reopened.reader.readEpisodes(source, {taskId: 'another', nowMs: 20, limit: 10}), []);
  assert.deepEqual(await reopened.reader.readEpisodes(source, {nowMs: 50, limit: 10}), []);
  assert.equal(open({namespace: 'other'}).reader.isCurrent(source), false);
  await assert.rejects(reopened.writer.saveDerivedSummary(source, key, [{...segments[0], content: 'conflict'}], 16),
    /already binds different content/);
});

test('a changed source fences reads, concurrent writers and old source resurrection', async t => {
  const {open, cipher} = fixture(t);
  let release;
  const blocked = new Promise(resolve => { release = resolve; });
  const slow = open({cipher: {...cipher, async encrypt(input) { await blocked; return cipher.encrypt(input); }}});
  const source = bind(slow.writer);
  const saving = slow.writer.saveDerivedSummary(source, key, segments, 14);
  const other = open();
  const current = bind(other.writer, hash('b'), 1);
  release();
  await assert.rejects(saving, /source changed/);
  await assert.rejects(slow.reader.readSummary(source, key), /source changed/);
  assert.throws(() => bind(other.writer, hash('c'), 1), /source changed/);
  assert.throws(() => bind(other.writer, hash('a'), 2), /was invalidated/);

  await other.writer.saveEpisode(current, episode);
  let resumeRead;
  const readPaused = new Promise(resolve => { resumeRead = resolve; });
  const reader = open({cipher: {...cipher, async decrypt(input) { await readPaused; return cipher.decrypt(input); }}});
  const reading = reader.reader.readEpisodes(current, {nowMs: 20, limit: 10});
  other.writer.invalidateSource(current, 'withdrawn', 15);
  assert.equal(slow.reader.isCurrent(current), false);
  resumeRead();
  await assert.rejects(reading, /source changed/);
  assert.deepEqual(other.writer.purgeInvalidated(current.conversationId), {walCheckpointed: true});
  assert.throws(() => bind(slow.writer, hash('b'), 2), /was invalidated/);
});

test('restoring the same content under a new original revision does not revive an invalidated summary', async t => {
  const {open} = fixture(t);
  const fingerprint = (revision, text) => createHash('sha256').update(JSON.stringify([revision, text])).digest('hex');
  const first = open();
  const original = bind(first.writer, fingerprint(1, secret));
  await first.writer.saveDerivedSummary(original, key, segments, 14);
  bind(first.writer, fingerprint(2, 'edited'), 1);
  first.close();

  const reopened = open();
  assert.throws(() => bind(reopened.writer, original.sourceDigest, 2), /was invalidated/);
  const restored = bind(reopened.writer, fingerprint(3, secret), 2);
  assert.equal(restored.generation, 3);
  assert.equal(await reopened.reader.readSummary(restored, key), undefined);
  await assert.rejects(reopened.reader.readSummary(original, key), /source changed/);
  await reopened.writer.saveDerivedSummary(restored, key, segments, 16);
  assert.deepEqual(await reopened.reader.readSummary(restored, key), segments);
});

test('crypto failures and tampered receipts do not yield usable content', async t => {
  const {open, cipher, path} = fixture(t);
  const broken = open({cipher: {...cipher, async encrypt({plaintext}) { return plaintext; }}});
  const source = bind(broken.writer);
  await assert.rejects(broken.writer.saveDerivedSummary(source, key, segments, 14), /encryption failed/);
  assert.equal(await broken.reader.readSummary(source, key), undefined);
  const store = open();
  await store.writer.saveDerivedSummary(source, key, segments, 14);
  const readFailure = open({cipher: {...cipher, async decrypt() { throw new Error('key unavailable'); }}});
  await assert.rejects(readFailure.reader.readSummary(source, key), /key unavailable/);
  const admin = new DatabaseSync(path);
  try {
    admin.exec("UPDATE context_summary_segments SET summary_digest = 'invalid'");
    await assert.rejects(store.reader.readSummary(source, key), /receipt integrity/);
    admin.exec("UPDATE schema_migrations SET checksum = 'invalid'");
    assert.throws(() => open(), /Applied migration 1 was changed/);
  } finally {
    admin.close();
  }
});
