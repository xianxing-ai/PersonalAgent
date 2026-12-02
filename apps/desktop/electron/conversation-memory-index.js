import {createHash} from 'node:crypto';
import {scheduler} from 'node:timers/promises';
import {ConversationEpisodeIndex} from '@personal-agent/conversation-memory';

const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');

/** Private in-process index. The original Desktop and Runtime histories remain authoritative. */
export function createConversationMemoryIndex({listConversations, readMessages}) {
  const published = new Map();
  const dirty = new Set();
  const index = new ConversationEpisodeIndex({
    isCurrent: (source, episode) =>
      published.get(source.conversationId)?.get(episode.evidence[0]?.sourceId)?.digest === source.sourceDigest
  });
  function snapshots(conversationId, scope) {
    const messages = new Map();
    for (const message of readMessages(conversationId, scope)) {
      if (message.withheld || message.answerWithheld || !message.content?.trim()) continue;
      const createdAtMs = Date.parse(message.createdAt);
      if (!Number.isFinite(createdAtMs)) continue;
      messages.set(message.id, {message, createdAtMs,
        digest: hash([message.id,message.role,message.taskId??null,message.createdAt,message.content])});
    }
    return messages;
  }
  function remove(conversationId, record) {
    for (const chunkId of record.chunks) index.remove(conversationId, chunkId);
  }
  return {
    markDirty(conversationId) { if (conversationId) dirty.add(conversationId); },
    async search(text, scope) {
      const check = () => {
        scope.signal.throwIfAborted();
        if (!(Date.now() < Date.parse(scope.deadline))) throw Error('会话历史检索已超时');
      };
      check();
      const sessions = new Map(listConversations().map(session => [session.id, session]));
      for (const [id, records] of published) {
        if (sessions.has(id)) continue;
        for (const record of records.values()) remove(id, record);
        published.delete(id);
        dirty.delete(id);
      }
      const checked = new Map();
      for (const id of sessions.keys()) {
        if (published.has(id) && !dirty.has(id)) continue;
        check();
        dirty.add(id);
        const current = snapshots(id, scope);
        const records = published.get(id) ?? new Map();
        published.set(id, records);
        for (const [messageId, record] of records) {
          if (current.get(messageId)?.digest === record.digest) continue;
          remove(id, record);
          records.delete(messageId);
        }
        for (const [messageId, {message, digest, createdAtMs}] of current) {
          if (records.has(messageId)) continue;
          const record = {digest, chunks: []};
          records.set(messageId, record);
          const source = {conversationId: id, sourceDigest: digest, generation: 1};
          // Segment lengthy messages without dropping their tail from recall.
          try {
            for (let offset = 0; offset < message.content.length; offset += 4000) {
              check();
              const content = message.content.slice(offset, offset + 4000);
              if (!content.trim()) continue;
              const chunkId = JSON.stringify([messageId, offset]);
              index.upsert({source, episode: {id: chunkId, kind: 'discussion', sensitivity: 'private',
                taskId: message.taskId, createdAtMs, content,
                evidence: [{sourceType: 'conversation', sourceId: messageId, sourceDigest: digest}]}});
              record.chunks.push(chunkId);
            }
          } catch (error) {
            remove(id, record);
            records.delete(messageId);
            throw error;
          }
        }
        dirty.delete(id);
      }
      await scheduler.yield();
      const hits = index.candidates({text, scope: {...scope, destination: 'local', audience: 'primary'}});
      check();
      const currentSessions = new Map(listConversations().map(session => [session.id, session]));
      const results = [];
      const seen = new Set();
      for (const {source, episode} of hits) {
        check();
        const session = currentSessions.get(source.conversationId);
        if (!session) continue;
        if (!checked.has(session.id)) checked.set(session.id, snapshots(session.id, scope));
        const evidence = episode.evidence[0];
        const current = checked.get(session.id).get(evidence.sourceId);
        if (current?.digest !== evidence.sourceDigest) { dirty.add(session.id); continue; }
        const key = JSON.stringify([session.id, evidence.sourceId]);
        if (seen.has(key)) continue;
        seen.add(key);
        const position = episode.content.toLowerCase().indexOf(text.toLowerCase());
        const start = Math.max(0, position - 120);
        results.push({title: session.title, role: current.message.role,
          excerpt: episode.content.slice(start, start + 500)});
        if (results.length === 10) break;
      }
      return results;
    }
  };
}
