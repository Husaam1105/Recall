import type { Attempt, Mode, Rating } from '../../src/shared/types.ts';
import { listProblems, patternOf } from '../../src/shared/problems.ts';
export const PROBLEMS = listProblems('neetcode150');
export const T0 = Date.parse('2026-12-01T18:00:00+05:30');
export const D = 86_400_000;
let n = 0;
export const attempt = (problemId: string, sessionSeq: number, rating: Rating, o: Partial<Attempt> = {}): Attempt => ({
  id: `a${n++}`, itemId: `i${n}`, problemId, sessionSeq, position: 0, mode: 'normal' as Mode, rating, originalRating: rating,
  note: '', seconds: null, revealed: false, createdAt: T0 + sessionSeq * D, editedAt: null, ...o });
export const inPattern = (pattern: string) => PROBLEMS.filter((p) => patternOf(p) === pattern);
export const attempted = (...patterns: string[]) => patterns.flatMap(inPattern).map((p) => ({ problemId: p.id, knowledge: 'attempted' as const, queuedAt: null, paused: false }));
