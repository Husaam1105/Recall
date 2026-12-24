import { DAY, HOUR, localDay, localMinutes, localTime } from './clock.ts';
import type { Session, Settings } from '../shared/types.ts';

export type ReminderAction = 'none' | 'remind' | 'nudge';
/** A late cron run may still send within this window; after it, that day's reminder is dropped. */
const WINDOW = 2 * HOUR;
export const NUDGE_AFTER = 72 * HOUR;

export function inReminderWindow(now: number, reminderMinutes: number, offset: number) {
  return (localMinutes(now, offset) - reminderMinutes + 1440) % 1440 < WINDOW / 60_000;
}

/** At most one reminder and one nudge per session, ever. */
export function decideReminder(s: Pick<Session, 'status' | 'lastActivityAt' | 'remindedAt' | 'nudgedAt' | 'snoozedUntil'>, settings: Pick<Settings, 'reminderMinutes' | 'remindersPaused'>, now: number, offset: number): ReminderAction {
  if (settings.remindersPaused || s.status !== 'active' || (s.remindedAt !== null && s.nudgedAt !== null)) return 'none';
  const next = s.remindedAt === null ? 'remind' : 'nudge';
  if (s.snoozedUntil !== null) {
    if (now < s.snoozedUntil) return 'none';
    return now < s.snoozedUntil + WINDOW || inReminderWindow(now, settings.reminderMinutes, offset) ? next : 'none';
  }
  if (!inReminderWindow(now, settings.reminderMinutes, offset)) return 'none';
  // A window that opened late last night still belongs to yesterday.
  const windowDay = localDay(now, offset) - (localMinutes(now, offset) < settings.reminderMinutes ? 1 : 0);
  if (next === 'remind') return s.lastActivityAt !== null && localDay(s.lastActivityAt, offset) >= windowDay ? 'none' : 'remind';
  return now - Math.max(s.remindedAt!, s.lastActivityAt ?? 0) >= NUDGE_AFTER ? 'nudge' : 'none';
}

export type SnoozeFor = '3h' | '1d' | '3d' | '7d';
export function snoozeUntil(now: number, by: SnoozeFor, reminderMinutes: number, offset: number) {
  return by === '3h' ? now + DAY / 8 : localTime(now, parseInt(by), reminderMinutes, offset);
}
