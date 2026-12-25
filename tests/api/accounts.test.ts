import { describe, expect, it, vi } from 'vitest';
import { active, call, ctx, current, DAY, onboard, rate, raw, signUp, subscribe } from './harness.ts';
import { PER_RUN, runReminders } from '../../src/worker/push.ts';

const as = async <T>(cookie: string, f: () => Promise<T>) => { const old = ctx.cookie; ctx.cookie = cookie; try { return await f(); } finally { ctx.cookie = old; } };
const status = async (method: string, path: string, body?: unknown) => (await raw(method, path, body)).status;
const PASSWORD = 'long enough password';

describe('sign-up and sign-in', () => {
  it('is open to anyone with a free username and a decent password', async () => {
    const good = { username: 'Asha_1', password: PASSWORD, timezone: 'Europe/London' };
    expect(await status('POST', '/signup', { ...good, accessKey: 'wrong' })).toBe(403);
    expect(await status('POST', '/signup', { ...good, password: 'short' })).toBe(400);
    expect(await status('POST', '/signup', { ...good, username: 'a b' })).toBe(400);
    expect(await status('POST', '/signup', { ...good, timezone: 'Mars/Base' })).toBe(400);
    expect(await status('POST', '/signup', good)).toBe(200);
    expect(await status('POST', '/signup', { ...good, username: 'ASHA_1' })).toBe(409);
    expect(await status('POST', '/signup', { ...good, username: 'ravi', accessKey: '' })).toBe(403);
    expect((await as(await signUp('meera'), () => call('GET', '/state'))).account.owner).toBe(false);
  });
  it('signs in with the right password only, and never stores it', async () => {
    await signUp('asha');
    expect(await status('POST', '/login', { username: ' Asha ', password: PASSWORD })).toBe(200);
    const [wrong, unknown] = await Promise.all([raw('POST', '/login', { username: 'asha', password: 'nope' }), raw('POST', '/login', { username: 'nobody', password: 'nope' })]);
    expect([wrong.status, unknown.status]).toEqual([401, 401]); expect(await wrong.text()).toBe(await unknown.text());
    expect(JSON.stringify((await ctx.env.DB.prepare('SELECT * FROM user').all()).results)).not.toContain(PASSWORD);
    ctx.allow = false; expect(await status('POST', '/login', { username: 'asha', password: PASSWORD })).toBe(429);
  });
  it('a blocked address does not count against the username', async () => {
    await signUp('asha'); ctx.keys.length = 0; const body = { username: 'asha', password: PASSWORD };
    ctx.allow = false; expect(await status('POST', '/login', body)).toBe(429); expect(ctx.keys).not.toContain('name asha');
    ctx.allow = true; expect(await status('POST', '/login', body)).toBe(200); expect(ctx.keys).toContain('name asha');
  });
  it('strangers cannot use up someone\'s sign-in allowance', async () => {
    await signUp('asha'); ctx.keys.length = 0;
    await status('POST', '/login', { username: 'asha', password: 'nope' }); expect(ctx.keys).toEqual(['local', 'name asha']);
    await status('POST', '/account/password', { current: 'nope', next: 'another long one' }); expect(ctx.keys.at(-1)).toBe('password:owner');
  });
  it('slows down one busy person without touching anyone else, and guards imports more tightly', async () => {
    const asha = await signUp('asha'); ctx.busy = 'owner';
    for (const [method, path] of [['GET', '/state'], ['GET', '/export'], ['PATCH', '/settings'], ['POST', '/session/swap'], ['POST', '/import']] as const) expect(await status(method, path, method === 'GET' ? undefined : {})).toBe(429);
    expect(await as(asha, () => status('GET', '/state'))).toBe(200);
    ctx.busy = ''; expect(await status('GET', '/state')).toBe(200);
    ctx.allow = false; expect(await status('POST', '/import', {})).toBe(429); expect(ctx.keys.at(-1)).toBe('import:owner'); expect(await status('GET', '/state')).toBe(200);
  });
  it('keeps only the five newest devices', async () => {
    for (let i = 0; i < 7; i++) await call('POST', '/push/subscribe', { endpoint: `https://fcm.googleapis.com/fcm/send/d${i}`, keys: { p256dh: 'B'.repeat(87), auth: 'a'.repeat(22) } });
    const { results } = await ctx.env.DB.prepare('SELECT endpoint FROM push_subscription ORDER BY rowid').all<{ endpoint: string }>();
    expect(results.map((r) => r.endpoint.slice(-2))).toEqual(['d2', 'd3', 'd4', 'd5', 'd6']);
  });
  it('a claimed-by-nobody owner account cannot be signed into', async () => {
    await ctx.env.DB.prepare("UPDATE user SET username = 'ghost', password = '' WHERE id = 'owner'").run();
    expect(await status('POST', '/login', { username: 'ghost', password: '' })).toBe(401);
  });
  it('changing a password signs out other devices but not this one', async () => {
    const phone = ctx.cookie;
    expect(await status('POST', '/account/password', { current: 'wrong', next: 'another long one' })).toBe(403);
    const r = await raw('POST', '/account/password', { current: PASSWORD, next: 'another long one' });
    expect(r.status).toBe(200);
    expect(await as(phone, () => status('GET', '/state'))).toBe(401);
    expect(await as(r.headers.get('set-cookie')!.split(';')[0]!, () => status('GET', '/state'))).toBe(200);
  });
  it('the owner can reset passwords; nobody else can', async () => {
    const asha = await signUp('asha');
    expect(await as(asha, () => status('POST', '/owner/reset-password', { username: 'owner_1' }))).toBe(403);
    const { password } = await (await raw('POST', '/owner/reset-password', { username: 'asha' })).json() as { password: string };
    expect(await as(asha, () => status('GET', '/state'))).toBe(401);
    expect(await status('POST', '/login', { username: 'asha', password })).toBe(200);
    expect(await status('POST', '/owner/reset-password', { username: 'owner_1' })).toBe(404);
  });
  it('the access key recovers the owner account and keeps its data', async () => {
    const before = await onboard();
    const recovered = await as('', () => signUp('new_name', 'key'));
    const after = await as(recovered, () => call('GET', '/state'));
    expect(after.account).toEqual({ username: 'new_name', owner: true }); expect(after.items).toEqual(before.items);
  });
});

describe('people cannot reach each other', () => {
  it('every route refuses or ignores another person\'s ids', async () => {
    let mine = await onboard(); mine = await rate(current(mine)[0]!.id, 'red', { note: 'private' }); await subscribe();
    const asha = await signUp('asha'), sessionId = active(mine)!.id, item = current(mine)[1]!.id, attempt = mine.attempts[0]!.id;
    await as(asha, async () => {
      const s = await call('GET', '/state');
      expect([s.attempts, s.sessions, s.items, s.problemStates, s.push.devices, s.settings.onboarded, s.account.owner]).toEqual([[], [], [], [], 0, false, false]);
      await onboard(['Graphs']);
      expect(await status('PUT', `/items/${item}/result`, { outcome: 'skipped' })).toBe(404);
      expect(await status('PATCH', `/attempts/${attempt}`, { rating: 'green' })).toBe(404);
      expect(await status('POST', '/session/plan', { sessionId, size: 1, difficulties: [] })).toBe(409);
      expect(await status('POST', '/push/snooze', { by: '1d', sessionId })).toBe(409);
      await call('POST', '/session/finish', { sessionId });
      for (const p of ['swap', 'previous']) await call('POST', `/session/${p}`, { sessionId }, 409);
      await call('PATCH', '/settings', { theme: 'dark', currentTopic: 'Graphs' });
      await call('PATCH', '/problems/two-sum', { knowledge: 'confident', queued: true });
      await call('POST', '/push/unsubscribe', { endpoint: 'https://fcm.googleapis.com/fcm/send/abc' });
      expect(await (await raw('GET', '/export')).text()).not.toContain('private');
    });
    const file = await (await raw('GET', '/export')).json();
    expect(await as(asha, () => status('POST', '/import', file))).toBe(409);
    expect(await call('GET', '/state')).toEqual(mine.push.devices ? mine : { ...mine, push: { ...mine.push, devices: 1 } });
    expect(await as(asha, async () => (await call('GET', '/state')).settings.currentTopic)).toBe('Graphs');
  });
  it('deleting an account needs the password and removes only that person', async () => {
    const mine = await onboard(), asha = await signUp('asha');
    await as(asha, async () => {
      const s = await onboard(); await rate(current(s)[0]!.id);
      expect(await status('POST', '/account/delete', { password: 'nope' })).toBe(403);
      expect(await status('POST', '/account/delete', { password: PASSWORD })).toBe(200);
      expect(await status('GET', '/state')).toBe(401);
    });
    expect(await call('GET', '/state')).toEqual(mine);
    for (const [t, n] of [['user', 1], ['settings', 1], ['practice_session', 1], ['session_item', 3], ['attempt', 0]] as const) expect((await ctx.env.DB.prepare(`SELECT COUNT(*) n FROM ${t}`).first())!.n, t).toBe(n);
  });
});

describe('personal set-up', () => {
  it('a beginner starts at the first Arrays problems', async () => {
    const s = await call('POST', '/onboarding', { currentTopic: 'Arrays & Hashing', states: [] });
    expect(current(s).map((i) => i.problemId)).toEqual(['contains-duplicate', 'valid-anagram', 'two-sum']);
  });
  it('reminds each person at 11:00 where they live, in bounded batches', async () => {
    const send = vi.fn(async (_env: unknown, _user: string) => 1), people: string[] = [];
    for (let i = 0; i < PER_RUN + 2; i++) {
      const c = await signUp(`user_${i}`, undefined, i === 0 ? 'Europe/London' : 'Asia/Kolkata');
      await as(c, async () => { await onboard(); await call('POST', '/push/subscribe', { endpoint: `https://fcm.googleapis.com/fcm/send/${i}`, keys: { p256dh: 'B'.repeat(87), auth: 'a'.repeat(22) } }); });
      people.push(((await ctx.env.DB.prepare('SELECT id FROM user WHERE username = ?').bind(`user_${i}`).first())!.id) as string);
    }
    const t = Date.parse('2026-12-02T11:00+05:30');
    expect(await runReminders(ctx.env, t, send)).toBe(PER_RUN);
    expect(await runReminders(ctx.env, t + 900_000, send)).toBe(1);
    expect(send.mock.calls.map((x) => x[1])).not.toContain(people[0]);
    expect(await runReminders(ctx.env, Date.parse('2026-12-02T11:00Z'), send)).toBe(1);
    expect(send.mock.calls.at(-1)![1]).toBe(people[0]);
    expect(new Set(send.mock.calls.map((x) => x[1])).size).toBe(PER_RUN + 2);
    expect(DAY).toBe(86_400_000);
  });
  it('people with many devices do not hold up everyone else', async () => {
    const send = vi.fn(async (_env: unknown, _user: string) => 1);
    for (const [i, devices] of [5, 5, 5, 1].entries()) await as(await signUp(`user_${i}`), async () => {
      await onboard(); for (let d = 0; d < devices; d++) await call('POST', '/push/subscribe', { endpoint: `https://fcm.googleapis.com/fcm/send/${i}-${d}`, keys: { p256dh: 'B'.repeat(87), auth: 'a'.repeat(22) } });
    });
    const t = Date.parse('2026-12-02T11:00+05:30'), single = (await ctx.env.DB.prepare("SELECT id FROM user WHERE username = 'user_3'").first())!.id;
    expect(await runReminders(ctx.env, t, send)).toBe(3); expect(send.mock.calls.map((x) => x[1])).toContain(single); // whatever the order
    expect(await runReminders(ctx.env, t + 900_000, send)).toBe(1);
  });
});
