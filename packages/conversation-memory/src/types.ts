import type {ContextEvidence, ContextSensitivity} from '@personal-agent/context';

export interface ContextPayloadCipherPort {
  encrypt(input: {namespace: string; purpose: string; plaintext: Uint8Array}): Promise<Uint8Array>;
  decrypt(input: {namespace: string; purpose: string; ciphertext: Uint8Array}): Promise<Uint8Array>;
}

export interface ConversationSourceBinding {
  readonly conversationId: string;
  readonly sourceDigest: string;
  readonly generation: number;
}

export type SourceInvalidationReason = 'edited' | 'withdrawn' | 'deleted' | 'permission_changed';

export interface SummaryKey {
  readonly goalDigest: string;
  readonly policyVersion: string;
  readonly modelRef: string;
}

export interface SummarySegment {
  readonly rangeDigest: string;
  readonly firstMessageDigest: string;
  readonly lastMessageDigest: string;
  readonly content: string;
}

export interface ConversationEpisode {
  readonly id: string;
  readonly taskId?: string;
  readonly kind: 'discussion' | 'decision' | 'correction' | 'task_progress';
  readonly sensitivity: ContextSensitivity;
  readonly createdAtMs: number;
  readonly validUntilMs?: number;
  readonly content: string;
  readonly evidence: readonly ContextEvidence[];
}
