import { describe, expect, it } from 'vitest';
import { active, call, current, onboard, rate, setNow } from './harness.ts';
import type { AppState } from '../../src/shared/types.ts';

describe('sessions', () => {
  it('onboarding creates one session that ends with DP', async () => {
    const s = await onboard();
    expect(current(s).map((i) => i.slot)).toEqual(['A', 'B', 'C']);
    expect(current(s)[2]!.problemId).toBe('climbing-stairs');
  });
  it('opening it again, from two devices, or five days later never adds a session', async () => {
    const s = await onboard();
    await Promise.all([1, 2, 3, 4].map(() => call('POST', '/session/ensure', {})));
    setNow('2026-12-06T18:00');
    const later = await call('POST', '/session/ensure', {});
    expect(later.sessions).toHaveLength(1);
    expect(current(later)).toEqual(current(s));
  });
  it('rating every question completes it once; two devices preparing the next get the same one', async () => {
    let s = await onboard();
    for (const i of current(s)) s = await rate(i.id);
    expect(s.sessions[0]).toMatchObject({ status: 'completed', seq: 1 });
    await Promise.all([1, 2, 3].map(() => call('POST', '/session/finish', { sessionId: s.sessions[0]!.id })));
    setNow('2026-12-02T18:00');
    await Promise.all([1, 2, 3].map(() => call('POST', '/session/ensure', {})));
    s = await call('GET', '/state');
    expect(s.sessions.map((x) => [x.seq, x.status])).toEqual([[1, 'completed'], [2, 'active']]);
  });
  it('submitting the same rating twice keeps one attempt', async () => {
    const s = await onboard(), id = current(s)[0]!.id, body = { outcome: 'rated', attemptId: crypto.randomUUID(), rating: 'red' };
    await Promise.all([call('PUT', `/items/${id}/result`, body), call('PUT', `/items/${id}/result`, body)]);
    await rate(id, 'yellow');
    const after = await call('GET', '/state');
    expect(after.attempts).toHaveLength(1);
    expect(after.attempts[0]).toMatchObject({ rating: 'yellow', originalRating: 'red' });
  });
  it('a partial session counts; an empty one does not move the clock', async () => {
    let s = await onboard();
    s = await call('POST', '/session/finish', { sessionId: active(s)!.id });
    expect(s.sessions[0]).toMatchObject({ status: 'closed', seq: null });
    s = await call('POST', '/session/ensure', {});
    expect(active(s)!.seq).toBe(1);
    await rate(current(s)[0]!.id);
    s = await call('POST', '/session/finish', { sessionId: active(s)!.id });
    expect(s.sessions.at(-1)).toMatchObject({ status: 'completed', seq: 1 });
    expect(current(s).map((i) => i.outcome)).toEqual(['rated', 'released', 'released']);
  });
  it('low energy is one question, counts when done, and can be switched back first', async () => {
    let s = await onboard(); const first = current(s)[0]!.id, id = active(s)!.id;
    s = await call('POST', '/session/mode', { sessionId: id, mode: 'low' });
    expect(current(s).map((i) => i.id)).toEqual([first]);
    s = await call('POST', '/session/mode', { sessionId: id, mode: 'normal' });
    expect(current(s)).toHaveLength(3); expect(current(s)[0]!.id).toBe(first);
    await call('POST', '/session/mode', { sessionId: id, mode: 'low' });
    s = await rate(first);
    expect(s.sessions[0]).toMatchObject({ status: 'completed', mode: 'low' });
    await call('POST', '/session/mode', { sessionId: id, mode: 'normal' }, 409);
  });
  it('undoing the last rating reopens the session, until a newer one exists', async () => {
    let s = await onboard(); const items = current(s);
    for (const i of items) s = await rate(i.id);
    s = await call('PUT', `/items/${items[2]!.id}/result`, { outcome: 'pending' });
    expect(s.sessions[0]!.status).toBe('active'); expect(s.attempts).toHaveLength(2);
    await rate(items[2]!.id);
    setNow('2026-12-02T18:00'); await call('POST', '/session/ensure', {});
    await call('PUT', `/items/${items[2]!.id}/result`, { outcome: 'pending' }, 409);
  });
  it('correcting an old rating keeps the current session frozen', async () => {
    let s = await onboard();
    for (const i of current(s)) s = await rate(i.id, 'red');
    setNow('2026-12-02T18:00');
    const before = await call('POST', '/session/ensure', {});
    s = await call('PATCH', `/attempts/${before.attempts[0]!.id}`, { rating: 'green', note: 'edge case' });
    expect(current(s)).toEqual(current(before));
    expect(s.attempts[0]).toMatchObject({ rating: 'green', originalRating: 'red', note: 'edge case' });
  });
  it('red comes back next session, green does not', async () => {
    let s = await onboard(); const [a, b, c] = current(s);
    await rate(a!.id, 'red'); await rate(b!.id, 'green'); await rate(c!.id, 'red');
    setNow('2026-12-02T18:00');
    s = await call('POST', '/session/ensure', {});
    const ids = current(s).map((i) => i.problemId);
    expect(ids).toContain(a!.problemId); expect(ids).toContain(c!.problemId); expect(ids).not.toContain(b!.problemId);
  });
  it('fresh restart swaps the old questions, keeps the learning one, and keeps ratings', async () => {
    let s = await onboard(); const old = current(s);
    s = await call('POST', '/session/restart', { sessionId: active(s)!.id });
    expect(current(s).slice(0, 2).map((i) => i.problemId).filter((p) => old.some((o) => o.problemId === p))).toEqual([]);
    expect(current(s)[2]!.problemId).toBe(old[2]!.problemId);
    await rate(current(s)[0]!.id, 'red');
    s = await call('POST', '/session/restart', { sessionId: active(s)!.id });
    expect(s.attempts).toHaveLength(1); expect(s.sessions.filter((x) => x.status === 'active')).toHaveLength(1);
  });
  it('"not seen before" returns a problem to the new pool, and undo restores it', async () => {
    let s = await onboard(); const i = current(s)[0]!; const known = (x: AppState) => x.problemStates.find((p) => p.problemId === i.problemId)!.knowledge;
    s = await call('PUT', `/items/${i.id}/result`, { outcome: 'not_seen' }); expect(known(s)).toBe('never');
    s = await call('PUT', `/items/${i.id}/result`, { outcome: 'pending' }); expect(known(s)).toBe('attempted');
  });
  it('queueing puts a problem in the next session', async () => {
    let s = await onboard(); await call('PATCH', '/problems/n-queens', { queued: true });
    for (const i of current(s)) await rate(i.id);
    s = await call('POST', '/session/ensure', {});
    expect(current(s)[0]!.problemId).toBe('n-queens');
  });
});

