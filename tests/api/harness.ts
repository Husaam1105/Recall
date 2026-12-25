import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, expect, vi } from 'vitest';
import { getPlatformProxy } from 'wrangler';
import { app } from '../../src/worker/index.ts';
import type { Env } from '../../src/worker/env.ts';
import type { AppState } from '../../src/shared/types.ts';
import { DP, listProblems } from '../../src/shared/problems.ts';

const hash = (s: string) => createHash('sha256').update(s).digest('hex');
export const ORIGIN = 'https://recall.test', HOUR = 3_600_000, DAY = 24 * HOUR;
let proxy: Awaited<ReturnType<typeof getPlatformProxy<Env>>>;
export const ctx = { env: null as unknown as Env, cookie: '', allow: true, busy: '', keys: [] as string[] };
const schema = ['0001_init', '0002_accounts', '0003_lists', '0004_plans', '0005_topics'].map((f) => readFileSync(`migrations/${f}.sql`, 'utf8')).join('\n').replace(/--.*$/gm, '').split(';').map((s) => s.trim()).filter(Boolean);

export const raw = (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) =>
  app.request(`${ORIGIN}/api${path}`, { method, headers: { origin: ORIGIN, 'content-type': 'application/json', cookie: ctx.cookie, ...headers }, body: body === undefined ? undefined : JSON.stringify(body) }, ctx.env);
export const call = async (method: string, path: string, body?: unknown, status = 200) => {
  const r = await raw(method, path, body), j = await r.json();
  expect(r.status, JSON.stringify(j).slice(0, 300)).toBe(status);
  return j as AppState & { error?: string };
};
/** Creates an account and returns its cookie, without switching to it. */
export const signUp = async (username: string, accessKey?: string, timezone = 'Asia/Kolkata') => {
  const r = await raw('POST', '/signup', { username, password: 'long enough password', accessKey, timezone });
  if (!r.ok) throw new Error(await r.text());
  return r.headers.get('set-cookie')!.split(';')[0]!;
};
export const active = (s: AppState) => s.sessions.find((x) => x.status === 'active');
export const current = (s: AppState) => s.items.filter((i) => i.sessionId === s.sessions.at(-1)!.id && i.outcome !== 'returned');
export const rate = (itemId: string, rating = 'green', extra = {}) => call('PUT', `/items/${itemId}/result`, { outcome: 'rated', attemptId: crypto.randomUUID(), rating, ...extra });
export const setNow = (iso: string) => vi.setSystemTime(Date.parse(`${iso}+05:30`));
export const onboard = (topics = ['Arrays & Hashing', 'Trees', 'Stack']) =>
  call('POST', '/onboarding', { currentTopic: DP, states: listProblems('neetcode150').filter((p) => topics.includes(p.topic)).map((p) => ({ problemId: p.id, knowledge: 'attempted' })) });
export const subscribe = () => call('POST', '/push/subscribe', { endpoint: 'https://fcm.googleapis.com/fcm/send/abc', keys: { p256dh: 'B'.repeat(87), auth: 'a'.repeat(22) } });

beforeAll(async () => {
  proxy = await getPlatformProxy<Env>({ persist: false });
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']) as CryptoKeyPair;
  ctx.env = { DB: proxy.env.DB, AUTH_LIMIT: { limit: async ({ key }: { key: string }) => { ctx.keys.push(key); return { success: ctx.allow }; } }, NAME_LIMIT: { limit: async ({ key }: { key: string }) => { ctx.keys.push(`name ${key}`); return { success: true }; } }, USER_LIMIT: { limit: async ({ key }: { key: string }) => ({ success: key !== ctx.busy }) }, SESSION_SECRET: 'secret', ASSETS: null as never, ACCESS_KEY_HASH: hash('key'), ASSISTANT_TOKEN_HASH: hash('robot'), VAPID_PRIVATE_JWK: JSON.stringify(await crypto.subtle.exportKey('jwk', pair.privateKey)) };
  await ctx.env.DB.batch(schema.map((s) => ctx.env.DB.prepare(s)));
});
afterAll(() => proxy.dispose());
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] }); setNow('2026-12-01T18:00');
  ctx.allow = true; ctx.busy = '';
  await ctx.env.DB.prepare('DELETE FROM user').run();
  ctx.cookie = '';
  ctx.cookie = await signUp('owner_1', 'key');
});
