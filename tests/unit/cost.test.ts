import { expect, it } from 'vitest';
import { selectSession } from '../../src/core/select.ts';
import { PROBLEMS } from '../../src/shared/problems.ts';
import { attempt, D, T0 } from './helpers.ts';
it('choosing a session stays far below the 10 ms free-plan limit with years of history', () => {
  const attempts = Array.from({ length: 1500 }, (_, i) => attempt(PROBLEMS[(i * 7) % 150]!.id, Math.floor(i / 3) + 1, (['green', 'yellow', 'red'] as const)[i % 3]!, { position: i % 3 }));
  const input = { problems: PROBLEMS, states: [], attempts, seq: 501, now: T0 + 502 * D, offset: 330, currentTopic: 'Dynamic Programming', size: 5, difficulties: [] };
  const times = Array.from({ length: 30 }, () => { const t = performance.now(); selectSession(input); return performance.now() - t; }).sort((a, b) => a - b);
  console.log(`median ${times[15]!.toFixed(2)} ms, slowest ${times[29]!.toFixed(2)} ms`);
  expect(times[15]).toBeLessThan(5);
});
