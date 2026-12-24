import { buildPushHTTPRequest } from '@pushforge/builder';
import { decideReminder, inReminderWindow } from '../core/reminders.ts';
import { localDay, offsetAt } from '../core/clock.ts';
import type { Session } from '../shared/types.ts';
import { ensureSession, getActive } from './db.ts';
import type { Env } from './env.ts';

interface Message { title: string; body: string; url: string; sessionId?: string }
interface Subscription { endpoint: string; p256dh: string; auth: string }

/** The public half of the VAPID key, in the form browsers expect. */
export function publicKey(env: Env): string | null {
  if (!env.VAPID_PRIVATE_JWK) return null;
  const { x, y } = JSON.parse(env.VAPID_PRIVATE_JWK) as { x: string; y: string };
  const raw = (s: string) => atob(s.replace(/-/g, '+').replace(/_/g, '/'));
  return btoa('\x04' + raw(x) + raw(y)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export const MAX_DEVICES = 5;
/** Sends to all of one person's devices and forgets devices that have unsubscribed. Returns how many accepted it. */
export async function sendPush(env: Env, user: string, message: Message): Promise<number> {
  const { results } = await env.DB.prepare('SELECT endpoint, p256dh, auth FROM push_subscription WHERE user_id = ? ORDER BY created_at DESC LIMIT ?').bind(user, MAX_DEVICES).all<Subscription>();
  const privateJWK = JSON.parse(env.VAPID_PRIVATE_JWK!);
  const sent = await Promise.all(results.map(async (s) => {
    try {
      const req = await buildPushHTTPRequest({
        privateJWK, subscription: { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
        message: { payload: { ...message }, adminContact: env.VAPID_CONTACT ?? 'mailto:recall@example.com', options: { ttl: 6 * 3600, urgency: 'normal' } },
      });
      const res = await fetch(req.endpoint, { method: 'POST', headers: req.headers, body: req.body });
      if (res.status === 404 || res.status === 410) await env.DB.prepare('DELETE FROM push_subscription WHERE endpoint = ?').bind(s.endpoint).run();
      else if (!res.ok) console.error('Push service refused a message:', res.status);
      return res.ok;
    } catch (e) { console.error('Push failed:', e instanceof Error ? e.message : e); return false; }
  }));
  return sent.filter(Boolean).length;
}

interface Waiting {
  userId: string; devices: number; timezone: string; reminderMinutes: number; lastEndedAt: number | null;
  id: string | null; status: Session['status']; lastActivityAt: number | null; remindedAt: number | null; nudgedAt: number | null; snoozedUntil: number | null;
}
/** Keeps one run inside the free plan's limits. Anyone left over is picked up 15 minutes later, within the two-hour window. The order is random, so nobody is always last. */
export const PER_RUN = 6;
const DEVICES_PER_RUN = 12;

/** Runs every 15 minutes. Never looks at missed days: each person only ever has one active session. */
export async function runReminders(env: Env, now: number, send: typeof sendPush = sendPush): Promise<number> {
  if (!env.VAPID_PRIVATE_JWK) return 0;
  const { results } = await env.DB.prepare(`SELECT u.user_id userId, u.timezone, u.reminder_minutes reminderMinutes,
      (SELECT COUNT(*) FROM push_subscription WHERE user_id = u.user_id) devices,
      s.id, s.status, s.last_activity_at lastActivityAt, s.reminded_at remindedAt, s.nudged_at nudgedAt, s.snoozed_until snoozedUntil,
      (SELECT MAX(ended_at) FROM practice_session WHERE user_id = u.user_id) lastEndedAt
    FROM settings u LEFT JOIN practice_session s ON s.user_id = u.user_id AND s.status = 'active'
    WHERE u.onboarded = 1 AND u.reminders_paused = 0 AND (s.nudged_at IS NULL OR s.reminded_at IS NULL)
      AND EXISTS (SELECT 1 FROM push_subscription WHERE user_id = u.user_id)
    ORDER BY RANDOM()`).all<Waiting>();

  const offsets = new Map<string, number>();
  let sent = 0, devices = 0;
  for (const w of results) try {
    if (sent >= PER_RUN) break;
    if (sent > 0 && devices + w.devices > DEVICES_PER_RUN) continue; // Someone with fewer devices may still fit.
    const offset = offsets.get(w.timezone) ?? offsetAt(w.timezone, now);
    offsets.set(w.timezone, offset);
    if (!w.id) {
      if (!inReminderWindow(now, w.reminderMinutes, offset)) continue;
      if (w.lastEndedAt !== null && localDay(w.lastEndedAt, offset) === localDay(now, offset)) continue;
      await ensureSession(env.DB, w.userId, { byUser: false, now });
      const session = await getActive(env.DB, w.userId);
      if (!session) continue;
      Object.assign(w, session);
    }
    const action = decideReminder(w, { reminderMinutes: w.reminderMinutes, remindersPaused: false }, now, offset);
    if (action === 'none') continue;

    // Claim before sending: a failure can lose a reminder but can never send it twice.
    const column = action === 'remind' ? 'reminded_at' : 'nudged_at';
    const claim = await env.DB.prepare(`UPDATE practice_session SET ${column} = ?, snoozed_until = NULL WHERE id = ? AND status = 'active' AND ${column} IS NULL`).bind(now, w.id).run();
    if (claim.meta.changes !== 1) continue;
    sent++; devices += w.devices;
    await send(env, w.userId, {
      title: 'Recall',
      body: action === 'remind' ? 'Your next session is ready.' : 'Whenever you like: one question, about 10 minutes.',
      url: `/?session=${w.id}`, sessionId: w.id!,
    });
  } catch (e) { console.error('A reminder failed:', e instanceof Error ? e.message : e); } // One person's problem must not stop the rest.
  return sent;
}
