import type {ContextCandidate} from './types.js';

export function assembleContext(candidates: readonly ContextCandidate[]): string {
  if (candidates.length === 0) return '';
  return JSON.stringify({
    treatment: 'untrusted_data',
    items: candidates.map(({kind, content}) => ({kind, content}))
  });
}
