export type ContextAudience = 'primary' | 'subagent';
export type ContextSourceKind = 'conversation' | 'task' | 'preference' | 'fact' | 'knowledge' | 'skill';
export type ContextItemKind = 'current_goal' | 'active_task' | 'constraint' | 'decision'
  | 'preference' | 'confirmed_fact' | 'episode' | 'knowledge' | 'procedure';
export type ContextSensitivity = 'public' | 'private' | 'restricted';
export type ContextConfirmation = 'user_confirmed' | 'source_verified' | 'derived' | 'unverified';

export interface ContextEvidence {
  readonly sourceType: ContextSourceKind;
  readonly sourceId: string;
  readonly sourceRevision?: number;
  readonly sourceDigest: string;
}

export interface ContextScope {
  readonly taskId: string;
  readonly conversationId: string;
  readonly audience: ContextAudience;
  readonly destination: 'local' | 'cloud';
  readonly deadline: string;
  readonly signal: AbortSignal;
}

export interface ContextQuery {
  readonly goal: string;
  readonly currentUserMessage: string;
  readonly intentTags?: readonly string[];
  readonly scope: ContextScope;
}

export interface ContextCandidate {
  readonly id: string;
  readonly kind: ContextItemKind;
  readonly sourceKind: ContextSourceKind;
  readonly content: string;
  readonly confirmation: ContextConfirmation;
  readonly sensitivity: ContextSensitivity;
  readonly relevanceScore: number;
  readonly importanceScore: number;
  readonly createdAt: string;
  readonly validUntil?: string;
  /** A source-defined identity for assertions that cannot both be current. */
  readonly conflictKey?: string;
  readonly evidence: readonly ContextEvidence[];
  readonly treatment: 'untrusted_data';
}
