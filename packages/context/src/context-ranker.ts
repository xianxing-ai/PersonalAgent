import type {ContextCandidate, ContextItemKind} from './types.js';

const priority: Readonly<Record<ContextItemKind, number>> = {
  current_goal: 0,
  active_task: 0,
  constraint: 0,
  decision: 1,
  preference: 1,
  confirmed_fact: 1,
  episode: 2,
  knowledge: 2,
  procedure: 3
};

export function rankContext(candidates: readonly ContextCandidate[]): ContextCandidate[] {
  return [...candidates].sort((a, b) => priority[a.kind] - priority[b.kind]
    || b.relevanceScore - a.relevanceScore
    || b.importanceScore - a.importanceScore
    || Date.parse(b.createdAt) - Date.parse(a.createdAt)
    || (a.id < b.id ? -1 : Number(a.id > b.id)));
}
