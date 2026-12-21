import type {Migration} from '@personal-agent/storage';

export const migrations: readonly Migration[] = [{version: 1, sql: `
  CREATE TABLE context_index_state (
    namespace TEXT NOT NULL,
    conversation_id TEXT NOT NULL,
    source_digest TEXT NOT NULL,
    generation INTEGER NOT NULL CHECK (generation > 0),
    indexed_at_ms INTEGER NOT NULL,
    active INTEGER NOT NULL CHECK (active IN (0, 1)),
    PRIMARY KEY (namespace, conversation_id)
  ) STRICT;

  CREATE TABLE context_invalidations (
    namespace TEXT NOT NULL,
    conversation_id TEXT NOT NULL,
    source_digest TEXT NOT NULL,
    generation INTEGER NOT NULL,
    reason TEXT NOT NULL CHECK (reason IN ('edited', 'withdrawn', 'deleted', 'permission_changed')),
    created_at_ms INTEGER NOT NULL,
    PRIMARY KEY (namespace, conversation_id, source_digest)
  ) STRICT;

  CREATE TABLE context_summary_receipts (
    receipt_id TEXT PRIMARY KEY,
    namespace TEXT NOT NULL,
    conversation_id TEXT NOT NULL,
    source_digest TEXT NOT NULL,
    generation INTEGER NOT NULL,
    goal_digest TEXT NOT NULL,
    policy_version TEXT NOT NULL,
    model_ref TEXT NOT NULL,
    summary_digest TEXT NOT NULL,
    segment_count INTEGER NOT NULL CHECK (segment_count > 0),
    created_at_ms INTEGER NOT NULL,
    FOREIGN KEY (namespace, conversation_id) REFERENCES context_index_state (namespace, conversation_id)
  ) STRICT;

  CREATE TABLE context_summary_segments (
    receipt_id TEXT NOT NULL REFERENCES context_summary_receipts ON DELETE CASCADE,
    segment_index INTEGER NOT NULL,
    range_digest TEXT NOT NULL,
    first_message_digest TEXT NOT NULL,
    last_message_digest TEXT NOT NULL,
    summary_ciphertext BLOB NOT NULL,
    summary_digest TEXT NOT NULL,
    PRIMARY KEY (receipt_id, segment_index)
  ) STRICT;

  CREATE TABLE context_episode_chunks (
    chunk_id TEXT PRIMARY KEY,
    namespace TEXT NOT NULL,
    conversation_id TEXT NOT NULL,
    source_digest TEXT NOT NULL,
    generation INTEGER NOT NULL,
    task_id TEXT,
    kind TEXT NOT NULL CHECK (kind IN ('discussion', 'decision', 'correction', 'task_progress')),
    sensitivity TEXT NOT NULL CHECK (sensitivity IN ('public', 'private', 'restricted')),
    content_digest TEXT NOT NULL,
    payload_ciphertext BLOB NOT NULL,
    created_at_ms INTEGER NOT NULL,
    valid_until_ms INTEGER,
    FOREIGN KEY (namespace, conversation_id) REFERENCES context_index_state (namespace, conversation_id)
  ) STRICT;

  CREATE INDEX context_episode_scope ON context_episode_chunks (namespace, conversation_id, generation, created_at_ms);

  CREATE TABLE context_chunk_sources (
    chunk_id TEXT NOT NULL REFERENCES context_episode_chunks ON DELETE CASCADE,
    source_index INTEGER NOT NULL,
    source_kind TEXT NOT NULL,
    source_id_digest TEXT NOT NULL,
    source_revision INTEGER,
    source_digest TEXT NOT NULL,
    PRIMARY KEY (chunk_id, source_index)
  ) STRICT;
`}];
