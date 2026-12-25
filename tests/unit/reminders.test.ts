import { describe, expect, it } from 'vitest';
import { decideReminder, snoozeUntil } from '../../src/core/reminders.ts';
import type { Session, Settings } from '../../src/shared/types.ts';
const ist = (s: string) => Date.parse(`${s}+05:30`);
const settings: Settings = { onboarded: true, list: 'neetcode150', currentTopic: 'x', timezone: 'Asia/Kolkata', site: 'neetcode', theme: 'system', reminderMinutes: 660, remindersPaused: false, sessionSize: 3, difficulties: [], topics: [] };
const session = (o: Partial<Session> = {}): Session => ({ id: 's', seq: 1, mode: 'normal', status: 'active', createdAt: ist('2026-12-01T20:00'), lastActivityAt: ist('2026-12-01T20:00'), endedAt: null, remindedAt: null, nudgedAt: null, snoozedUntil: null, plan: { size: 0, difficulties: [], topics: [], sets: [], at: 0 }, ...o });
/** Runs the cron every 15 minutes, like production. */
function run(s: Session, from: string, days: number, set = settings) {
  const sent: string[] = []; s = { ...s };
  for (let t = ist(from); t < ist(from) + days * 86_400_000; t += 900_000) {
    const a = decideReminder(s, set, t, 330);
    if (a === 'none') continue;
    a === 'remind' ? (s.remindedAt = t) : (s.nudgedAt = t); s.snoozedUntil = null;
    sent.push(`${a} ${new Date(t + 19_800_000).toISOString().slice(5, 16)}`);
  }
  return sent;
}
describe('reminders', () => {
  it('one at the next 11:00, one nudge 72 hours later, then silence', () => {
    expect(run(session(), '2026-12-01T20:00', 60)).toEqual(['remind 12-02T11:00', 'nudge 12-05T11:00']);
  });
  it('stays quiet on a day I already practised', () => {
    expect(run(session({ lastActivityAt: ist('2026-12-02T09:00') }), '2026-12-02T09:00', 1)).toEqual([]);
  });
  it('coming back delays the nudge', () => {
    expect(run(session({ remindedAt: ist('2026-12-02T11:00'), lastActivityAt: ist('2026-12-04T18:00') }), '2026-12-04T18:00', 30)).toEqual(['nudge 12-08T11:00']);
  });
  it('pause sends nothing, and resuming sends no backlog', () => {
    expect(run(session(), '2026-12-01T20:00', 30, { ...settings, remindersPaused: true })).toEqual([]);
    expect(run(session(), '2026-12-20T15:00', 30)).toHaveLength(2);
  });
  it('snooze moves the pending message and never adds one', () => {
    const until = snoozeUntil(ist('2026-12-02T11:05'), '7d', 660, 330);
    expect(until).toBe(ist('2026-12-09T11:00'));
    expect(run(session({ remindedAt: ist('2026-12-02T11:00'), snoozedUntil: until }), '2026-12-02T11:15', 60)).toEqual(['nudge 12-09T11:00']);
    expect(run(session({ remindedAt: ist('2026-12-02T11:00'), snoozedUntil: ist('2026-12-02T14:05') }), '2026-12-02T11:15', 60)).toEqual(['nudge 12-02T14:15']);
    expect(run(session({ snoozedUntil: until }), '2026-12-02T10:00', 60)).toEqual(['remind 12-09T11:00', 'nudge 12-12T11:00']);
  });
  it('honours a custom time, including one near midnight', () => {
    expect(run(session(), '2026-12-02T00:00', 2, { ...settings, reminderMinutes: 23 * 60 + 30 })).toEqual(['remind 12-02T23:30']);
  });
});
