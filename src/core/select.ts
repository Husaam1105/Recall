import { localDay } from './clock.ts';
import { isEligible, replay, type Memory } from './replay.ts';
import { isStuck, weakTopics } from './topics.ts';
import { PATTERNS, patternOf } from '../shared/problems.ts';
import type { Attempt, Difficulty, Knowledge, Problem, ProblemState, Slot } from '../shared/types.ts';

export interface SelectInput {
  problems: Problem[]; states: ProblemState[]; attempts: Attempt[];
  /** Number the new session will have: completed sessions + 1. */
  seq: number; now: number;
  /** Minutes the person's time zone is ahead of UTC. */
  offset: number;
  /** Empty means revision only. */
  currentTopic: string;
  /** How many questions to give. */
  size: number;
  /** Empty means any. */
  difficulties: Difficulty[];
  /** Empty or missing means any. */
  topics?: string[];
  /** Set when someone has just asked for a difficulty or topic: queued problems of another one then wait for the next session. */
  strict?: boolean;
  /** Problems to leave out, such as those just skipped or swapped away. */
  exclude?: ReadonlySet<string>;
}
export interface Pick { problemId: string; slot: Slot }
interface Candidate { paused: boolean; p: Problem; pattern: string; m: Memory | undefined; knowledge: Knowledge; queuedAt: number | null }

const LEVEL = { Easy: 0, Medium: 1, Hard: 2 } as const;
const URGENCY = { red: 0, yellow: 1, green: 2 } as const;
const byUrgency = (a: Candidate, b: Candidate) =>
  URGENCY[a.m!.lastRating] - URGENCY[b.m!.lastRating] || a.m!.lastAt - b.m!.lastAt || a.p.order - b.p.order;

/** A problem stays queued until it is next rated. */
export const isQueued = (queuedAt: number | null, m: Memory | undefined) => queuedAt !== null && (!m || m.lastAt < queuedAt);

/** What each place is for. A: needs work. B: a different pattern. C: current topic. Short sessions take turns, so nothing is neglected. */
const placesFor = (size: number, seq: number): Slot[] =>
  size === 1 ? [(['A', 'C', 'B'] as const)[(seq - 1) % 3]!] : size === 2 ? [seq % 2 ? 'A' : 'B', 'C'] : (['A', 'B', 'C', 'B', 'C'] as const).slice(0, size);

/** Every other time a "different pattern" place comes up, it goes to a weak topic. The rest keep rotating, so nothing is neglected. */
const weakTurn = (size: number, seq: number) => Math.floor(seq / (size === 1 ? 3 : size === 2 ? 2 : 1)) % 2 === 0;

/** Deterministic: the same input always gives the same session. See README, "How questions are chosen". */
export function selectSession(input: SelectInput): Pick[] {
  const { seq, now, offset, currentTopic, exclude, size, difficulties, strict, topics = [] } = input;
  const memory = replay(input.attempts, offset);
  const states = new Map(input.states.map((s) => [s.problemId, s]));
  const today = localDay(now, offset);

  const all: Candidate[] = input.problems.map((p) => {
    const m = memory.get(p.id), s = states.get(p.id);
    return { paused: s?.paused ?? false, p, m, pattern: patternOf(p), knowledge: s?.knowledge ?? 'never', queuedAt: isQueued(s?.queuedAt ?? null, m) ? s!.queuedAt : null };
  });
  const notToday = (c: Candidate) => !c.m || localDay(c.m.lastAt, offset) !== today;
  const fits = (c: Candidate) => (!difficulties.length || difficulties.includes(c.p.difficulty)) && (!topics.length || topics.includes(c.pattern));
  // Queueing a problem is an explicit request, so it may repeat on the same day and be of any difficulty or topic.
  const open = all.filter((c) => !c.paused && !exclude?.has(c.p.id) && (c.queuedAt !== null ? !strict || fits(c) : notToday(c) && fits(c)));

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

  const used = new Set<string>(), helping = new Set<string>();
  // A problem that keeps going badly waits until something else from its topic has been tried. Another stuck problem does not count.
  const helpedAt = new Map<string, number>();
  for (const c of all) if (c.m && !isStuck(c.m)) helpedAt.set(c.pattern, Math.max(helpedAt.get(c.pattern) ?? 0, c.m.lastAt));
  const needsHelp = (c: Candidate) => isStuck(c.m) && (helpedAt.get(c.pattern) ?? 0) <= c.m!.lastAt;
  /** No harder if possible, then one solved before, then an easier one. */
  const similar = (to: Candidate) => {
    const harder = (c: Candidate) => Number(LEVEL[c.p.difficulty] > LEVEL[to.p.difficulty]), isNew = (c: Candidate) => Number(!c.m && c.knowledge === 'never');
    return open.filter((c) => c.pattern === to.pattern && !used.has(c.p.id) && (!c.m || (!isStuck(c.m) && isEligible(c.m, seq, now, offset))))
      .sort((a, b) => harder(a) - harder(b) || isNew(a) - isNew(b) || LEVEL[a.p.difficulty] - LEVEL[b.p.difficulty] || a.p.order - b.p.order)[0];
  };
  const first = (...lists: Candidate[][]) => {
    for (const list of lists) for (const c of list) {
      if (used.has(c.p.id)) continue;
      let pick = c;
      if (needsHelp(c)) {
        if (helping.has(c.pattern)) continue; // One is enough for this session.
        const other = similar(c);
        if (other) { helping.add(c.pattern); pick = other; }
      }
      used.add(pick.p.id); return pick;
    }
    return undefined;
  };

  const picks: Pick[] = [], patterns = new Set<string>(), counts = new Map<string, number>();
  const take = (slot: Slot, c: Candidate | undefined) => {
    if (c) { picks.push({ problemId: c.p.id, slot }); counts.set(c.pattern, (counts.get(c.pattern) ?? 0) + 1); if (slot !== 'C') patterns.add(c.pattern); }
    return !!c;
  };
  // Chosen topics share the session evenly.
  const share = (list: Candidate[]) => (topics.length > 1 ? [...list].sort((a, b) => (counts.get(a.pattern) ?? 0) - (counts.get(b.pattern) ?? 0)) : list);
  const learning = currentTopic !== '' && (!topics.length || topics.includes(currentTopic));
  const places = placesFor(size, seq).map((s) => (learning || s !== 'C' ? s : 'B'));
  // Anything queued comes first, in the place that suits it best.
  for (const q of queued.slice(0, size)) {
    const slot = inTopic(q) ? 'C' : 'A', at = places.findIndex((s) => (s === 'C') === (slot === 'C'));
    places.splice(Math.max(0, at), 1); used.add(q.p.id); take(slot, q);
  }
  // C before the others, so learning is always protected.
  const fresh = open.filter((c) => inTopic(c) && !c.m && c.knowledge === 'never');
  const steady = eligible.filter((c) => !weakInTopic(c));
  let empty = 0;
  for (const s of places.filter((x) => x === 'C')) if (!take(s, first(eligible.filter(weakInTopic), fresh))) empty++;
  for (const s of places.filter((x) => x === 'A')) if (!take(s, first(steady, unassessed, eligible, confident))) empty++;
  let boost: Candidate[] = [];
  if (!topics.length && weakTurn(size, seq)) {
    const old = [...unassessed, ...steady, ...confident];
    boost = weakTopics(all.flatMap((c) => (c.m ? [{ topic: c.pattern, m: c.m }] : []))).filter((t) => t !== currentTopic).flatMap((t) => old.filter((c) => c.pattern === t));
  }
  for (const s of places.filter((x) => x === 'B')) {
    const different = (list: Candidate[]) => list.filter((x) => !patterns.has(x.pattern));
    if (!take(s, first(different(boost), different(unassessed), different(steady), different(confident), share(unassessed), share(eligible), share(confident)))) empty++;
    boost = [];
  }
  // Places nothing suited: more revision, then more of the topic, then the topics after it, then whatever would come back soonest.
  if (empty) {
    const revise = [...eligible, ...unassessed, ...confident];
    const ahead = (c: Candidate) => (PATTERNS.indexOf(c.pattern) - PATTERNS.indexOf(currentTopic) + PATTERNS.length) % PATTERNS.length;
    const later = currentTopic || topics.length ? open.filter((c) => !inTopic(c) && !c.m && c.knowledge === 'never').sort((a, b) => ahead(a) - ahead(b) || a.p.order - b.p.order) : [];
    const soonest = open.filter((c) => c.m).sort((a, b) => a.m!.lastSeq + a.m!.interval - (b.m!.lastSeq + b.m!.interval) || byUrgency(a, b));
    const again = (waiting: boolean) => { const c = share(soonest).find((x) => !used.has(x.p.id) && needsHelp(x) === waiting); if (c) used.add(c.p.id); return take('A', c); };
    const learn = () => take('C', first(topics.length > 1 ? [] : fresh, share(later), fresh));
    // Someone who only revises sees everything they know from a chosen topic before anything new.
    while (empty--) if (!take('A', first(share(revise))) && !(currentTopic ? learn() || again(false) : again(false) || learn()) && !again(true)) break;
  }
  if (!picks.length) return exclude?.size ? selectSession({ ...input, exclude: undefined }) : [];
  // If a stuck problem had to come anyway, it goes last, after the one that helps with it.
  const late = new Set(all.filter(needsHelp).map((c) => c.p.id)), last = (x: Pick) => Number(helping.size > 0 && late.has(x.problemId));
  return picks.sort((a, b) => last(a) - last(b) || a.slot.localeCompare(b.slot));
}
