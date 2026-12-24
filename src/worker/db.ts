import { offsetAt } from '../core/clock.ts';
import { selectSession } from '../core/select.ts';
import { practicePool } from '../shared/problems.ts';
import type { AppState, Attempt, Mode, Outcome, ProblemState, Session, SessionItem, Settings } from '../shared/types.ts';

type Row = Record<string, unknown>;
const SESSION = 'id, seq, mode, status, created_at createdAt, last_activity_at lastActivityAt, ended_at endedAt, reminded_at remindedAt, nudged_at nudgedAt, snoozed_until snoozedUntil';
const SETTINGS = 'onboarded, current_topic currentTopic, list, timezone, site, theme, reminder_minutes reminderMinutes, reminders_paused remindersPaused';
/** Orders sessions from first to last. The rowid settles ties within a millisecond. */
const LATEST = 'ORDER BY created_at DESC, rowid DESC LIMIT 1';

const toSettings = (r: Row) => ({ ...r, onboarded: !!r.onboarded, remindersPaused: !!r.remindersPaused }) as Settings;

export async function getSettings(db: D1Database, user: string) { return toSettings((await db.prepare(`SELECT ${SETTINGS} FROM settings WHERE user_id = ?`).bind(user).first<Row>())!); }
export const getActive = (db: D1Database, user: string) => db.prepare(`SELECT ${SESSION} FROM practice_session WHERE user_id = ? AND status = 'active'`).bind(user).first<Session>();
const getLatest = (db: D1Database, user: string) => db.prepare(`SELECT ${SESSION} FROM practice_session WHERE user_id = ? ${LATEST}`).bind(user).first<Session>();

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
    sessions: sessions!.results as unknown as Session[],
    items: items!.results as unknown as SessionItem[],
    attempts: attempts!.results.map((r) => ({ ...r, revealed: !!r.revealed })) as unknown as Attempt[],
    devices: devices!.results[0]!.n as number,
  };
}

const poolOf = (s: Pick<AppState, 'settings' | 'problemStates' | 'attempts'>) => practicePool(s.settings.list, [...s.problemStates.map((x) => x.problemId), ...s.attempts.map((x) => x.problemId)]);
const isConflict = (e: unknown) => /UNIQUE constraint/i.test(String(e));

function insertItems(db: D1Database, sessionId: string, picks: { problemId: string; slot: string }[]) {
  return picks.map((p, i) => db.prepare('INSERT INTO session_item (id, session_id, problem_id, slot, position) VALUES (?, ?, ?, ?, ?)').bind(crypto.randomUUID(), sessionId, p.problemId, p.slot, i));
}

interface NewSession { mode?: Mode; stamps?: Pick<Session, 'remindedAt' | 'nudgedAt'>; byUser: boolean; now: number }

/** Returns the active session, creating it only if there is none. Safe to call twice or from two devices at once. */
export async function ensureSession(db: D1Database, user: string, o: NewSession): Promise<'exists' | 'created' | 'empty'> {
  if (await getActive(db, user)) return 'exists';
  const s = await loadState(db, user);
  const last = s.sessions.at(-1);
  // Skipped questions, and old ones put back by a restart, sit out one session. The learning question stays put.
  const exclude = new Set(s.items.filter((i) => i.sessionId === last?.id && (i.outcome === 'skipped' || (i.outcome === 'returned' && i.slot !== 'C'))).map((i) => i.problemId));
  const seq = Math.max(0, ...s.sessions.map((x) => x.seq ?? 0)) + 1;
  const mode = o.mode ?? 'normal';
  const picks = selectSession({ problems: poolOf(s), states: s.problemStates, attempts: s.attempts, seq, now: o.now, offset: offsetAt(s.settings.timezone, o.now), currentTopic: s.settings.currentTopic, mode, exclude });
  if (!picks.length) return 'empty';
  const id = crypto.randomUUID();
  try {
    await db.batch([
      db.prepare(`INSERT INTO practice_session (id, user_id, seq, mode, status, created_at, last_activity_at, reminded_at, nudged_at) VALUES (?, ?, ?, ?, 'active', ?, ?, ?, ?)`)
        .bind(id, user, seq, mode, o.now, o.byUser ? o.now : null, o.stamps?.remindedAt ?? null, o.stamps?.nudgedAt ?? null),
      ...insertItems(db, id, picks),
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
export async function endSession(db: D1Database, user: string, sessionId: string, now: number, restart = false) {
  const active = `session_id = ?1 AND outcome = 'pending' AND EXISTS (SELECT 1 FROM practice_session WHERE id = ?1 AND status = 'active')`;
  const before = await db.prepare(`SELECT ${SESSION} FROM practice_session WHERE id = ? AND user_id = ?`).bind(sessionId, user).first<Session>();
  if (before?.status !== 'active') return null;
  await db.batch([db.prepare(`UPDATE session_item SET outcome = '${restart ? 'returned' : 'released'}' WHERE ${active}`).bind(sessionId), settle(db, sessionId, now)]);
  return before;
}

export async function restartSession(db: D1Database, user: string, sessionId: string, now: number) {
  const before = await endSession(db, user, sessionId, now, true);
  if (!before) return ensureSession(db, user, { byUser: true, now });
  const ended = await getLatest(db, user);
  // A restart with nothing answered is still the same reminder allowance, so restarting cannot cause extra messages.
  return ensureSession(db, user, { byUser: true, now, mode: before.mode, stamps: ended?.status === 'closed' ? before : undefined });
}

/** Switches between a full session and a single question. */
export async function setMode(db: D1Database, user: string, sessionId: string, mode: Mode, now: number): Promise<'ok' | 'locked'> {
  const s = await loadState(db, user);
  const session = s.sessions.find((x) => x.id === sessionId);
  if (session?.status !== 'active') return 'locked';
  if (session.mode === mode) return 'ok';
  const items = s.items.filter((i) => i.sessionId === sessionId), pending = items.filter((i) => i.outcome === 'pending');
  const setTo = db.prepare(`UPDATE practice_session SET mode = ?, last_activity_at = ? WHERE id = ? AND status = 'active'`).bind(mode, now, sessionId);
  if (mode === 'low') {
    await db.batch([setTo, ...pending.slice(1).map((i) => db.prepare(`DELETE FROM session_item WHERE id = ? AND outcome = 'pending'`).bind(i.id))]);
    return 'ok';
  }
  if (items.length !== pending.length) return 'locked';
  const keep = pending[0]!;
  const picks = selectSession({ problems: poolOf(s), states: s.problemStates, attempts: s.attempts, seq: session.seq!, now, offset: offsetAt(s.settings.timezone, now), currentTopic: s.settings.currentTopic, mode });
  // Keep the question already on screen and fill the other places around it.
  const others = picks.filter((p) => p.problemId !== keep.problemId);
  const extra = others.length < picks.length ? others : others.filter((p) => p.slot !== keep.slot);
  await db.batch([setTo, ...extra.map((p, i) => db.prepare('INSERT INTO session_item (id, session_id, problem_id, slot, position) VALUES (?, ?, ?, ?, ?)').bind(crypto.randomUUID(), sessionId, p.problemId, p.slot, i + 1))]);
  return 'ok';
}
