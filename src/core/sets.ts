import type { Plan, SessionItem } from '../shared/types.ts';

/** The nearest earlier (-1) or later (1) set that still has a question put aside by a swap. */
export function nearbySet(plan: Plan, items: Pick<SessionItem, 'id' | 'outcome'>[], step: -1 | 1): number | null {
  const aside = new Set(items.filter((i) => i.outcome === 'returned').map((i) => i.id));
  for (let k = plan.at + step; k >= 0 && k < plan.sets.length; k += step) if (plan.sets[k]!.some((id) => aside.has(id))) return k;
  return null;
}
