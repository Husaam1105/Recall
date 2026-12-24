import type { Context, MiddlewareHandler } from 'hono';
import { getCookie, setCookie } from 'hono/cookie';
import { OWNER, type App, type Env, type User } from './env.ts';

const COOKIE = '__Host-recall';
const LIFETIME = 180 * 86_400; // seconds
/** The most Cloudflare Workers allows for PBKDF2. */
const ROUNDS = 100_000;
const enc = new TextEncoder();
const hex = (b: ArrayBuffer | Uint8Array) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');

export const sha256 = async (s: string) => hex(await crypto.subtle.digest('SHA-256', enc.encode(s)));
/** Compares without leaking, through timing, how much of the value matched. */
export function sameText(a: string, b: string) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
async function hmac(value: string, secret: string) {
  if (!secret) throw new Error('SESSION_SECRET is not set');
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', key, enc.encode(value)));
}

/** Stored as salt:hash. The server secret goes in first, so a leaked database alone cannot be used to guess passwords. */
export async function hashPassword(env: Env, password: string, salt = hex(crypto.getRandomValues(new Uint8Array(16)))) {
  const key = await crypto.subtle.importKey('raw', enc.encode(await hmac(password.normalize('NFKC'), env.SESSION_SECRET)), 'PBKDF2', false, ['deriveBits']);
  return `${salt}:${hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode(salt), iterations: ROUNDS }, key, 256))}`;
}
export async function checkPassword(env: Env, password: string, stored: string | undefined) {
  // An unknown username does the same work, so response time does not reveal who has an account.
  const real = stored || `${'0'.repeat(32)}:${'0'.repeat(64)}`;
  return sameText(await hashPassword(env, password, real.split(':')[0]!), real) && !!stored;
}
/** Before sign-in the limit is per address, so nobody can lock someone else out by typing their username. The looser limit per username slows guessing from many addresses. */
export async function allowed(c: Context<App>, name?: string) {
  // In this order: a blocked address must not go on using up the username's allowance.
  if (!(await c.env.AUTH_LIMIT.limit({ key: c.req.header('cf-connecting-ip') ?? 'local' })).success) return false;
  return !name || (await c.env.NAME_LIMIT.limit({ key: name })).success;
}
/** Once signed in, each person has their own allowance that nobody else can use up. */
export const allowedMe = async (c: Context<App>, action: string) => (await c.env.AUTH_LIMIT.limit({ key: `${action}:${c.get('user').id}` })).success;

const cookieOptions = { httpOnly: true, secure: true, sameSite: 'Lax', path: '/' } as const;
/** The signature covers the password hash, so changing a password signs out every other device. */
const sign = (user: User, expires: string, env: Env) => hmac(`${user.id}.${expires}.${user.password}`, env.SESSION_SECRET);

export async function startSession(c: Context<App>, user: User) {
  const expires = String(Math.floor(Date.now() / 1000) + LIFETIME);
  setCookie(c, COOKIE, `${user.id}.${expires}.${await sign(user, expires, c.env)}`, { ...cookieOptions, maxAge: LIFETIME });
}
export const signOut = (c: Context) => setCookie(c, COOKIE, '', { ...cookieOptions, maxAge: 0 });

export const requireUser: MiddlewareHandler<App> = async (c, next) => {
  const [id, expires, mac] = (getCookie(c, COOKIE) ?? '').split('.');
  if (id && expires && mac && Number(expires) > Date.now() / 1000) {
    const user = await c.env.DB.prepare(`SELECT id, username, password FROM user WHERE id = ? AND password <> ''`).bind(id).first<User>();
    if (user && sameText(mac, await sign(user, expires, c.env))) { c.set('user', user); return next(); }
  }
  return c.json({ error: 'Sign in to continue' }, 401);
};
export const requireOwner: MiddlewareHandler<App> = async (c, next) => (c.get('user').id === OWNER ? next() : c.json({ error: 'Only the owner can do that' }, 403));
/** Rejects writes that come from another website. */
export const sameOrigin: MiddlewareHandler = async (c, next) => {
  if (c.req.method !== 'GET' && c.req.header('origin') !== new URL(c.req.url).origin) return c.json({ error: 'Request came from another site' }, 403);
  await next();
};
