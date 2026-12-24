import { expect, it } from 'vitest';
import { localMinutes, localTime, offsetAt } from '../../src/core/clock.ts';
it.each([['Asia/Kolkata', '2026-12-24T00:00Z', 330], ['America/New_York', '2026-12-24T00:00Z', -300], ['America/New_York', '2026-07-01T12:00Z', -240], ['Asia/Kathmandu', '2026-01-01T00:00Z', 345], ['UTC', '2026-01-01T00:00:59Z', 0]])('%s at %s', (z, t, want) => expect(offsetAt(z, Date.parse(t))).toBe(want));
it('finds local clock times west of UTC', () => {
  const t = Date.parse('2026-12-24T03:00Z');
  expect(localMinutes(t, -300)).toBe(22 * 60);
  expect(localTime(t, 1, 660, -300)).toBe(Date.parse('2026-12-24T16:00Z'));
});
