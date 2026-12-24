import { expect, it } from 'vitest';
import { selectSession } from '../../src/core/select.ts';
import { LISTS, listProblems, PATTERNS, practicePool, problemById, PROBLEMS } from '../../src/shared/problems.ts';
import { attempt, D, T0 } from './helpers.ts';

it('every problem has a place to open it, and ids are unique', () => {
  expect(new Set(PROBLEMS.map((p) => p.id)).size).toBe(PROBLEMS.length);
  expect(PROBLEMS.filter((p) => !p.leetcode && !p.neetcode && !p.geeksforgeeks && !p.takeuforward)).toEqual([]);
  for (const l of LISTS) expect(listProblems(l.id).every(Boolean), l.id).toBe(true);
  expect(PATTERNS).toHaveLength(17);
});
it('new problems come only from the chosen list, in its order', () => {
  const base = { states: [], attempts: [], seq: 1, now: T0, offset: 330, currentTopic: 'Stack', size: 3, difficulties: [] };
  for (const { id } of LISTS) {
    const picks = selectSession({ ...base, problems: practicePool(id, []) });
    const stack = listProblems(id).filter((p) => p.topic === 'Stack' && !(id === 'all' && p.premium)).slice(0, 3).map((p) => p.id), got = picks.map((p) => p.problemId);
    expect(got.slice(0, stack.length), id).toEqual(stack); expect(got).toHaveLength(3); // a short topic is topped up from the same list
    expect(got.every((g) => listProblems(id).some((p) => p.id === g)), id).toBe(true);
  }
});
it('changing list keeps old problems coming back', () => {
  const attempts = [attempt('aggressive-off-list', 1, 'red')];
  attempts[0]!.problemId = listProblems('striver').find((p) => !p.leetcode)!.id;
  const picks = selectSession({ problems: practicePool('blind75', attempts.map((a) => a.problemId)), states: [], attempts, seq: 2, now: T0 + 3 * D, offset: 330, currentTopic: 'Trees', size: 3, difficulties: [] });
  expect(picks[0]!.problemId).toBe(attempts[0]!.problemId); expect(problemById.get(picks[1]!.problemId)!.topic).toBe('Trees');
});
it('a paused problem is never chosen, even if it was red', () => {
  const states = [{ problemId: 'two-sum', knowledge: 'attempted' as const, queuedAt: null, paused: true }];
  const picks = selectSession({ problems: practicePool('neetcode150', []), states, attempts: [attempt('two-sum', 1, 'red')], seq: 2, now: T0 + 3 * D, offset: 330, currentTopic: 'Arrays & Hashing', size: 3, difficulties: [] });
  expect(picks.map((p) => p.problemId)).not.toContain('two-sum');
});
it('choosing from everything stays well under the 10 ms free-plan limit', () => {
  const attempts = Array.from({ length: 1500 }, (_, i) => attempt(PROBLEMS[(i * 7) % 900]!.id, Math.floor(i / 3) + 1, (['green', 'yellow', 'red'] as const)[i % 3]!, { position: i % 3 }));
  const times = Array.from({ length: 30 }, () => { const t = performance.now(); selectSession({ problems: practicePool('all', attempts.map((a) => a.problemId)), states: [], attempts, seq: 501, now: T0 + 502 * D, offset: 330, currentTopic: 'Greedy', size: 3, difficulties: [] }); return performance.now() - t; }).sort((a, b) => a - b);
  console.log(`everything: median ${times[15]!.toFixed(2)} ms`); expect(times[15]).toBeLessThan(8);
});
