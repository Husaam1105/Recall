import { describe, expect, it, vi } from 'vitest';
import { active, call, ctx, current, DAY, HOUR, onboard, raw, rate, setNow, subscribe } from './harness.ts';
import type { AppState } from '../../src/shared/types.ts';
import { publicKey, runReminders } from '../../src/worker/push.ts';

describe('access', () => {
  it('requires sign-in, an untampered cookie and the same origin', async () => {
    const good = ctx.cookie;
    ctx.cookie = ''; expect((await raw('GET', '/state')).status).toBe(401);
    ctx.cookie = good.slice(0, -1) + (good.endsWith('0') ? '1' : '0'); expect((await raw('GET', '/state')).status).toBe(401);
    ctx.cookie = good; expect((await raw('GET', '/state')).status).toBe(200);
    expect((await raw('POST', '/session/ensure', {}, { origin: 'https://evil.test' })).status).toBe(403);
    vi.setSystemTime(Date.now() + 181 * DAY); expect((await raw('GET', '/state')).status).toBe(401);
  });
  it('assistant endpoint needs its own token and exposes no practice content', async () => {
    const s = await onboard(); await rate(current(s)[0]!.id, 'red', { note: 'secret note' }); await call('POST', '/session/swap', { sessionId: active(s)!.id });
    expect((await raw('GET', '/assistant/status')).status).toBe(401);
    const r = await raw('GET', '/assistant/status', undefined, { cookie: '', authorization: 'Bearer robot' }), text = await r.text();
    expect(JSON.parse(text).activeSession).toMatchObject({ questions: 3, answered: 1 });
    expect(text).not.toMatch(/secret|"red"|contains-|climbing/);
    expect((await raw('GET', '/state', undefined, { cookie: '', authorization: 'Bearer robot' })).status).toBe(401);
  });
  it('rejects invalid input', async () => {
    const s = await onboard(), id = current(s)[0]!.id;
    await call('PUT', `/items/${id}/result`, { outcome: 'rated', attemptId: crypto.randomUUID(), rating: 'purple' }, 400);
    await call('PUT', '/items/does-not-exist/result', { outcome: 'skipped' }, 404);
    await call('PATCH', '/settings', { reminderMinutes: 5000 }, 400);
    await call('PATCH', '/problems/not-a-problem', { queued: true }, 404);
    await call('POST', '/push/subscribe', { endpoint: 'https://evil.test/x', keys: { p256dh: 'B'.repeat(87), auth: 'a'.repeat(22) } }, 400);
    expect((await raw('POST', '/session/finish', undefined)).status).toBe(400);
  });
});

describe('backup', () => {
  it('export then import restores identical state', async () => {
    let s = await onboard(); await rate(current(s)[0]!.id, 'yellow', { note: 'off by one', seconds: 600, revealed: true });
    await call('POST', '/session/finish', { sessionId: active(s)!.id }); await call('POST', '/session/ensure', {});
    await call('PATCH', '/settings', { reminderMinutes: 540, theme: 'dark', sessionSize: 2, difficulties: ['Medium'] }); await call('POST', '/session/swap', { sessionId: active(await call('GET', '/state'))!.id });
    const before = await call('GET', '/state'), file = await (await raw('GET', '/export')).json();
    await onboard(['Graphs']); await call('PATCH', '/settings', { theme: 'light' });
    const after = await call('POST', '/import', file);
    const sorted = (x: AppState) => ({ ...x, items: [...x.items].sort((p, q) => p.id.localeCompare(q.id)), problemStates: [...x.problemStates].sort((p, q) => p.problemId.localeCompare(q.problemId)) });
    expect(sorted(after)).toEqual(sorted(before));
  });
  it('a broken file changes nothing', async () => {
    const s = await onboard(); const file = await (await raw('GET', '/export')).json() as { items: { sessionId: string }[] };
    file.items[0]!.sessionId = 'missing-session';
    await call('POST', '/import', file, 400); await call('POST', '/import', { hello: 1 }, 400);
    expect(await call('GET', '/state')).toEqual(s);
  });
});

describe('reminders', () => {
  const send = vi.fn(async () => 1);
  const cron = async (from: string, days: number) => { send.mockClear(); const t0 = Date.parse(`${from}+05:30`); for (let t = t0; t < t0 + days * DAY; t += 6 * HOUR) { vi.setSystemTime(t); await runReminders(ctx.env, t, send); } return send.mock.calls.length; };
  it('sends at most two messages for a session I ignore, and creates nothing', async () => {
    await onboard(); await subscribe();
    expect(await cron('2026-12-02T11:00', 20)).toBe(2);
    expect((await call('GET', '/state')).sessions).toHaveLength(1);
  });
  it('swapping cannot earn extra messages', async () => {
    const s = await onboard(); await subscribe(); await cron('2026-12-02T11:00', 10);
    await call('POST', '/session/swap', { sessionId: active(s)!.id });
    expect(await cron('2026-12-13T11:00', 20)).toBe(0);
  });
  it('prepares the next session itself after a finished one, but not on the same day', async () => {
    const s = await onboard(); await subscribe(); for (const i of current(s)) await rate(i.id);
    await runReminders(ctx.env, Date.parse('2026-12-01T11:30+05:30'), send);
    expect((await call('GET', '/state')).sessions).toHaveLength(1);
    expect(await cron('2026-12-02T11:00', 20)).toBe(2);
    expect((await call('GET', '/state')).sessions).toHaveLength(2);
  });
  it('overlapping cron runs send once', async () => {
    await onboard(); await subscribe(); send.mockClear(); const t = Date.parse('2026-12-02T11:00+05:30');
    await Promise.all([1, 2, 3].map(() => runReminders(ctx.env, t, send))); expect(send).toHaveBeenCalledTimes(1);
  });
  it('pause and snooze', async () => {
    await onboard(); await subscribe();
    await call('PATCH', '/settings', { remindersPaused: true }); expect(await cron('2026-12-02T11:00', 3)).toBe(0);
    await call('PATCH', '/settings', { remindersPaused: false }); setNow('2026-12-05T10:00');
    await call('POST', '/push/snooze', { by: '3d' });
    expect(await cron('2026-12-05T11:00', 2)).toBe(0); expect(await cron('2026-12-08T11:00', 20)).toBe(2);
    await call('POST', '/push/snooze', { by: '1d' }, 409);
  });
  it('builds a real encrypted push request and forgets dead devices', async () => {
    const pair = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']) as CryptoKeyPair;
    const p256dh = Buffer.from(await crypto.subtle.exportKey('raw', pair.publicKey) as ArrayBuffer).toString('base64url');
    await call('POST', '/push/subscribe', { endpoint: 'https://fcm.googleapis.com/fcm/send/abc', keys: { p256dh, auth: Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString('base64url') } });
    const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: 201 }));
    expect(await call('POST', '/push/test')).toEqual({ sent: 1 });
    expect((fetch.mock.calls[0]![1]!.body as ArrayBuffer).byteLength).toBeGreaterThan(80);
    fetch.mockResolvedValue(new Response(null, { status: 410 })); await call('POST', '/push/test');
    fetch.mockRestore();
    expect((await call('GET', '/state')).push).toMatchObject({ devices: 0, publicKey: publicKey(ctx.env) });
    expect(Buffer.from(publicKey(ctx.env)!, 'base64url')).toHaveLength(65);
  });
});

it('each person can choose a list, and pause a problem', async () => {
  await onboard([]);
  let s = await call('PATCH', '/settings', { list: 'striver' });
  expect(s.settings.list).toBe('striver');
  await call('PATCH', '/settings', { list: 'made-up' }, 400);
  s = await call('PATCH', '/problems/two-sum', { queued: true });
  s = await call('PATCH', '/problems/two-sum', { paused: true });
  expect(s.problemStates.find((p) => p.problemId === 'two-sum')).toMatchObject({ paused: true, queuedAt: null });
  const saved = await call('GET', '/export');
  s = await call('POST', '/import', saved);
  expect(s.settings.list).toBe('striver'); expect(s.problemStates.find((p) => p.problemId === 'two-sum')!.paused).toBe(true);
  s = await call('PATCH', '/problems/two-sum', { queued: true });
  expect(s.problemStates.find((p) => p.problemId === 'two-sum')!.paused).toBe(false);
});
it('a backup made before lists existed still imports', async () => {
  await onboard(); const old = await call('GET', '/export') as unknown as { settings: { list?: string }; problemStates: { paused?: boolean }[] };
  delete old.settings.list; old.problemStates.forEach((p) => delete p.paused);
  expect((await call('POST', '/import', old)).settings.list).toBe('neetcode150');
});
