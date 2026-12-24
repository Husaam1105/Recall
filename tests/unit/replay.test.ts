import { describe, expect, it } from 'vitest';
import { isEligible, replay } from '../../src/core/replay.ts';
import { attempt, D, T0 } from './helpers.ts';
const p = 'two-sum';
const last = (...a: ReturnType<typeof attempt>[]) => replay(a, 330).get(p)!;

describe('replay', () => {
  it('sets the interval from each rating', () => {
    expect(last(attempt(p, 1, 'red')).interval).toBe(1);
    expect(last(attempt(p, 1, 'yellow')).interval).toBe(2);
    expect(last(attempt(p, 1, 'green')).interval).toBe(5);
  });
  it('stretches 5, 10, 20 and stays at 20', () => {
    const run = [1, 6, 16, 36].map((s) => attempt(p, s, 'green'));
    expect(run.map((_, i) => last(...run.slice(0, i + 1)).interval)).toEqual([5, 10, 20, 20]);
  });
  it.each(['red', 'yellow'] as const)('%s resets the climb', (r) => {
    expect(last(attempt(p, 1, 'green'), attempt(p, 6, 'green'), attempt(p, 16, r), attempt(p, 18, 'green')).interval).toBe(5);
  });
  it('low-energy green keeps the interval but does not stretch it', () => {
    expect(last(attempt(p, 1, 'green', { mode: 'low' })).interval).toBe(5);
    expect(last(attempt(p, 1, 'green'), attempt(p, 6, 'green'), attempt(p, 16, 'green', { mode: 'low' })).interval).toBe(10);
  });
  it('a repeat before it was eligible does not stretch the interval', () => {
    expect(last(attempt(p, 1, 'green'), attempt(p, 2, 'green')).interval).toBe(5);
  });
  it('editing an old attempt recomputes everything after it, in session order', () => {
    const a = attempt(p, 1, 'red'), b = attempt(p, 6, 'green');
    expect(last(b, a).interval).toBe(5);
    expect(last(b, { ...a, rating: 'green', editedAt: T0 + 90 * D }).interval).toBe(10);
  });
  it('an old green becomes eligible after 30 unseen days even with no sessions', () => {
    const m = last(attempt(p, 1, 'green'));
    expect(isEligible(m, 2, m.lastAt + 29 * D, 330)).toBe(false);
    expect(isEligible(m, 2, m.lastAt + 30 * D, 330)).toBe(true);
    expect(isEligible(m, 6, m.lastAt + D, 330)).toBe(true);
  });
});
