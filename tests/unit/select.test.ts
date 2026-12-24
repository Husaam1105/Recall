import { describe, expect, it } from 'vitest';
import { selectSession, type SelectInput } from '../../src/core/select.ts';
import { DP, patternOf, problemById } from '../../src/shared/problems.ts';
import type { Attempt, Rating } from '../../src/shared/types.ts';
import { attempt, attempted, D, inPattern, T0, PROBLEMS } from './helpers.ts';

const base = (o: Partial<SelectInput> = {}): SelectInput => ({ problems: PROBLEMS, states: attempted('Arrays & Hashing', 'Trees', 'Stack'), attempts: [], seq: 1, now: T0, offset: 330, currentTopic: DP, mode: 'normal', ...o });
const at = (seq: number) => ({ seq, now: T0 + seq * D });
const pat = (id: string) => patternOf(problemById.get(id)!);
const slot = (input: SelectInput, s: string) => selectSession(input).find((x) => x.slot === s)?.problemId;

describe('selectSession', () => {
  it('first session: two old patterns and the first DP problem', () => {
    const s = selectSession(base());
    expect(s.map((x) => x.slot)).toEqual(['A', 'B', 'C']);
    expect(s[2]!.problemId).toBe('climbing-stairs');
    expect(new Set(s.map((x) => pat(x.problemId))).size).toBe(3);
  });
  it('is deterministic and ignores input order', () => {
    const attempts = [attempt('two-sum', 1, 'red'), attempt('min-stack', 1, 'yellow', { position: 1 })];
    expect(selectSession(base({ attempts, ...at(4) }))).toEqual(selectSession(base({ attempts: [...attempts].reverse(), ...at(4) })));
  });
  it('red returns next session, ahead of yellow and green', () => {
    const attempts = [attempt('two-sum', 1, 'red'), attempt('min-stack', 0, 'yellow')];
    expect(slot(base({ attempts, ...at(2) }), 'A')).toBe('two-sum');
  });
  it('yellow waits two sessions, green waits five', () => {
    const y = [attempt('two-sum', 1, 'yellow')], g = [attempt('two-sum', 1, 'green')];
    expect(slot(base({ attempts: y, ...at(2) }), 'A')).not.toBe('two-sum');
    expect(slot(base({ attempts: y, ...at(3) }), 'A')).toBe('two-sum');
    expect(slot(base({ attempts: g, ...at(5) }), 'A')).not.toBe('two-sum');
    expect(slot(base({ attempts: g, ...at(6) }), 'A')).toBe('two-sum');
  });
  it('never repeats a problem on the same IST day', () => {
    const a = [attempt('two-sum', 1, 'red', { createdAt: T0 })];
    expect(selectSession(base({ attempts: a, seq: 2, now: T0 + 3_600_000 })).map((x) => x.problemId)).not.toContain('two-sum');
    expect(slot(base({ attempts: a, seq: 2, now: T0 + 7 * 3_600_000 }), 'A')).toBe('two-sum'); // past IST midnight
  });
  it('the learning slot retries a weak DP problem before starting a new one', () => {
    expect(slot(base({ attempts: [attempt('climbing-stairs', 1, 'red')], ...at(2) }), 'C')).toBe('climbing-stairs');
    expect(slot(base({ attempts: [attempt('climbing-stairs', 1, 'green')], ...at(2) }), 'C')).toBe('min-cost-climbing-stairs');
  });
  it('is bounded and varied however many problems are red', () => {
    const attempts = [...inPattern('Trees'), ...inPattern('Stack'), ...inPattern(DP)].map((p, i) => attempt(p.id, 1, 'red', { position: i }));
    const s = selectSession(base({ attempts, ...at(9) }));
    expect(s).toHaveLength(3);
    expect(new Set(s.map((x) => pat(x.problemId))).size).toBe(3);
  });
  it('low energy is exactly one question', () => {
    expect(selectSession(base({ mode: 'low' }))).toHaveLength(1);
    expect(selectSession(base({ mode: 'low', states: [] }))).toHaveLength(1);
  });
  it('queued problems come next: old ones in slot A, current-topic ones in slot C', () => {
    const states = [...base().states, { problemId: 'n-queens', knowledge: 'never' as const, queuedAt: T0, paused: false }, { problemId: 'house-robber', knowledge: 'never' as const, queuedAt: T0, paused: false }];
    expect(slot(base({ states }), 'A')).toBe('n-queens');
    expect(slot(base({ states }), 'C')).toBe('house-robber');
    const done = [attempt('n-queens', 1, 'green')];
    expect(slot(base({ states, attempts: done, ...at(2) }), 'A')).not.toBe('n-queens');
  });
  it('leaves out what was just skipped', () => {
    const first = slot(base(), 'A')!;
    expect(selectSession(base({ exclude: new Set([first]) })).map((x) => x.problemId)).not.toContain(first);
  });
  it('confident problems wait until everything unassessed has been seen', () => {
    const states = base().states.map((s) => (pat(s.problemId) === 'Stack' ? { ...s, knowledge: 'confident' as const } : s));
    expect(selectSession(base({ states })).map((x) => pat(x.problemId))).not.toContain('Stack');
  });
  it('still works with no studied topics, and when DP is finished', () => {
    expect(selectSession(base({ states: [] })).map((x) => x.problemId)).toEqual(['climbing-stairs', 'min-cost-climbing-stairs']);
    const attempts = inPattern(DP).map((p, i) => attempt(p.id, 1, 'green', { position: i }));
    expect(slot(base({ attempts, ...at(2) }), 'C')).toBeUndefined();
    expect(selectSession(base({ attempts, ...at(2) }))).toHaveLength(2);
  });
  it('revision only: three old problems from three patterns, nothing new', () => {
    const s = selectSession(base({ currentTopic: '' }));
    expect(s).toHaveLength(3); expect(new Set(s.map((x) => pat(x.problemId))).size).toBe(3);
    expect(s.every((x) => base().states.some((k) => k.problemId === x.problemId))).toBe(true);
  });
  it('a beginner starts at the beginning, then revision joins in', () => {
    const start = base({ states: [], currentTopic: 'Arrays & Hashing' });
    expect(selectSession(start).map((x) => x.problemId)).toEqual(['contains-duplicate', 'valid-anagram']);
    const attempts = [attempt('contains-duplicate', 1, 'green'), attempt('valid-anagram', 1, 'red', { position: 1 })];
    expect(slot({ ...start, attempts, ...at(2) }, 'C')).toBe('valid-anagram');
    expect(slot({ ...start, attempts, ...at(6) }, 'A')).toBe('contains-duplicate');
  });
  it('"the same day" follows the time zone', () => {
    const attempts = [attempt('two-sum', 1, 'red', { createdAt: Date.parse('2026-12-01T20:00Z') })], o = { attempts, seq: 2, now: Date.parse('2026-12-02T02:00Z') };
    expect(selectSession(base({ ...o, offset: -300 })).map((x) => x.problemId)).not.toContain('two-sum');
    expect(selectSession(base({ ...o, offset: 0 })).map((x) => x.problemId)).toContain('two-sum');
  });
  it('after a long gap picks the same number of questions as after a day', () => {
    const attempts = [attempt('two-sum', 1, 'red')];
    expect(selectSession(base({ attempts, seq: 2, now: T0 + 200 * D }))).toHaveLength(3);
  });
});

describe('100-session simulation', () => {
  const play = (seed: number, pGreen: number) => {
    let r = seed; const rand = () => (r = (r * 16807) % 2147483647) / 2147483647;
    const states = attempted('Arrays & Hashing', 'Two Pointers', 'Sliding Window', 'Stack', 'Binary Search', 'Linked List', 'Trees').slice(0, 60);
    const attempts: Attempt[] = [], log: string[][] = [];
    let assessedAt50 = 0, repeatsAB = 0;
    for (let seq = 1; seq <= 100; seq++) {
      const picks = selectSession(base({ states, attempts, ...at(seq) }));
      expect(picks.length).toBeGreaterThan(0); expect(picks.length).toBeLessThanOrEqual(3);
      expect(new Set(picks.map((x) => x.problemId)).size).toBe(picks.length);
      if (picks[0]?.slot === 'A' && picks[1]?.slot === 'B' && pat(picks[0].problemId) === pat(picks[1].problemId)) repeatsAB++;
      log.push(picks.map((x) => x.problemId));
      picks.forEach((x, i) => { const v = rand(); const rating: Rating = v < pGreen ? 'green' : v < pGreen + (1 - pGreen) / 2 ? 'yellow' : 'red'; attempts.push(attempt(x.problemId, seq, rating, { position: i })); });
      if (seq === 50) { const seen = new Set(attempts.map((a) => a.problemId)); assessedAt50 = states.filter((s) => seen.has(s.problemId)).length; }
    }
    return { log, assessedAt50, repeatsAB, newStarted: new Set(attempts.map((a) => a.problemId)).size - 60 };
  };
  it.each([0.3, 0.5, 0.7])('revisits most old problems and keeps DP moving (pass rate %s)', (g) => {
    const s = play(42, g);
    console.log(`pass ${g}: ${s.assessedAt50}/60 old problems revisited by session 50; ${s.newStarted} new started by 100`);
    expect(s.assessedAt50).toBeGreaterThanOrEqual(45);
    expect(s.newStarted).toBeGreaterThanOrEqual(15);
    expect(s.repeatsAB).toBe(0);
  });
  it('replays identically', () => expect(play(7, 0.5).log).toEqual(play(7, 0.5).log));
});
