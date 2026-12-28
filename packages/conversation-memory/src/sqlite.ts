import {createHash} from 'node:crypto';
import type {DatabaseSync} from 'node:sqlite';
import {openStorage} from '@personal-agent/storage';
import type {ContextEvidence} from '@personal-agent/context';
import {migrations} from './migrations.js';
import type {
  ContextPayloadCipherPort, ConversationEpisode, ConversationSourceBinding, SourceInvalidationReason,
  SummaryKey, SummarySegment
} from './types.js';

const digest = (value: string | Uint8Array) => createHash('sha256').update(value).digest('hex');
const identity = (parts: readonly unknown[]) => digest(JSON.stringify(parts));
const isDigest = (value: string) => /^[a-f0-9]{64}$/.test(value);
const isRef = (value: string) => /^[\w.:/@-]{1,256}$/.test(value);
const validTime = (value: number) => Number.isSafeInteger(value) && value >= 0;

function transaction<T>(db: DatabaseSync, write: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = write();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    if (db.isTransaction) db.exec('ROLLBACK');
    throw error;
  }
}

export type ConversationMemoryStore = ReturnType<typeof openConversationMemory>;

export function openConversationMemory({path, namespace, cipher}: {
  path: string; namespace: string; cipher: ContextPayloadCipherPort;
}) {
  if (!isRef(namespace) || !cipher || typeof cipher.encrypt !== 'function' || typeof cipher.decrypt !== 'function') {
    throw new TypeError('Conversation memory requires a namespace and trusted encryption');
  }
  const db = openStorage(path, migrations);
  try {
    db.exec('PRAGMA secure_delete = ON');
  } catch (error) {
    db.close();
    throw error;
  }
  const indexState = db.prepare(`SELECT source_digest, generation, active FROM context_index_state
    WHERE namespace = ? AND conversation_id = ?`);
  const readSourceState = (conversationId: string) => {
    const row = indexState.get(namespace, conversationId);
    return {
      generation: row ? row.generation as number : 0,
      sourceDigest: row?.active === 1 ? row.source_digest as string : undefined
    };
  };
  const isCurrent = (source: ConversationSourceBinding): boolean => {
    const row = indexState.get(namespace, source.conversationId);
    return row?.active === 1 && row.source_digest === source.sourceDigest && row.generation === source.generation;
  };
  const assertCurrent = (source: ConversationSourceBinding) => {
    if (!isCurrent(source)) throw new Error('Conversation memory source changed');
  };
  const isInvalidated = db.prepare(`SELECT 1 FROM context_invalidations
    WHERE namespace = ? AND conversation_id = ? AND source_digest = ?`);
  const markInvalid = db.prepare('INSERT INTO context_invalidations VALUES (?, ?, ?, ?, ?, ?)');
  const invalidate = db.prepare(`UPDATE context_index_state SET active = 0
    WHERE namespace = ? AND conversation_id = ?`);
  const updateSource = db.prepare(`INSERT INTO context_index_state VALUES (?, ?, ?, ?, ?, 1)
    ON CONFLICT (namespace, conversation_id) DO UPDATE SET source_digest = excluded.source_digest,
      generation = excluded.generation, indexed_at_ms = excluded.indexed_at_ms, active = 1`);

  async function seal(purpose: string, text: string) {
    const plaintext = Buffer.from(text);
    const plaintextDigest = digest(plaintext);
    const ciphertext = await cipher.encrypt({namespace, purpose, plaintext});
    if (!(ciphertext instanceof Uint8Array) || ciphertext.length === 0 || digest(ciphertext) === plaintextDigest) {
      throw new Error('Conversation memory encryption failed');
    }
    return {ciphertext: Buffer.from(ciphertext), digest: plaintextDigest};
  }

  async function unseal(purpose: string, ciphertext: Uint8Array, expectedDigest: string) {
    const plaintext = await cipher.decrypt({namespace, purpose, ciphertext});
    if (!(plaintext instanceof Uint8Array) || digest(plaintext) !== expectedDigest) {
      throw new Error('Conversation memory payload integrity check failed');
    }
    return new TextDecoder('utf-8', {fatal: true, ignoreBOM: true}).decode(plaintext);
  }

  function bindSource(input: {
    conversationId: string; sourceDigest: string; expectedGeneration: number; indexedAtMs: number;
  }): ConversationSourceBinding {
    const {conversationId, sourceDigest, expectedGeneration, indexedAtMs} = input;
    if (!isRef(conversationId) || !isDigest(sourceDigest) || !validTime(indexedAtMs) || !validTime(expectedGeneration)) {
      throw new TypeError('Invalid conversation memory source');
    }
    return transaction(db, () => {
      const previous = indexState.get(namespace, conversationId);
      if ((previous?.generation ?? 0) !== expectedGeneration) throw new Error('Conversation memory source changed');
      if (previous?.active === 1 && previous.source_digest === sourceDigest) {
        return {conversationId, sourceDigest, generation: expectedGeneration};
      }
      if (isInvalidated.get(namespace, conversationId, sourceDigest)) {
        throw new Error('Conversation memory source was invalidated');
      }
      if (previous?.active === 1) {
        markInvalid.run(namespace, conversationId, previous.source_digest!, expectedGeneration, 'edited', indexedAtMs);
      }
      const generation = expectedGeneration + 1;
      updateSource.run(namespace, conversationId, sourceDigest, generation, indexedAtMs);
      return {conversationId, sourceDigest, generation};
    });
  }

  function summaryId(source: ConversationSourceBinding, key: SummaryKey) {
    if (!isDigest(key.goalDigest) || !isRef(key.modelRef) || !isRef(key.policyVersion)) {
      throw new TypeError('Invalid conversation summary key');
    }
    return identity([namespace, source.conversationId, source.sourceDigest, source.generation,
      key.goalDigest, key.policyVersion, key.modelRef]);
  }

  const insertReceipt = db.prepare(`INSERT INTO context_summary_receipts VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT (receipt_id) DO NOTHING`);
  const getReceipt = db.prepare('SELECT summary_digest, segment_count FROM context_summary_receipts WHERE receipt_id = ?');
  const insertSegment = db.prepare('INSERT INTO context_summary_segments VALUES (?, ?, ?, ?, ?, ?, ?)');
  const getSegments = db.prepare('SELECT * FROM context_summary_segments WHERE receipt_id = ? ORDER BY segment_index');
  const summaryPurpose = (id: string, index: number, ...ranges: unknown[]) =>
    `summary:${id}:${identity([index, ...ranges])}`;

  async function saveDerivedSummary(source: ConversationSourceBinding, key: SummaryKey,
    segments: readonly SummarySegment[], createdAtMs: number, assertOriginal?: () => void): Promise<void> {
    source = {...source};
    key = {...key};
    assertOriginal?.();
    assertCurrent(source);
    const id = summaryId(source, key);
    if (!validTime(createdAtMs) || segments.length === 0 || segments.some(segment =>
      !isDigest(segment.rangeDigest) || !isDigest(segment.firstMessageDigest)
      || !isDigest(segment.lastMessageDigest) || !segment.content.trim())) {
      throw new TypeError('Invalid conversation summary segments');
    }
    const rows = await Promise.all(segments.map(async (segment, index) => ({
      rangeDigest: segment.rangeDigest,
      firstMessageDigest: segment.firstMessageDigest,
      lastMessageDigest: segment.lastMessageDigest,
      ...await seal(summaryPurpose(id, index, segment.rangeDigest, segment.firstMessageDigest,
        segment.lastMessageDigest), segment.content)
    })));
    const summaryDigest = identity(rows.map(row =>
      [row.rangeDigest, row.firstMessageDigest, row.lastMessageDigest, row.digest]));
    transaction(db, () => {
      assertOriginal?.();
      assertCurrent(source);
      const inserted = insertReceipt.run(id, namespace, source.conversationId, source.sourceDigest, source.generation,
        key.goalDigest, key.policyVersion, key.modelRef, summaryDigest, rows.length, createdAtMs);
      if (!inserted.changes) {
        if (getReceipt.get(id)?.summary_digest !== summaryDigest) {
          throw new Error('Conversation summary key already binds different content');
        }
        return;
      }
      rows.forEach((row, index) => insertSegment.run(id, index, row.rangeDigest, row.firstMessageDigest,
        row.lastMessageDigest, row.ciphertext, row.digest));
    });
  }

  async function readSummary(source: ConversationSourceBinding, key: SummaryKey): Promise<SummarySegment[] | undefined> {
    source = {...source};
    assertCurrent(source);
    const id = summaryId(source, key);
    const receipt = getReceipt.get(id);
    if (!receipt) return undefined;
    const rows = getSegments.all(id);
    if (receipt.segment_count !== rows.length || rows.some((row, index) => row.segment_index !== index)
      || receipt.summary_digest !== identity(rows.map(row =>
        [row.range_digest, row.first_message_digest, row.last_message_digest, row.summary_digest]))) {
      throw new Error('Conversation summary receipt integrity check failed');
    }
    const result = await Promise.all(rows.map(async (row, index) => ({
      rangeDigest: row.range_digest as string,
      firstMessageDigest: row.first_message_digest as string,
      lastMessageDigest: row.last_message_digest as string,
      content: await unseal(summaryPurpose(id, index, row.range_digest, row.first_message_digest,
        row.last_message_digest), row.summary_ciphertext as Uint8Array, row.summary_digest as string)
    })));
    assertCurrent(source);
    return result;
  }

  const insertEpisode = db.prepare(`INSERT INTO context_episode_chunks VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT (chunk_id) DO NOTHING`);
  const getEpisode = db.prepare('SELECT * FROM context_episode_chunks WHERE chunk_id = ?');
  const insertEvidence = db.prepare('INSERT INTO context_chunk_sources VALUES (?, ?, ?, ?, ?, ?)');

  async function saveEpisode(source: ConversationSourceBinding, episode: ConversationEpisode): Promise<void> {
    source = {...source};
    episode = structuredClone(episode);
    assertCurrent(source);
    if (!isRef(episode.id) || (episode.taskId !== undefined && !isRef(episode.taskId))
      || !validTime(episode.createdAtMs)
      || (episode.validUntilMs !== undefined && (!validTime(episode.validUntilMs)
        || episode.validUntilMs <= episode.createdAtMs))
      || !episode.content.trim() || !episode.evidence.length
      || episode.evidence.some(ref => ref.sourceType !== 'conversation' || !ref.sourceId.trim()
        || !isDigest(ref.sourceDigest) || (ref.sourceRevision !== undefined && !validTime(ref.sourceRevision)))) {
      throw new TypeError('Invalid conversation episode');
    }
    const id = identity([namespace, source.conversationId, source.sourceDigest, source.generation, episode.id]);
    const {ciphertext, digest: contentDigest} = await seal(`episode:${id}`, JSON.stringify(episode));
    transaction(db, () => {
      assertCurrent(source);
      const inserted = insertEpisode.run(id, namespace, source.conversationId, source.sourceDigest, source.generation,
        episode.taskId ?? null, episode.kind, episode.sensitivity, contentDigest, ciphertext,
        episode.createdAtMs, episode.validUntilMs ?? null);
      if (!inserted.changes) {
        if (getEpisode.get(id)?.content_digest !== contentDigest) {
          throw new Error('Conversation episode ID already binds different content');
        }
        return;
      }
      episode.evidence.forEach((ref, index) => insertEvidence.run(id, index, ref.sourceType, digest(ref.sourceId),
        ref.sourceRevision ?? null, ref.sourceDigest));
    });
  }

  const listEpisodes = db.prepare(`SELECT * FROM context_episode_chunks
    WHERE namespace = ? AND conversation_id = ? AND generation = ? AND source_digest = ?
      AND (task_id = ? OR ? IS NULL) AND created_at_ms <= ? AND (valid_until_ms > ? OR valid_until_ms IS NULL)
    ORDER BY created_at_ms DESC, chunk_id LIMIT ?`);
  const listEvidence = db.prepare('SELECT * FROM context_chunk_sources WHERE chunk_id = ? ORDER BY source_index');
  async function readEpisodes(source: ConversationSourceBinding, options: {
    taskId?: string; nowMs: number; limit: number;
  }): Promise<ConversationEpisode[]> {
    source = {...source};
    assertCurrent(source);
    const {taskId = null, nowMs, limit} = options;
    if (!validTime(nowMs) || !Number.isInteger(limit) || limit < 1 || limit > 100) {
      throw new TypeError('Invalid conversation episode read options');
    }
    const rows = listEpisodes.all(namespace, source.conversationId, source.generation, source.sourceDigest,
      taskId, taskId, nowMs, nowMs, limit);
    const result = await Promise.all(rows.map(async row => {
      const value: ConversationEpisode = JSON.parse(await unseal(`episode:${row.chunk_id}`,
        row.payload_ciphertext as Uint8Array, row.content_digest as string));
      const refs = listEvidence.all(row.chunk_id!);
      if (value.kind !== row.kind || value.sensitivity !== row.sensitivity || value.createdAtMs !== row.created_at_ms
        || (value.taskId ?? null) !== row.task_id || (value.validUntilMs ?? null) !== row.valid_until_ms
        || row.chunk_id !== identity([namespace, source.conversationId, source.sourceDigest, source.generation, value.id])
        || refs.length !== value.evidence.length
        || value.evidence.some((ref: ContextEvidence, index) => {
          const record = refs[index];
          return !record || record.source_index !== index || record.source_kind !== ref.sourceType
            || record.source_id_digest !== digest(ref.sourceId) || record.source_revision !== (ref.sourceRevision ?? null)
            || record.source_digest !== ref.sourceDigest;
        })) {
        throw new Error('Conversation episode integrity check failed');
      }
      return value;
    }));
    assertCurrent(source);
    return result;
  }

  return {
    reader: {isCurrent, readSourceState, readSummary, readEpisodes},
    writer: {
      bindSource, saveDerivedSummary, saveEpisode,
      invalidateSource(source: ConversationSourceBinding, reason: SourceInvalidationReason, nowMs: number): void {
        if (!validTime(nowMs)) throw new TypeError('Invalid conversation memory invalidation time');
        transaction(db, () => {
          assertCurrent(source);
          markInvalid.run(namespace, source.conversationId, source.sourceDigest, source.generation, reason, nowMs);
          invalidate.run(namespace, source.conversationId);
        });
      },
      purgeInvalidated(conversationId: string): {walCheckpointed: boolean} {
        transaction(db, () => {
          const active = indexState.get(namespace, conversationId);
          const currentGeneration = active?.active === 1 ? active.generation! : -1;
          db.prepare(`DELETE FROM context_summary_receipts
            WHERE namespace = ? AND conversation_id = ? AND generation <> ?`).run(namespace, conversationId, currentGeneration);
          db.prepare(`DELETE FROM context_episode_chunks
            WHERE namespace = ? AND conversation_id = ? AND generation <> ?`).run(namespace, conversationId, currentGeneration);
        });
        return {walCheckpointed: db.prepare('PRAGMA wal_checkpoint(TRUNCATE)').get()?.busy === 0};
      }
    },
    close: () => db.close()
  };
}
