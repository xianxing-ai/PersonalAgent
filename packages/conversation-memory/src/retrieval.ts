import type {ContextScope} from '@personal-agent/context';
import type {ConversationEpisode,ConversationSourceBinding} from './types.js';

export interface EpisodeSearchDocument {
  readonly source: ConversationSourceBinding;
  readonly episode: ConversationEpisode;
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

interface Entry extends EpisodeSearchDocument {
  readonly terms: ReadonlyMap<string, number>;
  readonly length: number;
}

/** Derived postings and documents exist only in the trusted process. */
export class ConversationEpisodeIndex {
  readonly #entries = new Map<string, Entry>();
  readonly #postings = new Map<string, Map<string, number>>();
  #length = 0;

  constructor(private readonly options: {
    /** Must re-read the authoritative source generation and message references synchronously. */
    isCurrent: (source: ConversationSourceBinding, episode: ConversationEpisode) => boolean;
    now?: () => number;
  }) {}

  upsert(document: EpisodeSearchDocument): void {
    const {source, episode} = structuredClone(document);
    if (!episode.content.trim() || !episode.evidence.length || !Number.isSafeInteger(source.generation) || source.generation < 1
      || !/^[a-f0-9]{64}$/.test(source.sourceDigest) || !source.conversationId || !episode.id) {
      throw new TypeError('Invalid conversation search document');
    }
    if (this.options.isCurrent(source, episode) !== true) throw new Error('Conversation search source changed');
    this.remove(source.conversationId, episode.id);
    const id = JSON.stringify([source.conversationId, episode.id]);
    const words = tokenize(episode.content);
    const terms = new Map<string, number>();
    for (const word of words) terms.set(word, (terms.get(word) ?? 0) + 1);
    const entry: Entry = {source, episode, terms, length: words.length};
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
    const now = this.options.now ?? Date.now;
    const check = () => {
      query.scope.signal.throwIfAborted();
      if (!(now() < Date.parse(query.scope.deadline))) throw new Error('Conversation search deadline expired');
    };
    check();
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
    const ranked = [...scores].flatMap(([id, score]) => {
      const {source, episode} = this.#entries.get(id)!;
      if ((query.conversationId !== undefined && query.conversationId !== source.conversationId)
        || (query.taskId !== undefined && episode.taskId !== query.taskId)
        || (episode.createdAtMs > timestamp || episode.createdAtMs < (query.createdAfterMs ?? 0))
        || (episode.validUntilMs !== undefined && episode.validUntilMs <= timestamp)
        || (episode.sensitivity !== 'public' && !(episode.sensitivity === 'private' && query.scope.destination === 'local'))) return [];
      return [{id, source, episode, score}];
    }).sort((a, b) => b.score - a.score || (a.id < b.id ? -1 : Number(a.id > b.id)));
    for (const {source, episode, score} of ranked) {
      check();
      if (this.options.isCurrent(structuredClone(source), structuredClone(episode)) !== true) continue;
      yield structuredClone({source, episode, score});
    }
  }

  async search(query: EpisodeSearchQuery): Promise<EpisodeSearchHit[]> {
    if (!Number.isSafeInteger(query.limit) || query.limit < 1 || query.limit > 100) {
      throw new TypeError('Invalid conversation search limit');
    }
    const hits: EpisodeSearchHit[] = [];
    const seen = new Set<string>();
    for (const hit of this.candidates(query)) {
      const key = JSON.stringify([hit.episode.kind, hit.episode.content]);
      if (seen.has(key)) continue;
      seen.add(key);
      hits.push(hit);
      if (hits.length === query.limit) break;
    }
    return hits;
  }
}
