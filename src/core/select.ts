import { localDay } from './clock.ts';
import { isEligible, replay, type Memory } from './replay.ts';
import { patternOf } from '../shared/problems.ts';
import type { Attempt, Knowledge, Mode, Problem, ProblemState, Slot } from '../shared/types.ts';

export interface SelectInput {
  problems: Problem[]; states: ProblemState[]; attempts: Attempt[];
  /** Number the new session will have: completed sessions + 1. */
  seq: number; now: number;
  /** Minutes the person's time zone is ahead of UTC. */
  offset: number;
  /** Empty means revision only. */
  currentTopic: string; mode: Mode;
  /** Problems skipped or put back in the session that just ended. */
  exclude?: ReadonlySet<string>;
}
export interface Pick { problemId: string; slot: Slot }
interface Candidate { paused: boolean; p: Problem; pattern: string; m: Memory | undefined; knowledge: Knowledge; queuedAt: number | null }

const URGENCY = { red: 0, yellow: 1, green: 2 } as const;
const byUrgency = (a: Candidate, b: Candidate) =>
  URGENCY[a.m!.lastRating] - URGENCY[b.m!.lastRating] || a.m!.lastAt - b.m!.lastAt || a.p.order - b.p.order;

/** A problem stays queued until it is next rated. */
export const isQueued = (queuedAt: number | null, m: Memory | undefined) => queuedAt !== null && (!m || m.lastAt < queuedAt);

/** Deterministic: the same input always gives the same session. See README, "How questions are chosen". */
export function selectSession(input: SelectInput): Pick[] {
  const { seq, now, offset, currentTopic, exclude } = input;
  const memory = replay(input.attempts, offset);
  const states = new Map(input.states.map((s) => [s.problemId, s]));
  const today = localDay(now, offset);

  const all: Candidate[] = input.problems.map((p) => {
    const m = memory.get(p.id), s = states.get(p.id);
    return { paused: s?.paused ?? false, p, m, pattern: patternOf(p), knowledge: s?.knowledge ?? 'never', queuedAt: isQueued(s?.queuedAt ?? null, m) ? s!.queuedAt : null };
  });
  const notToday = (c: Candidate) => !c.m || localDay(c.m.lastAt, offset) !== today;
  // Queueing a problem is an explicit request, so it may repeat on the same day.
  const open = all.filter((c) => !c.paused && !exclude?.has(c.p.id) && (c.queuedAt !== null || notToday(c)));

  const queued = open.filter((c) => c.queuedAt !== null).sort((a, b) => a.queuedAt! - b.queuedAt! || a.p.order - b.p.order);
  const eligible = open.filter((c) => c.m && isEligible(c.m, seq, now, offset)).sort(byUrgency);
  const inTopic = (c: Candidate) => c.pattern === currentTopic;
  const weakInTopic = (c: Candidate) => inTopic(c) && c.m!.lastRating !== 'green';

  // Oldest-practised pattern first, so revision rotates instead of clearing one topic at a time.
  const lastPractised = new Map<string, number>();
  for (const c of all) if (c.m) lastPractised.set(c.pattern, Math.max(lastPractised.get(c.pattern) ?? 0, c.m.lastAt));
  const rotate = (a: Candidate, b: Candidate) =>
    Number(inTopic(a)) - Number(inTopic(b)) || (lastPractised.get(a.pattern) ?? 0) - (lastPractised.get(b.pattern) ?? 0) || a.p.order - b.p.order;
  const unrated = (k: Knowledge) => open.filter((c) => !c.m && c.knowledge === k).sort(rotate);
  const unassessed = unrated('attempted'), confident = unrated('confident');

  const used = new Set<string>();
  const first = (...lists: Candidate[][]) => {
    for (const list of lists) for (const c of list) if (!used.has(c.p.id)) { used.add(c.p.id); return c; }
    return undefined;
  };

  // C first, so the learning slot is always protected.
  const low = input.mode === 'low';
  const pickC = () => first(queued.filter(inTopic), eligible.filter(weakInTopic), open.filter((c) => inTopic(c) && !c.m && c.knowledge === 'never'));
  const c = low ? undefined : pickC();
  const a = first(low ? queued : queued.filter((x) => !inTopic(x)), low ? eligible : eligible.filter((x) => !weakInTopic(x)), unassessed, eligible, confident);
  const different = (list: Candidate[]) => list.filter((x) => x.pattern !== a?.pattern);
  const b = low || !a ? undefined : first(
    different(unassessed), different(eligible.filter((x) => !weakInTopic(x))), different(confident),
    unassessed, eligible, confident);

  const picks: Pick[] = [];
  if (a) picks.push({ problemId: a.p.id, slot: 'A' });
  if (b) picks.push({ problemId: b.p.id, slot: 'B' });
  if (c) {
    picks.push({ problemId: c.p.id, slot: 'C' });
    // Someone just starting has nothing to revise yet, so offer a second new problem.
    const second = a ? undefined : pickC();
    if (second) picks.push({ problemId: second.p.id, slot: 'C' });
  } else if (!low && !currentTopic && b) {
    // Revision only: the learning place goes to a third old problem, from a third pattern if possible.
    const fresh = (list: Candidate[]) => list.filter((x) => x.pattern !== a?.pattern && x.pattern !== b.pattern);
    const third = first(fresh(eligible), fresh(unassessed), fresh(confident), eligible, unassessed, confident);
    if (third) picks.push({ problemId: third.p.id, slot: 'B' });
  }
  if (picks.length) return picks;

  // Nothing is eligible: offer whichever problem would come back soonest, or something new to learn.
  const learning = pickC();
  if (learning) return [{ problemId: learning.p.id, slot: 'C' }];
  const soonest = open.filter((x) => x.m).sort((x, y) => x.m!.lastSeq + x.m!.interval - (y.m!.lastSeq + y.m!.interval) || byUrgency(x, y))[0];
  if (soonest) return [{ problemId: soonest.p.id, slot: 'A' }];
  return exclude?.size ? selectSession({ ...input, exclude: undefined }) : [];
}
