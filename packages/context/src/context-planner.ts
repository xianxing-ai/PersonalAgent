import {contextBudgetManager} from './budget-manager.js';
import type {ContextBudgetPlan, ContextMeasurement, ModelContextProfile} from './budget-manager.js';
import {assembleContext} from './context-assembler.js';
import {rankContext} from './context-ranker.js';
import type {ContextCandidate, ContextScope} from './types.js';

export interface ContextPlan {
  readonly selected: readonly ContextCandidate[];
  readonly omitted: readonly {
    readonly id: string;
    readonly reason: 'expired' | 'scope' | 'duplicate' | 'conflict' | 'budget';
  }[];
  readonly conflicts: readonly {readonly candidateIds: readonly string[]; readonly reason: 'conflicting_sources'}[];
  readonly budgetPlan: ContextBudgetPlan;
  readonly context: string;
}

export function planContext(input: {
  readonly candidates: readonly ContextCandidate[];
  /** Required IDs come from the trusted task, user input and policy, independently of candidate content. */
  readonly requiredIds: readonly string[];
  readonly scope: Pick<ContextScope, 'audience' | 'destination'>;
  readonly now: number;
  readonly profile: ModelContextProfile;
  /** Measures the complete request with the given context and all fixed fields. */
  readonly measure: (context: string) => ContextMeasurement;
  /** Independent limits such as transport characters and bytes. */
  readonly fitsTransport?: (context: string) => boolean;
}): ContextPlan {
  if (!Number.isFinite(input.now)) throw new TypeError('Invalid context planning time');
  const omitted: ContextPlan['omitted'][number][] = [];
  const conflicts: ContextPlan['conflicts'][number][] = [];
  const required = new Set(input.requiredIds);
  const seen = new Set<string>();
  const eligible = input.candidates.filter(candidate => {
    if (seen.has(candidate.id) || !candidate.id || !candidate.content.trim()
      || candidate.treatment !== 'untrusted_data' || candidate.evidence.length === 0
      || !Number.isFinite(candidate.relevanceScore) || !Number.isFinite(candidate.importanceScore)
      || !Number.isFinite(Date.parse(candidate.createdAt))
      || candidate.evidence.some(ref => !ref.sourceId || !/^[a-f0-9]{64}$/.test(ref.sourceDigest)
        || (ref.sourceRevision !== undefined && (!Number.isSafeInteger(ref.sourceRevision) || ref.sourceRevision < 0)))) {
      throw new TypeError('Invalid context candidate');
    }
    seen.add(candidate.id);
    if (candidate.sensitivity !== 'public' && (candidate.sensitivity !== 'private'
      || input.scope.destination !== 'local' || input.scope.audience !== 'primary')) {
      omitted.push({id: candidate.id, reason: 'scope'});
      return false;
    }
    if (candidate.validUntil !== undefined && !(Date.parse(candidate.validUntil) > input.now)) {
      omitted.push({id: candidate.id, reason: 'expired'});
      return false;
    }
    return true;
  });
  const groups = new Map<string, ContextCandidate[]>();
  for (const candidate of eligible) {
    if (candidate.conflictKey === undefined) continue;
    const group = groups.get(candidate.conflictKey) ?? [];
    group.push(candidate);
    groups.set(candidate.conflictKey, group);
  }
  const conflicting = new Set<string>();
  for (const group of groups.values()) {
    if (new Set(group.map(candidate => candidate.content)).size < 2) continue;
    const candidateIds = group.map(candidate => candidate.id).sort();
    conflicts.push({candidateIds, reason: 'conflicting_sources'});
    for (const id of candidateIds) conflicting.add(id);
  }
  const ranked = rankContext(eligible.filter(({id}) => {
    if (!conflicting.has(id)) return true;
    omitted.push({id, reason: 'conflict'});
    return false;
  }));
  const selected = ranked.filter(candidate => required.has(candidate.id));
  if (selected.length !== required.size) throw new RangeError('Required context is unavailable');

  let context = assembleContext(selected);
  if (input.fitsTransport && !input.fitsTransport(context)) {
    throw new RangeError('Fixed request exceeds transport limits');
  }
  const budgetPlan = contextBudgetManager.plan(input.profile, input.measure(context));
  const contentKey = (candidate: ContextCandidate) => JSON.stringify([candidate.kind, candidate.content]);
  const selectedContent = new Set(selected.map(contentKey));
  for (const candidate of ranked) {
    if (required.has(candidate.id)) continue;
    const key = contentKey(candidate);
    if (selectedContent.has(key)) {
      omitted.push({id: candidate.id, reason: 'duplicate'});
      continue;
    }
    const nextContext = assembleContext([...selected, candidate]);
    if ((input.fitsTransport && !input.fitsTransport(nextContext))
      || !contextBudgetManager.fits(budgetPlan, input.measure(nextContext))) {
      omitted.push({id: candidate.id, reason: 'budget'});
      continue;
    }
    selected.push(candidate);
    selectedContent.add(key);
    context = nextContext;
  }
  return {selected, omitted, conflicts, context, budgetPlan};
}
