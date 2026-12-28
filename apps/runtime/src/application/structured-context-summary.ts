import {createHash} from 'node:crypto';
import {Ajv} from 'ajv';
import {ProtocolError} from '@personal-agent/contracts';
import type {CompactableContextMessage as Source} from './context-compaction.js';

const sections = ['constraints', 'decisions', 'facts', 'corrections', 'pendingTasks', 'openQuestions'] as const;
type Section = typeof sections[number];
interface ExtractedClaim {section: Section; messageIndex: number; quote: string}
interface SummaryOrder {goalClaim: number | null; order: number[]}
interface SummaryEvidence {
  sourceType: 'conversation';
  sourceId: string;
  sourceDigest: string;
}
export interface SummaryClaim {
  content: string;
  speaker: Source['role'];
  status: 'user_stated' | 'assistant_claim';
  evidence: [SummaryEvidence];
}
export type StructuredConversationSummary = {schemaVersion: 2; goal: string} & Record<Section, SummaryClaim[]>;

const object = (properties: Record<string, object>) => ({
  type: 'object', properties, additionalProperties: false, required: Object.keys(properties)
});
const index = {type: 'integer', minimum: 0};
const quote = {type: 'string', minLength: 1, maxLength: 1024};
const digest = {type: 'string', pattern: '^[a-f0-9]{64}$'};
const ajv = new Ajv();
const validExtraction = ajv.compile<ExtractedClaim[]>({
  type: 'array', maxItems: 48, uniqueItems: true,
  items: object({section: {enum: sections}, messageIndex: index, quote})
});
const validOrder = ajv.compile<SummaryOrder>(object({
  goalClaim: {anyOf: [index, {type: 'null'}]},
  order: {type: 'array', maxItems: 48, uniqueItems: true, items: index}
}));
const claimList = {
  type: 'array', maxItems: 48,
  items: object({
    content: quote, speaker: {enum: ['user', 'assistant']}, status: {enum: ['user_stated', 'assistant_claim']},
    evidence: {type: 'array', minItems: 1, maxItems: 1, items: object({
      sourceType: {const: 'conversation'}, sourceId: digest, sourceDigest: digest
    })}
  })
};
const validSummary = ajv.compile<StructuredConversationSummary>(object({
  schemaVersion: {const: 2}, goal: {type: 'string', maxLength: 1024},
  ...Object.fromEntries(sections.map(section => [section, claimList]))
}));

function invalid(): never {
  throw new ProtocolError('INVALID_ARGUMENT', 'Structured conversation summary failed schema or source validation');
}

function parse(text: string): unknown {
  try { return JSON.parse(text); } catch { return invalid(); }
}

const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const evidenceFor = (source: Source): SummaryEvidence => ({
  sourceType: 'conversation', sourceId: hash([source.id, source.taskId ?? null]), sourceDigest: hash(source)
});
const statusFor = (source: Source) => source.role === 'user' ? 'user_stated' : 'assistant_claim';

export function readContextExtraction(text: string, messages: readonly Source[]): ExtractedClaim[] {
  const value = parse(text);
  if (!validExtraction(value) || value.some(claim => !claim.quote.trim()
    || !messages[claim.messageIndex]?.content.includes(claim.quote))) invalid();
  return value;
}

export function buildStructuredSummary(orderText: string, extracted: readonly ExtractedClaim[],
  messages: readonly Source[]): StructuredConversationSummary {
  const value = parse(orderText);
  if (!validOrder(value) || value.order.length !== extracted.length
    || value.order.some(index => index >= extracted.length)) invalid();
  const goal = value.goalClaim === null ? undefined : extracted[value.goalClaim];
  if (value.goalClaim !== null && (!goal || messages[goal.messageIndex]?.role !== 'user')) invalid();
  const result: StructuredConversationSummary = {
    schemaVersion: 2, goal: goal?.quote ?? '',
    constraints: [], decisions: [], facts: [], corrections: [], pendingTasks: [], openQuestions: []
  };
  for (const id of value.order) {
    const claim = extracted[id]!;
    const source = messages[claim.messageIndex]!;
    result[claim.section].push({
      content: claim.quote, speaker: source.role, status: statusFor(source), evidence: [evidenceFor(source)]
    });
  }
  return result;
}

export function validateStructuredSummary(text: string, messages: readonly Source[]): void {
  const value = parse(text);
  if (!validSummary(value)) invalid();
  const sources = new Map(messages.map(source => [evidenceFor(source).sourceId, source]));
  const claims = sections.flatMap(section => value[section]);
  if (claims.length > 48 || claims.some(claim => {
    const ref = claim.evidence[0];
    const source = sources.get(ref.sourceId);
    return !source || ref.sourceDigest !== evidenceFor(source).sourceDigest || source.role !== claim.speaker
      || statusFor(source) !== claim.status || !claim.content.trim() || !source.content.includes(claim.content);
  }) || (value.goal && !claims.some(claim => claim.speaker === 'user' && claim.content === value.goal))) invalid();
}
