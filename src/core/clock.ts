export const MINUTE = 60_000, HOUR = 60 * MINUTE, DAY = 24 * HOUR;

/** Minutes a time zone is ahead of UTC at a given moment. Everything below takes this offset, so a zone is only looked up once. */
export function offsetAt(timezone: string, t: number) {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: timezone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' }).formatToParts(t);
  const n = (type: string) => Number(parts.find((p) => p.type === type)!.value);
  return Math.round((Date.UTC(n('year'), n('month') - 1, n('day'), n('hour'), n('minute')) - Math.floor(t / MINUTE) * MINUTE) / MINUTE);
}
export const localDay = (t: number, offset: number) => Math.floor((t + offset * MINUTE) / DAY);
export const localMinutes = (t: number, offset: number) => Math.floor((((t + offset * MINUTE) % DAY) + DAY) % DAY / MINUTE);
export const daysBetween = (from: number, to: number, offset: number) => localDay(to, offset) - localDay(from, offset);
/** Timestamp of `minutes` past local midnight, `days` after the day containing `t`. */
export const localTime = (t: number, days: number, minutes: number, offset: number) => (localDay(t, offset) + days) * DAY + (minutes - offset) * MINUTE;
