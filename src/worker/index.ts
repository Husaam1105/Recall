import { Hono, type Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import type { z } from 'zod';
import * as schema from '../shared/schemas.ts';
import { DAY, offsetAt } from '../core/clock.ts';
import { snoozeUntil } from '../core/reminders.ts';
import { allowed, allowedMe, checkPassword, hashPassword, requireOwner, requireUser, sameOrigin, sameText, sha256, signOut, startSession } from './auth.ts';
import { changeSet, endSession, ensureSession, getActive, getSettings, loadState, setResult, type Change } from './db.ts';
import { OWNER, type App, type Env, type User } from './env.ts';
import { MAX_DEVICES, publicKey, runReminders, sendPush } from './push.ts';

type C = Context<App>;
const me = (c: C) => c.get('user').id;
class BadInput extends Error {}

async function read<T extends z.ZodType>(c: C, s: T): Promise<z.output<T>> {
  let json: unknown;
  try { json = await c.req.json(); } catch { throw new BadInput('Expected JSON'); }
  const r = s.safeParse(json);
  if (r.success) return r.data;
  const issue = r.error.issues[0]!;
  throw new BadInput(`${issue.path.length ? issue.path.join('.') + ': ' : ''}${issue.message}`);
}
const state = async (c: C) => {
  const { devices, ...s } = await loadState(c.env.DB, me(c));
  return c.json({ ...s, account: { username: c.get('user').username, owner: me(c) === OWNER }, push: { publicKey: publicKey(c.env), devices } });
};
const LOCKED = 'This session has already moved on. Reload to see the latest.';

export const app = new Hono<App>().basePath('/api');

app.onError((e, c) => {
  if (e instanceof BadInput) return c.json({ error: e.message }, 400);
  console.error(e);
  return c.json({ error: 'Something went wrong on the server. Nothing was saved.' }, 500);
});
app.notFound((c) => c.json({ error: 'Not found' }, 404));
app.use(async (c, next) => { await next(); c.header('Cache-Control', 'no-store'); c.header('X-Content-Type-Options', 'nosniff'); });

// Read-only status of the owner's practice, for a personal assistant. It has its own token and exposes no notes, ratings or problem names.
app.get('/assistant/status', async (c) => {
  const token = /^Bearer (.+)$/.exec(c.req.header('authorization') ?? '')?.[1];
  if (!c.env.ASSISTANT_TOKEN_HASH || !token || !sameText(await sha256(token), c.env.ASSISTANT_TOKEN_HASH)) return c.json({ error: 'Not authorised' }, 401);
  const since = (days: number) => `(SELECT COUNT(*) FROM practice_session WHERE user_id = '${OWNER}' AND status = 'completed' AND ended_at >= ${Date.now() - days * DAY})`;
  const row = (await c.env.DB.prepare(`SELECT ${since(7)} last7Days, ${since(30)} last30Days, (SELECT COUNT(*) FROM practice_session WHERE user_id = '${OWNER}' AND status = 'completed') completed,
    (SELECT MAX(a.created_at) FROM attempt a JOIN session_item i ON i.id = a.item_id JOIN practice_session s ON s.id = i.session_id WHERE s.user_id = '${OWNER}') lastPractisedAt`).first<Record<string, number | null>>())!;
  const active = await c.env.DB.prepare(`SELECT s.id, s.mode, COUNT(*) questions, SUM(i.outcome <> 'pending') answered FROM practice_session s JOIN session_item i ON i.session_id = s.id WHERE s.user_id = '${OWNER}' AND s.status = 'active' AND i.outcome <> 'returned' GROUP BY s.id`).first();
  return c.json({ activeSession: active ?? null, sessions: { completed: row.completed, last7Days: row.last7Days, last30Days: row.last30Days }, lastPractisedAt: row.lastPractisedAt && new Date(row.lastPractisedAt).toISOString() });
});

app.use(sameOrigin, bodyLimit({ maxSize: 10 * 1024 * 1024, onError: (c) => c.json({ error: 'That file is too large' }, 413) }));
const SLOW_DOWN = 'Too many tries. Wait a minute, then try again.';
const isTaken = (e: unknown) => /UNIQUE constraint failed: user\.username/i.test(String(e));

app.post('/signup', async (c) => {
  const b = await read(c, schema.signUpBody);
  if (!(await allowed(c))) return c.json({ error: SLOW_DOWN }, 429);
  // The access key claims the owner account, or recovers it if the password is lost.
  const owner = b.accessKey !== undefined;
  if (owner && !(c.env.ACCESS_KEY_HASH && sameText(await sha256(b.accessKey!), c.env.ACCESS_KEY_HASH))) return c.json({ error: 'That access key is not right' }, 403);
  const user: User = { id: owner ? OWNER : crypto.randomUUID(), username: b.username, password: await hashPassword(c.env, b.password) };
  try {
    await c.env.DB.batch([
      c.env.DB.prepare(`INSERT INTO user (id, username, password, created_at) VALUES (?1, ?2, ?3, ?4) ${owner ? 'ON CONFLICT (id) DO UPDATE SET username = ?2, password = ?3' : ''}`).bind(user.id, user.username, user.password, Date.now()),
      c.env.DB.prepare('INSERT OR IGNORE INTO settings (user_id, timezone) VALUES (?, ?)').bind(user.id, b.timezone),
    ]);
  } catch (e) { if (isTaken(e)) return c.json({ error: 'That username is taken' }, 409); throw e; }
  await startSession(c, user);
  return c.json({ ok: true });
});
app.post('/login', async (c) => {
  const b = await read(c, schema.loginBody);
  if (!(await allowed(c, b.username))) return c.json({ error: SLOW_DOWN }, 429);
  const user = await c.env.DB.prepare('SELECT id, username, password FROM user WHERE username = ?').bind(b.username).first<User>();
  if (!(await checkPassword(c.env, b.password, user?.password))) return c.json({ error: 'That username and password do not match' }, 401);
  await startSession(c, user!);
  return c.json({ ok: true });
});
app.post('/logout', (c) => { signOut(c); return c.json({ ok: true }); });

app.use(requireUser);
// Far above what anyone does by hand, so only scripts and runaway tabs meet it.
app.use(async (c, next) => (await c.env.USER_LIMIT.limit({ key: me(c) })).success ? next() : c.json({ error: 'Too many requests. Wait a minute, then try again.' }, 429));
app.post('/account/password', async (c) => {
  const b = await read(c, schema.passwordBody), user = c.get('user');
  if (!(await allowedMe(c, 'password'))) return c.json({ error: SLOW_DOWN }, 429);
  if (!(await checkPassword(c.env, b.current, user.password))) return c.json({ error: 'Your current password is not right' }, 403);
  const password = await hashPassword(c.env, b.next);
  await c.env.DB.prepare('UPDATE user SET password = ? WHERE id = ?').bind(password, user.id).run();
  await startSession(c, { ...user, password });
  return state(c);
});
app.post('/account/delete', async (c) => {
  const b = await read(c, schema.deleteBody), user = c.get('user');
  if (!(await allowedMe(c, 'password'))) return c.json({ error: SLOW_DOWN }, 429);
  if (!(await checkPassword(c.env, b.password, user.password))) return c.json({ error: 'That password is not right' }, 403);
  await c.env.DB.prepare('DELETE FROM user WHERE id = ?').bind(user.id).run(); // Everything else goes with it.
  signOut(c);
  return c.json({ ok: true });
});
app.post('/owner/reset-password', requireOwner, async (c) => {
  const { username } = await read(c, schema.usernameBody);
  const password = [...crypto.getRandomValues(new Uint8Array(12))].map((n) => 'abcdefghjkmnpqrstuvwxyz23456789ab'[n % 32]).join('');
  const r = await c.env.DB.prepare('UPDATE user SET password = ? WHERE username = ? AND id <> ?').bind(await hashPassword(c.env, password), username, OWNER).run();
  return r.meta.changes ? c.json({ password }) : c.json({ error: 'There is no other account with that username' }, 404);
});

app.get('/state', state);

const upsertStates = (db: D1Database, user: string, states: { problemId: string; knowledge: string }[]) =>
  db.prepare(`INSERT INTO problem_state (user_id, problem_id, knowledge) SELECT ?1, value ->> 'problemId', value ->> 'knowledge' FROM json_each(?2) WHERE true
    ON CONFLICT (user_id, problem_id) DO UPDATE SET knowledge = excluded.knowledge`).bind(user, JSON.stringify(states));

app.post('/onboarding', async (c) => {
  const b = await read(c, schema.onboardingBody);
  await c.env.DB.batch([upsertStates(c.env.DB, me(c), b.states), c.env.DB.prepare('UPDATE settings SET onboarded = 1, current_topic = ?, list = ? WHERE user_id = ?').bind(b.currentTopic, b.list, me(c))]);
  await ensureSession(c.env.DB, me(c), { byUser: true, now: Date.now() });
  return state(c);
});
app.post('/problems/statuses', async (c) => { await upsertStates(c.env.DB, me(c), (await read(c, schema.statusesBody)).states).run(); return state(c); });
app.patch('/problems/:id', async (c) => {
  const id = schema.statusesBody.shape.states.element.shape.problemId.safeParse(c.req.param('id'));
  if (!id.success) return c.json({ error: 'Unknown problem' }, 404);
  const b = await read(c, schema.problemPatch), now = Date.now();
  const db = c.env.DB, batch = [db.prepare(`INSERT OR IGNORE INTO problem_state (user_id, problem_id, knowledge) VALUES (?, ?, 'never')`).bind(me(c), id.data)];
  if (b.knowledge) batch.push(db.prepare('UPDATE problem_state SET knowledge = ? WHERE user_id = ? AND problem_id = ?').bind(b.knowledge, me(c), id.data));
  if (b.queued !== undefined) batch.push(db.prepare('UPDATE problem_state SET queued_at = ? WHERE user_id = ? AND problem_id = ?').bind(b.queued ? now : null, me(c), id.data));
  // Asking for a problem again also lifts a pause.
  const paused = b.paused ?? (b.queued ? false : undefined);
  if (paused !== undefined) batch.push(db.prepare('UPDATE problem_state SET paused = ?1, queued_at = CASE WHEN ?1 = 1 THEN NULL ELSE queued_at END WHERE user_id = ?2 AND problem_id = ?3').bind(Number(paused), me(c), id.data));
  await db.batch(batch);
  return state(c);
});

const COLUMNS = { currentTopic: 'current_topic', list: 'list', timezone: 'timezone', site: 'site', theme: 'theme', reminderMinutes: 'reminder_minutes', remindersPaused: 'reminders_paused', sessionSize: 'session_size', difficulties: 'difficulties', topics: 'topics' } as const;
app.patch('/settings', async (c) => {
  const entries = Object.entries(await read(c, schema.settingsPatch)) as [keyof typeof COLUMNS, string | number | boolean | string[]][];
  if (entries.length) await c.env.DB.prepare(`UPDATE settings SET ${entries.map(([k]) => `${COLUMNS[k]} = ?`).join(', ')} WHERE user_id = ?`).bind(...entries.map(([, v]) => (typeof v === 'boolean' ? Number(v) : Array.isArray(v) ? JSON.stringify(v) : v)), me(c)).run();
  return state(c);
});

const NOTHING = 'Nothing fits right now. Try another difficulty, topic or problem list.';
app.post('/session/ensure', async (c) => {
  if (!(await getSettings(c.env.DB, me(c))).onboarded) return c.json({ error: 'Finish setting up first' }, 409);
  const r = await ensureSession(c.env.DB, me(c), { byUser: true, now: Date.now() });
  return r === 'empty' ? c.json({ error: NOTHING }, 409) : state(c);
});
app.post('/session/finish', async (c) => { await endSession(c.env.DB, me(c), (await read(c, schema.sessionBody)).sessionId, Date.now()); return state(c); });
const change = async (c: C, sessionId: string, to: Change) => {
  const r = await changeSet(c.env.DB, me(c), sessionId, to, Date.now());
  return r === 'ok' ? state(c) : c.json({ error: r === 'empty' ? NOTHING : LOCKED }, 409);
};
app.post('/session/swap', async (c) => change(c, (await read(c, schema.sessionBody)).sessionId, 'swap'));
app.post('/session/previous', async (c) => change(c, (await read(c, schema.sessionBody)).sessionId, 'previous'));
// How many problems, how hard, and from which topics: for this session or a new one, and from now on if asked.
app.post('/session/plan', async (c) => {
  const { sessionId, remember, ...wish } = await read(c, schema.planBody), db = c.env.DB;
  if (!(await getSettings(db, me(c))).onboarded) return c.json({ error: 'Finish setting up first' }, 409);
  const r = sessionId ? await changeSet(db, me(c), sessionId, wish, Date.now()) : await ensureSession(db, me(c), { byUser: true, now: Date.now(), wish });
  if (r === 'empty' || r === 'locked') return c.json({ error: r === 'empty' ? NOTHING : LOCKED }, 409);
  if (remember) await db.prepare('UPDATE settings SET session_size = ?, difficulties = ?, topics = ? WHERE user_id = ?').bind(wish.size, JSON.stringify(wish.difficulties), JSON.stringify(wish.topics), me(c)).run();
  return state(c);
});
app.put('/items/:id/result', async (c) => {
  const r = await setResult(c.env.DB, me(c), c.req.param('id'), await read(c, schema.resultBody), Date.now());
  return r === 'ok' ? state(c) : r === 'missing' ? c.json({ error: 'That question no longer exists. Reload to continue.' }, 404) : c.json({ error: LOCKED }, 409);
});
app.patch('/attempts/:id', async (c) => {
  const b = await read(c, schema.attemptPatch);
  const r = await c.env.DB.prepare(`UPDATE attempt SET rating = COALESCE(?1, rating), note = COALESCE(?2, note), edited_at = ?3
    WHERE id = ?4 AND item_id IN (SELECT i.id FROM session_item i JOIN practice_session s ON s.id = i.session_id WHERE s.user_id = ?5)`).bind(b.rating ?? null, b.note ?? null, Date.now(), c.req.param('id'), me(c)).run();
  return r.meta.changes ? state(c) : c.json({ error: 'That attempt no longer exists' }, 404);
});

app.get('/export', async (c) => {
  const { devices: _, attempts, ...s } = await loadState(c.env.DB, me(c));
  return c.json({ app: 'recall', version: 1, exportedAt: Date.now(), ...s, attempts: attempts.map(({ sessionSeq: _s, position: _p, ...a }) => a) } satisfies schema.Backup);
});
app.post('/import', async (c) => {
  if (!(await allowedMe(c, 'import'))) return c.json({ error: SLOW_DOWN }, 429); // Before reading the file, which can be large.
  const b = await read(c, schema.backup), db = c.env.DB, user = me(c);
  const rows = (table: string, columns: Record<string, string>, data: object[]) =>
    db.prepare(`INSERT INTO ${table} (${Object.keys(columns).join(', ')}) SELECT ${Object.values(columns).map((k) => `value ->> '${k}'`).join(', ')} FROM json_each(?)`).bind(JSON.stringify(data));
  const s = b.settings, mine = <T extends object>(xs: T[]) => xs.map((x) => ({ ...x, userId: user }));
  // One atomic batch: either the whole backup replaces the current data or nothing changes.
  try { await db.batch([
    ...['practice_session', 'problem_state'].map((t) => db.prepare(`DELETE FROM ${t} WHERE user_id = ?`).bind(user)),
    db.prepare('UPDATE settings SET onboarded = ?, current_topic = ?, list = ?, timezone = ?, site = ?, theme = ?, reminder_minutes = ?, reminders_paused = ?, session_size = ?, difficulties = ?, topics = ? WHERE user_id = ?').bind(Number(s.onboarded), s.currentTopic, s.list, s.timezone, s.site, s.theme, s.reminderMinutes, Number(s.remindersPaused), s.sessionSize, JSON.stringify(s.difficulties), JSON.stringify(s.topics), user),
    rows('problem_state', { user_id: 'userId', problem_id: 'problemId', knowledge: 'knowledge', queued_at: 'queuedAt', paused: 'paused' }, mine(b.problemStates)),
    rows('practice_session', { id: 'id', user_id: 'userId', seq: 'seq', mode: 'mode', status: 'status', created_at: 'createdAt', last_activity_at: 'lastActivityAt', ended_at: 'endedAt', reminded_at: 'remindedAt', nudged_at: 'nudgedAt', snoozed_until: 'snoozedUntil', plan: 'plan' }, mine(b.sessions)),
    rows('session_item', { id: 'id', session_id: 'sessionId', problem_id: 'problemId', slot: 'slot', position: 'position', outcome: 'outcome', prev_knowledge: 'prevKnowledge' }, b.items),
    rows('attempt', { id: 'id', item_id: 'itemId', problem_id: 'problemId', rating: 'rating', original_rating: 'originalRating', mode: 'mode', note: 'note', seconds: 'seconds', revealed: 'revealed', created_at: 'createdAt', edited_at: 'editedAt' }, b.attempts),
  ]); } catch (e) {
    if (/UNIQUE constraint/i.test(String(e))) return c.json({ error: 'This backup belongs to another account here, so it was not imported.' }, 409);
    throw e;
  }
  return state(c);
});

app.post('/push/subscribe', async (c) => {
  if (!c.env.VAPID_PRIVATE_JWK) return c.json({ error: 'Notifications are not set up on this server' }, 409);
  const b = await read(c, schema.pushBody);
  // The newest devices win, so one account cannot use up the message budget everyone shares.
  await c.env.DB.batch([c.env.DB.prepare('INSERT INTO push_subscription (endpoint, p256dh, auth, created_at, user_id) VALUES (?1, ?2, ?3, ?4, ?5) ON CONFLICT (endpoint) DO UPDATE SET p256dh = ?2, auth = ?3, created_at = ?4, user_id = ?5').bind(b.endpoint, b.keys.p256dh, b.keys.auth, Date.now(), me(c)),
    c.env.DB.prepare('DELETE FROM push_subscription WHERE user_id = ?1 AND rowid NOT IN (SELECT rowid FROM push_subscription WHERE user_id = ?1 ORDER BY created_at DESC, rowid DESC LIMIT ?2)').bind(me(c), MAX_DEVICES)]);
  return state(c);
});
app.post('/push/unsubscribe', async (c) => { await c.env.DB.prepare('DELETE FROM push_subscription WHERE endpoint = ? AND user_id = ?').bind((await read(c, schema.unsubscribeBody)).endpoint, me(c)).run(); return state(c); });
app.post('/push/test', async (c) => {
  if (!c.env.VAPID_PRIVATE_JWK) return c.json({ error: 'Notifications are not set up on this server' }, 409);
  if (!(await allowedMe(c, 'test'))) return c.json({ error: SLOW_DOWN }, 429);
  return c.json({ sent: await sendPush(c.env, me(c), { title: 'Recall', body: 'Reminders are working on this device.', url: '/' }) });
});
app.post('/push/snooze', async (c) => {
  const b = await read(c, schema.snoozeBody), active = await getActive(c.env.DB, me(c));
  if (!active || (b.sessionId && b.sessionId !== active.id) || active.nudgedAt !== null) return c.json({ error: 'There is no reminder left to snooze' }, 409);
  const s = await getSettings(c.env.DB, me(c)), until = snoozeUntil(Date.now(), b.by, s.reminderMinutes, offsetAt(s.timezone, Date.now()));
  await c.env.DB.prepare('UPDATE practice_session SET snoozed_until = ? WHERE id = ?').bind(until, active.id).run();
  return state(c);
});

export default {
  fetch: app.fetch,
  async scheduled(event, env) { await runReminders(env, event.scheduledTime); },
} satisfies ExportedHandler<Env>;
