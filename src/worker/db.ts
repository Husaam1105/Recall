import { offsetAt } from '../core/clock.ts';
import { selectSession } from '../core/select.ts';
import { nearbySet } from '../core/sets.ts';
import { patternOf, practicePool } from '../shared/problems.ts';
import type { AppState, Attempt, Difficulty, Mode, Outcome, Plan, ProblemState, Session, SessionItem, Settings } from '../shared/types.ts';

type Row = Record<string, unknown>;
const SESSION = 'id, seq, mode, status, created_at createdAt, last_activity_at lastActivityAt, ended_at endedAt, reminded_at remindedAt, nudged_at nudgedAt, snoozed_until snoozedUntil, plan';
const SETTINGS = 'onboarded, current_topic currentTopic, list, timezone, site, theme, reminder_minutes reminderMinutes, reminders_paused remindersPaused, session_size sessionSize, difficulties, topics';
/** Finds the latest session from first to last. The rowid settles ties within a millisecond. */
const LATEST = 'ORDER BY created_at DESC, rowid DESC LIMIT 1';

const toSettings = (r: Row) => ({ ...r, onboarded: !!r.onboarded, remindersPaused: !!r.remindersPaused, difficulties: JSON.parse(r.difficulties as string), topics: JSON.parse(r.topics as string) }) as Settings;
// Sessions from before topics could be chosen have none in their plan.
const toSession = (r: Row) => ({ ...r, plan: { topics: [], ...JSON.parse(r.plan as string) } }) as unknown as Session;

export async function getSettings(db: D1Database, user: string) { return toSettings((await db.prepare(`SELECT ${SETTINGS} FROM settings WHERE user_id = ?`).bind(user).first<Row>())!); }
export async function getActive(db: D1Database, user: string) { const r = await db.prepare(`SELECT ${SESSION} FROM practice_session WHERE user_id = ? AND status = 'active'`).bind(user).first<Row>(); return r && toSession(r); }

/** Every query here is limited to one person. */
export async function loadState(db: D1Database, user: string): Promise<Omit<AppState, 'push' | 'account'> & { devices: number }> {
  const [settings, states, sessions, items, attempts, devices] = await db.batch<Row>([
    db.prepare(`SELECT ${SETTINGS} FROM settings WHERE user_id = ?`).bind(user),
    db.prepare('SELECT problem_id problemId, knowledge, queued_at queuedAt, paused FROM problem_state WHERE user_id = ?').bind(user),
    db.prepare(`SELECT ${SESSION} FROM practice_session WHERE user_id = ? ORDER BY created_at, rowid`).bind(user),
    db.prepare('SELECT i.id, i.session_id sessionId, i.problem_id problemId, i.slot, i.position, i.outcome, i.prev_knowledge prevKnowledge FROM session_item i JOIN practice_session s ON s.id = i.session_id WHERE s.user_id = ? ORDER BY i.session_id, i.position').bind(user),
    db.prepare(`SELECT a.id, a.item_id itemId, a.problem_id problemId, s.seq sessionSeq, i.position, a.mode, a.rating, a.original_rating originalRating,
      a.note, a.seconds, a.revealed, a.created_at createdAt, a.edited_at editedAt
      FROM attempt a JOIN session_item i ON i.id = a.item_id JOIN practice_session s ON s.id = i.session_id WHERE s.user_id = ? ORDER BY s.seq, i.position`).bind(user),
    db.prepare('SELECT COUNT(*) n FROM push_subscription WHERE user_id = ?').bind(user),
  ]);
  return {
    settings: toSettings(settings!.results[0]!),
    problemStates: states!.results.map((r) => ({ ...r, paused: !!r.paused })) as unknown as ProblemState[],
    sessions: sessions!.results.map(toSession),
    items: items!.results as unknown as SessionItem[],
    attempts: attempts!.results.map((r) => ({ ...r, revealed: !!r.revealed })) as unknown as Attempt[],
    devices: devices!.results[0]!.n as number,
  };
}

const poolOf = (s: Pick<AppState, 'settings' | 'problemStates' | 'attempts'>) => practicePool(s.settings.list, [...s.problemStates.map((x) => x.problemId), ...s.attempts.map((x) => x.problemId)]);
const isConflict = (e: unknown) => /UNIQUE constraint/i.test(String(e));

const insertItem = (db: D1Database, id: string, sessionId: string, p: { problemId: string; slot: string }, position: number) =>
  db.prepare('INSERT INTO session_item (id, session_id, problem_id, slot, position) VALUES (?, ?, ?, ?, ?)').bind(id, sessionId, p.problemId, p.slot, position);

export interface Wish { size: number; difficulties: Difficulty[]; topics: string[] }
interface NewSession { wish?: Wish; byUser: boolean; now: number }

/** Chooses questions the same way everywhere, so only what is asked for differs. */
const choose = (s: Awaited<ReturnType<typeof loadState>>, seq: number, now: number, wish: Wish, exclude: Set<string>, strict: boolean) =>
  selectSession({ problems: poolOf(s), states: s.problemStates, attempts: s.attempts, seq, now, offset: offsetAt(s.settings.timezone, now), currentTopic: s.settings.currentTopic, ...wish, exclude, strict });

/** Returns the active session, creating it only if there is none. Safe to call twice or from two devices at once. */
export async function ensureSession(db: D1Database, user: string, o: NewSession): Promise<'exists' | 'created' | 'empty'> {
  if (await getActive(db, user)) return 'exists';
  const s = await loadState(db, user);
  const last = s.sessions.at(-1);
  // Skipped questions, and old ones swapped away, sit out one session. The learning question stays put.
  const exclude = new Set(s.items.filter((i) => i.sessionId === last?.id && (i.outcome === 'skipped' || (i.outcome === 'returned' && i.slot !== 'C'))).map((i) => i.problemId));
  const seq = Math.max(0, ...s.sessions.map((x) => x.seq ?? 0)) + 1;
  const wish = o.wish ?? { size: s.settings.sessionSize, difficulties: s.settings.difficulties, topics: s.settings.topics };
  const picks = choose(s, seq, o.now, wish, exclude, !!o.wish);
  if (!picks.length) return 'empty';
  const id = crypto.randomUUID();
  try {
    await db.batch([
      db.prepare(`INSERT INTO practice_session (id, user_id, seq, mode, status, created_at, last_activity_at, plan) VALUES (?, ?, ?, 'normal', 'active', ?, ?, ?)`)
        .bind(id, user, seq, o.now, o.byUser ? o.now : null, JSON.stringify({ ...wish, sets: [], at: 0 } satisfies Plan)),
      ...picks.map((p, i) => insertItem(db, crypto.randomUUID(), id, p, i)),
    ]);
    return 'created';
  } catch (e) {
    if (isConflict(e)) return 'exists'; // Another device created it first.
    throw e;
  }
}

/** Works out the session's status from its questions. Runs inside the same atomic batch as the change that caused it. */
const settle = (db: D1Database, sessionId: string, now: number) => {
  const has = (o: Outcome) => `EXISTS (SELECT 1 FROM session_item WHERE session_id = ?1 AND outcome = '${o}')`;
  const status = `CASE WHEN ${has('pending')} THEN 'active' WHEN ${has('rated')} THEN 'completed' ELSE 'closed' END`;
  return db.prepare(`UPDATE practice_session SET status = ${status}, last_activity_at = ?2,
    ended_at = CASE WHEN ${has('pending')} THEN NULL ELSE COALESCE(ended_at, ?2) END,
    seq = CASE WHEN ${status} = 'closed' THEN NULL ELSE COALESCE(seq, (SELECT COALESCE(MAX(x.seq), 0) + 1 FROM practice_session x WHERE x.user_id = practice_session.user_id)) END
    WHERE id = ?1`).bind(sessionId, now);
};

export type Result = { outcome: 'rated'; attemptId: string; rating: string; note: string; seconds: number | null; revealed: boolean } | { outcome: 'pending' | 'skipped' | 'not_seen' };

/** Records, changes or undoes the answer to one question. Repeating the same request has no further effect. */
export async function setResult(db: D1Database, user: string, itemId: string, r: Result, now: number): Promise<'ok' | 'missing' | 'locked'> {
  const item = await db.prepare(`SELECT i.id, i.session_id sessionId, i.problem_id problemId, i.outcome, i.prev_knowledge prevKnowledge, s.status, s.mode,
    (SELECT id FROM practice_session WHERE user_id = ?1 ${LATEST}) latestId FROM session_item i JOIN practice_session s ON s.id = i.session_id WHERE s.user_id = ?1 AND i.id = ?2`).bind(user, itemId)
    .first<{ id: string; sessionId: string; problemId: string; outcome: Outcome; prevKnowledge: string | null; status: string; mode: Mode; latestId: string }>();
  if (!item) return 'missing';
  const changesOutcome = item.outcome !== r.outcome;
  if (!changesOutcome && r.outcome !== 'rated') return 'ok';
  // Once a later session exists, an older one can have a rating corrected but not added or removed.
  if (changesOutcome && item.sessionId !== item.latestId) return 'locked';
  if (item.status !== 'active' && (item.outcome === 'released' || item.outcome === 'returned')) return 'locked';

  const batch: D1PreparedStatement[] = [];
  if (r.outcome === 'rated') {
    batch.push(db.prepare(`INSERT INTO attempt (id, item_id, problem_id, rating, original_rating, mode, note, seconds, revealed, created_at) VALUES (?1, ?2, ?3, ?4, ?4, ?5, ?6, ?7, ?8, ?9)
      ON CONFLICT (item_id) DO UPDATE SET rating = excluded.rating, note = excluded.note, edited_at = CASE WHEN rating <> excluded.rating THEN excluded.created_at ELSE edited_at END`)
      .bind(r.attemptId, itemId, item.problemId, r.rating, item.mode, r.note, r.seconds, r.revealed ? 1 : 0, now));
  } else batch.push(db.prepare('DELETE FROM attempt WHERE item_id = ?').bind(itemId));

  if (item.outcome === 'not_seen' && changesOutcome) {
    batch.push(db.prepare(`INSERT INTO problem_state (user_id, problem_id, knowledge) VALUES (?3, ?1, ?2) ON CONFLICT (user_id, problem_id) DO UPDATE SET knowledge = ?2`).bind(item.problemId, item.prevKnowledge ?? 'never', user));
  }
  if (r.outcome === 'not_seen') {
    batch.push(
      db.prepare(`UPDATE session_item SET prev_knowledge = COALESCE((SELECT knowledge FROM problem_state WHERE user_id = ?3 AND problem_id = ?1), 'never') WHERE id = ?2`).bind(item.problemId, itemId, user),
      db.prepare(`INSERT INTO problem_state (user_id, problem_id, knowledge) VALUES (?2, ?1, 'never') ON CONFLICT (user_id, problem_id) DO UPDATE SET knowledge = 'never', queued_at = NULL`).bind(item.problemId, user));
  }
  batch.push(db.prepare('UPDATE session_item SET outcome = ? WHERE id = ?').bind(r.outcome, itemId), settle(db, item.sessionId, now));
  try { await db.batch(batch); return 'ok'; } catch (e) { if (isConflict(e)) return 'locked'; throw e; }
}

/** Ends a session early. Unanswered questions go back to the pool. Does nothing if it has already ended. */
export async function endSession(db: D1Database, user: string, sessionId: string, now: number) {
  const active = await getActive(db, user);
  if (active?.id !== sessionId) return;
  await db.batch([db.prepare(`UPDATE session_item SET outcome = 'released' WHERE session_id = ? AND outcome = 'pending'`).bind(sessionId), settle(db, sessionId, now)]);
}

export type Change = 'swap' | 'previous' | Wish;
/**
 * Changes the unanswered questions of the active session. Answered ones stay. Every set is remembered, so
 * 'previous' brings one back, and 'swap' goes forward again before it picks anything new.
 */
export async function changeSet(db: D1Database, user: string, sessionId: string, change: Change, now: number): Promise<'ok' | 'locked' | 'empty'> {
  const s = await loadState(db, user), session = s.sessions.find((x) => x.id === sessionId);
  if (session?.status !== 'active') return 'locked';
  const items = s.items.filter((i) => i.sessionId === sessionId), pending = items.filter((i) => i.outcome === 'pending');
  const plan: Plan = { ...session.plan, sets: session.plan.sets.length ? [...session.plan.sets] : [[]] };
  plan.sets[plan.at] = pending.map((i) => i.id);

  let show: string[], added: { id: string; problemId: string; slot: string }[] = [];
  const known = typeof change === 'string' ? nearbySet(plan, items, change === 'swap' ? 1 : -1) : null;
  if (known !== null) { show = plan.sets[known]!; plan.at = known; }
  else if (change === 'previous') return 'ok';
  else {
    const wish = change === 'swap' ? { size: pending.length, difficulties: plan.difficulties, topics: plan.topics } : change;
    const pool = new Map(poolOf(s).map((p) => [p.id, p]));
    const suits = (id: string) => { const p = pool.get(id); return !!p && (!wish.difficulties.length || wish.difficulties.includes(p.difficulty)) && (!wish.topics.length || wish.topics.includes(patternOf(p))); };
    // Asking for something else keeps the questions that already suit it.
    const kept = change === 'swap' ? [] : pending.filter((i) => suits(i.problemId)).slice(0, wish.size);
    const here = new Set(items.map((i) => i.problemId)), size = wish.size - kept.length;
    if (size) added = choose(s, session.seq!, now, { ...wish, size }, here, true).filter((p) => !here.has(p.problemId)).map((p) => ({ ...p, id: crypto.randomUUID() }));
    if (!kept.length && !added.length) return 'empty';
    show = [...kept.map((i) => i.id), ...added.map((p) => p.id)];
    Object.assign(plan, wish);
    if (added.length || kept.length !== pending.length) { plan.sets.push(show); plan.at = plan.sets.length - 1; }
  }
  const ids = JSON.stringify(show), next = Math.max(...items.map((i) => i.position)) + 1;
  try {
    await db.batch([
      db.prepare(`UPDATE session_item SET outcome = CASE outcome WHEN 'pending' THEN 'returned' ELSE 'pending' END WHERE session_id = ?1
        AND ((outcome = 'pending' AND id NOT IN (SELECT value FROM json_each(?2))) OR (outcome = 'returned' AND id IN (SELECT value FROM json_each(?2))))`).bind(sessionId, ids),
      ...added.map((p, i) => insertItem(db, p.id, sessionId, p, next + i)),
      db.prepare(`UPDATE practice_session SET plan = ?, mode = 'normal' WHERE id = ?`).bind(JSON.stringify(plan), sessionId),
      settle(db, sessionId, now),
    ]);
  } catch (e) { if (!isConflict(e)) throw e; } // The same change arrived twice, or from another device. Theirs stands.
  return 'ok';
}
