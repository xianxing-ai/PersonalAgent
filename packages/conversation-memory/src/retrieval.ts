import type {ContextScope} from '@personal-agent/context';
import type {ConversationEpisode,ConversationSourceBinding} from './types.js';

export interface ContextEmbeddingPort {
  readonly locality: 'local';
  /** Includes the model version and embedding configuration. */
  readonly modelRef: string;
  embed(input: {texts: readonly string[]; deadline: string; signal: AbortSignal}): Promise<readonly (readonly number[])[]>;
}

interface EpisodeEmbedding {
  readonly modelRef: string;
  readonly vector: readonly number[];
}

export interface EpisodeSearchDocument {
  readonly source: ConversationSourceBinding;
  readonly episode: ConversationEpisode;
  readonly embedding?: EpisodeEmbedding;
}

export interface EpisodeSearchQuery {
  readonly text: string;
  readonly conversationId?: string;
  readonly taskId?: string;
  readonly createdAfterMs?: number;
  readonly limit: number;
  readonly scope: Pick<ContextScope, 'audience' | 'destination' | 'deadline' | 'signal'>;
}

export interface EpisodeSearchHit {
  readonly source: ConversationSourceBinding;
  readonly episode: ConversationEpisode;
  readonly score: number;
}

const segmenter = new Intl.Segmenter('zh', {granularity: 'word'});
function tokenize(text: string): string[] {
  return [...segmenter.segment(text.normalize('NFKC').toLowerCase())]
    .flatMap(token => token.isWordLike ? [token.segment] : []);
}

function normalizeVector(vector: unknown): number[] | undefined {
  if (!Array.isArray(vector) || !vector.length || !Array.from(vector).every(Number.isFinite)) return undefined;
  const length = Math.sqrt(vector.reduce((sum, value) => sum + value * value, 0));
  return Number.isFinite(length) && length > 0 ? vector.map(value => value / length) : undefined;
}

const EMBEDDING_WAIT_MS = 150;

interface Entry extends EpisodeSearchDocument {
  readonly terms: ReadonlyMap<string, number>;
  readonly length: number;
}

/** Derived postings and documents exist only in the trusted process. */
export class ConversationEpisodeIndex {
  readonly #entries = new Map<string, Entry>();
  readonly #postings = new Map<string, Map<string, number>>();
  #length = 0;
  #embeddingPending = false;

  constructor(private readonly options: {
    /** Must re-read the authoritative source generation and message references synchronously. */
    isCurrent: (source: ConversationSourceBinding, episode: ConversationEpisode) => boolean;
    embedding?: ContextEmbeddingPort;
    now?: () => number;
  }) {
    if (options.embedding && (options.embedding.locality !== 'local' || !options.embedding.modelRef.trim())) {
      throw new TypeError('Conversation embeddings require a versioned local port');
    }
  }

  upsert(document: EpisodeSearchDocument): void {
    const {source, episode, embedding} = structuredClone(document);
    if (!episode.content.trim() || !episode.evidence.length || !Number.isSafeInteger(source.generation) || source.generation < 1
      || !/^[a-f0-9]{64}$/.test(source.sourceDigest) || !source.conversationId || !episode.id) {
      throw new TypeError('Invalid conversation search document');
    }
    if (this.options.isCurrent(source, episode) !== true) throw new Error('Conversation search source changed');
    const vector = embedding && normalizeVector(embedding.vector);
    if (embedding && (!embedding.modelRef.trim() || !vector)) throw new TypeError('Invalid conversation embedding');
    this.remove(source.conversationId, episode.id);
    const id = JSON.stringify([source.conversationId, episode.id]);
    const words = tokenize(episode.content);
    const terms = new Map<string, number>();
    for (const word of words) terms.set(word, (terms.get(word) ?? 0) + 1);
    const entry: Entry = {source, episode, terms, length: words.length,
      ...(embedding && vector ? {embedding: {modelRef: embedding.modelRef, vector}} : {})};
    this.#entries.set(id, entry);
    this.#length += entry.length;
    for (const [word, frequency] of entry.terms) {
      const posting = this.#postings.get(word) ?? new Map();
      posting.set(id, frequency);
      this.#postings.set(word, posting);
    }
  }

  remove(conversationId: string, episodeId: string): void {
    const id = JSON.stringify([conversationId, episodeId]);
    const entry = this.#entries.get(id);
    if (!entry) return;
    this.#entries.delete(id);
    this.#length -= entry.length;
    for (const word of entry.terms.keys()) {
      const posting = this.#postings.get(word)!;
      posting.delete(id);
      if (!posting.size) this.#postings.delete(word);
    }
  }

  *candidates(query: Omit<EpisodeSearchQuery, 'limit'>): Generator<EpisodeSearchHit> {
    yield* this.#rankedCandidates(query);
  }

  #checkScope(scope: EpisodeSearchQuery['scope']): void {
    scope.signal.throwIfAborted();
    if (!((this.options.now ?? Date.now)() < Date.parse(scope.deadline))) {
      throw new Error('Conversation search deadline expired');
    }
  }

  async #queryEmbedding(query: EpisodeSearchQuery): Promise<EpisodeEmbedding | undefined> {
    const port = this.options.embedding;
    if (query.scope.audience !== 'primary' || query.scope.destination !== 'local'
      || port?.locality !== 'local' || !query.text.trim() || this.#embeddingPending) return undefined;
    const now = this.options.now ?? Date.now;
    const modelRef = port.modelRef;
    const started = now();
    const deadline = Math.min(started + EMBEDDING_WAIT_MS, Date.parse(query.scope.deadline));
    const waitMs = deadline - started;
    const controller = new AbortController();
    const signal = AbortSignal.any([query.scope.signal, controller.signal]);
    let onStop!: () => void;
    const stopped = new Promise<undefined>(resolve => {
      onStop = () => resolve(undefined);
      signal.addEventListener('abort', onStop, {once: true});
    });
    const timer = setTimeout(() => controller.abort(), waitMs);
    this.#embeddingPending = true;
    // Keep the slot occupied until the actual provider settles, even after the caller stops waiting.
    const pending = Promise.resolve().then(() => {
      signal.throwIfAborted();
      return port.embed({texts: [query.text], deadline: new Date(deadline).toISOString(), signal});
    }).catch(() => undefined).finally(() => { this.#embeddingPending = false; });
    try {
      const result = await Promise.race([pending, stopped]);
      this.#checkScope(query.scope);
      const vector = result?.length === 1 && normalizeVector(result[0]);
      return vector && port.modelRef === modelRef && port.locality === 'local' ? {modelRef, vector} : undefined;
    } finally {
      clearTimeout(timer);
      signal.removeEventListener('abort', onStop);
    }
  }

  *#rankedCandidates(query: Omit<EpisodeSearchQuery, 'limit'>, embedding?: EpisodeEmbedding): Generator<EpisodeSearchHit> {
    const now = this.options.now ?? Date.now;
    this.#checkScope(query.scope);
    if (query.scope.audience !== 'primary') return;
    const scores = new Map<string, number>();
    const average = this.#length / Math.max(1, this.#entries.size) || 1;
    for (const word of new Set(tokenize(query.text))) {
      const posting = this.#postings.get(word);
      if (!posting) continue;
      const idf = Math.log1p((this.#entries.size - posting.size + 0.5) / (posting.size + 0.5));
      for (const [id, tf] of posting) {
        const length = this.#entries.get(id)!.length;
        const bm25 = idf * tf * 2.2 / (tf + 1.2 * (0.25 + 0.75 * length / average));
        scores.set(id, (scores.get(id) ?? 0) + bm25);
      }
    }
    const timestamp = now();
    const entries = embedding ? this.#entries.keys() : scores.keys();
    const ranked = [];
    let hasSemanticMatch = false;
    for (const id of entries) {
      this.#checkScope(query.scope);
      const {source, episode, embedding: stored} = this.#entries.get(id)!;
      if ((query.conversationId !== undefined && query.conversationId !== source.conversationId)
        || (query.taskId !== undefined && episode.taskId !== query.taskId)
        || (episode.createdAtMs > timestamp || episode.createdAtMs < (query.createdAfterMs ?? 0))
        || (episode.validUntilMs !== undefined && episode.validUntilMs <= timestamp)
        || (episode.sensitivity !== 'public' && !(episode.sensitivity === 'private' && query.scope.destination === 'local'))) continue;
      const lexical = scores.get(id) ?? 0;
      const semantic = embedding && stored?.modelRef === embedding.modelRef && stored.vector.length === embedding.vector.length
        ? Math.max(0, stored.vector.reduce((sum, component, i) => sum + component * embedding.vector[i]!, 0)) : 0;
      if (!lexical && !semantic) continue;
      if (semantic > 0) hasSemanticMatch = true;
      ranked.push({id, source, episode, score: lexical, semantic});
    }
    if (hasSemanticMatch) for (const hit of ranked) {
      hit.score = 0.5 * hit.score / (1 + hit.score) + 0.5 * hit.semantic;
    }
    ranked.sort((a, b) => b.score - a.score || (a.id < b.id ? -1 : Number(a.id > b.id)));
    for (const {source, episode, score} of ranked) {
      this.#checkScope(query.scope);
      if (this.options.isCurrent(structuredClone(source), structuredClone(episode)) !== true) continue;
      yield structuredClone({source, episode, score});
    }
  }

  async search(query: EpisodeSearchQuery): Promise<EpisodeSearchHit[]> {
    if (!Number.isSafeInteger(query.limit) || query.limit < 1 || query.limit > 100) {
      throw new TypeError('Invalid conversation search limit');
    }
    this.#checkScope(query.scope);
    const embedding = this.options.embedding ? await this.#queryEmbedding(query) : undefined;
    const hits: EpisodeSearchHit[] = [];
    const seen = new Set<string>();
    for (const hit of this.#rankedCandidates(query, embedding)) {
      const key = JSON.stringify([hit.episode.kind, hit.episode.content]);
      if (seen.has(key)) continue;
      seen.add(key);
      hits.push(hit);
      if (hits.length === query.limit) break;
    }
    return hits;
  }
}
