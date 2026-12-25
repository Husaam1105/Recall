import { daysBetween } from './clock.ts';
import type { Attempt, Rating } from '../shared/types.ts';

/** Sessions to wait after the first, second, and third-or-later independent solve. */
export const GREEN_INTERVALS = [5, 10, 20] as const;
/** A green also becomes eligible once it has gone unseen this many days. */
const UNSEEN_DAYS: Record<number, number> = { 5: 30, 10: 60, 20: 120 };

export interface Memory {
  /** 0 after red or yellow; 1 to 3 for consecutive greens. */
  level: number; interval: number;
  /** Trouble in a row since the last green: 3 for each red, 2 for each yellow. */
  trouble: number; lastRating: Rating; lastSeq: number; lastAt: number; count: number; greens: number;
}

export const isEligible = (m: Memory, seq: number, now: number, offset: number) =>
  seq - m.lastSeq >= m.interval || (m.lastRating === 'green' && daysBetween(m.lastAt, now, offset) >= UNSEEN_DAYS[m.interval]!);

export const compareAttempts = (a: Attempt, b: Attempt) => a.sessionSeq - b.sessionSeq || a.position - b.position;

export function applyAttempt(prev: Memory | undefined, a: Attempt, offset: number): Memory {
  let level = 0;
  if (a.rating === 'green') {
    const before = prev?.level ?? 0;
    // Only a full-session solve that was actually due stretches the interval further.
    const earned = a.mode === 'normal' && (before === 0 || isEligible(prev!, a.sessionSeq, a.createdAt, offset));
    level = Math.min(earned ? before + 1 : Math.max(before, 1), GREEN_INTERVALS.length);
  }
  return {
    level, trouble: a.rating === 'green' ? 0 : (prev?.trouble ?? 0) + (a.rating === 'red' ? 3 : 2), interval: a.rating === 'red' ? 1 : a.rating === 'yellow' ? 2 : GREEN_INTERVALS[level - 1]!,
    lastRating: a.rating, lastSeq: a.sessionSeq, lastAt: a.createdAt,
    count: (prev?.count ?? 0) + 1, greens: (prev?.greens ?? 0) + (a.rating === 'green' ? 1 : 0),
  };
}

/** Rebuilds what we know about every problem from the full attempt history. Nothing derived is ever stored. */
export function replay(attempts: Attempt[], offset: number): Map<string, Memory> {
  const out = new Map<string, Memory>();
  for (const a of [...attempts].sort(compareAttempts)) out.set(a.problemId, applyAttempt(out.get(a.problemId), a, offset));
  return out;
}
