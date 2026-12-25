import { z } from 'zod';
import { PATTERNS, problemById, PROBLEMS } from './problems.ts';

const id = z.string().regex(/^[A-Za-z0-9-]{8,64}$/);
const problemId = z.string().refine((s) => problemById.has(s), 'Unknown problem');
const time = z.number().int().min(0).max(8.64e15);
const maybeTime = time.nullable();
const topic = z.string().refine((s) => s === '' || PATTERNS.includes(s), 'Unknown topic');
const timezone = z.string().max(60).refine((s) => { try { new Intl.DateTimeFormat('en', { timeZone: s }); return true; } catch { return false; } }, 'Unknown time zone');
export const rating = z.enum(['green', 'yellow', 'red']);
export const knowledge = z.enum(['never', 'attempted', 'confident']);
const list = z.enum(['blind75', 'neetcode150', 'neetcode250', 'striver', 'bigtech', 'all']);
const mode = z.enum(['normal', 'low']);
const note = z.string().max(4000);
const size = z.number().int().min(1).max(5);
const difficulties = z.array(z.enum(['Easy', 'Medium', 'Hard'])).max(3).transform((d) => { const all = [...new Set(d)]; return all.length === 3 ? [] : all; });
const topics = z.array(z.string().refine((s) => PATTERNS.includes(s), 'Unknown topic')).max(PATTERNS.length).transform((t) => { const all = PATTERNS.filter((x) => t.includes(x)); return all.length === PATTERNS.length ? [] : all; });

const username = z.string().trim().toLowerCase().regex(/^[a-z0-9_]{3,24}$/, 'Use 3 to 24 letters, numbers or underscores');
const password = z.string().min(10, 'Use at least 10 characters').max(200);
export const signUpBody = z.object({ username, password, accessKey: z.string().trim().max(200).optional(), timezone });
export const loginBody = z.object({ username: z.string().trim().toLowerCase().max(200), password: z.string().max(200) });
export const passwordBody = z.object({ current: z.string().max(200), next: password });
export const usernameBody = z.object({ username });
export const deleteBody = z.object({ password: z.string().max(200) });
export const sessionBody = z.object({ sessionId: id });
export const planBody = z.object({ sessionId: id.optional(), size, difficulties, topics: topics.default([]), remember: z.boolean().default(false) });
export const resultBody = z.discriminatedUnion('outcome', [
  z.object({ outcome: z.literal('rated'), attemptId: id, rating, note: note.default(''), seconds: z.number().int().min(0).max(86400).nullable().default(null), revealed: z.boolean().default(false) }),
  z.object({ outcome: z.enum(['pending', 'skipped', 'not_seen']) }),
]);
export const attemptPatch = z.object({ rating: rating.optional(), note: note.optional() }).refine((v) => v.rating || v.note !== undefined, 'Nothing to change');
export const settingsPatch = z.object({
  currentTopic: topic, list, timezone, site: z.enum(['neetcode', 'leetcode']), theme: z.enum(['system', 'light', 'dark']),
  reminderMinutes: z.number().int().min(0).max(1439), remindersPaused: z.boolean(), sessionSize: size, difficulties, topics,
}).partial();
export const problemPatch = z.object({ knowledge: knowledge.optional(), queued: z.boolean().optional(), paused: z.boolean().optional() });
const states = z.array(z.object({ problemId, knowledge })).max(PROBLEMS.length);
export const onboardingBody = z.object({ currentTopic: topic, list: list.default('neetcode150'), states });
export const statusesBody = z.object({ states });
export const pushBody = z.object({
  // Only real push services, so the server can never be pointed at an arbitrary address.
  endpoint: z.url({ protocol: /^https$/ }).max(1000).refine((u) => /(^|\.)(googleapis\.com|push\.services\.mozilla\.com|push\.apple\.com|notify\.windows\.com)$/.test(new URL(u).hostname), 'Unknown push service'),
  keys: z.object({ p256dh: z.string().min(80).max(100), auth: z.string().min(16).max(40) }),
});
export const unsubscribeBody = z.object({ endpoint: z.string().max(1000) });
export const snoozeBody = z.object({ by: z.enum(['3h', '1d', '3d', '7d']), sessionId: id.optional() });

export const backup = z.object({
  app: z.literal('recall'), version: z.literal(1), exportedAt: time,
  settings: settingsPatch.required().extend({ onboarded: z.boolean(), timezone: timezone.default('Asia/Kolkata'), list: list.default('neetcode150'), sessionSize: size.default(3), difficulties: difficulties.default([]), topics: topics.default([]) }),
  problemStates: z.array(z.object({ problemId, knowledge, queuedAt: maybeTime, paused: z.boolean().default(false) })).max(PROBLEMS.length),
  sessions: z.array(z.object({ id, seq: z.number().int().min(1).nullable(), mode, status: z.enum(['active', 'completed', 'closed']), createdAt: time, lastActivityAt: maybeTime, endedAt: maybeTime, remindedAt: maybeTime, nudgedAt: maybeTime, snoozedUntil: maybeTime,
    plan: z.object({ size: z.number().int().min(0).max(5), difficulties, topics: topics.default([]), sets: z.array(z.array(id).max(100)).max(5000), at: z.number().int().min(0).max(5000) }).default({ size: 0, difficulties: [], topics: [], sets: [], at: 0 }) })).max(20000),
  items: z.array(z.object({ id, sessionId: id, problemId, slot: z.enum(['A', 'B', 'C']), position: z.number().int().min(0).max(99999), outcome: z.enum(['pending', 'rated', 'skipped', 'not_seen', 'released', 'returned']), prevKnowledge: knowledge.nullable() })).max(60000),
  attempts: z.array(z.object({ id, itemId: id, problemId, mode, rating, originalRating: rating, note, seconds: z.number().int().nullable(), revealed: z.boolean(), createdAt: time, editedAt: maybeTime })).max(60000),
}).superRefine((b, ctx) => {
  const bad = (message: string) => ctx.addIssue({ code: 'custom', message });
  const unique = (xs: unknown[], what: string) => { if (new Set(xs).size !== xs.length) bad(`Duplicate ${what}`); };
  unique(b.sessions.map((s) => s.id), 'session'); unique(b.items.map((i) => i.id), 'question'); unique(b.attempts.map((a) => a.id), 'attempt');
  unique(b.attempts.map((a) => a.itemId), 'attempt for one question'); unique(b.problemStates.map((s) => s.problemId), 'problem');
  unique(b.sessions.flatMap((s) => (s.seq === null ? [] : [s.seq])), 'session number');
  if (b.sessions.filter((s) => s.status === 'active').length > 1) bad('More than one active session');
  if (b.sessions.some((s) => (s.status === 'closed') !== (s.seq === null))) bad('Session number does not match its status');
  const sessions = new Set(b.sessions.map((s) => s.id)), items = new Map(b.items.map((i) => [i.id, i]));
  if (b.items.some((i) => !sessions.has(i.sessionId))) bad('A question belongs to a missing session');
  if (b.attempts.some((a) => items.get(a.itemId)?.problemId !== a.problemId || items.get(a.itemId)?.outcome !== 'rated')) bad('An attempt does not match its question');
  if (b.items.filter((i) => i.outcome === 'rated').length !== b.attempts.length) bad('A rated question has no attempt');
});
export type Backup = z.infer<typeof backup>;
