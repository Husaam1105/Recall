import { describe, expect, it } from 'vitest';
import { problemById } from '../../src/shared/problems.ts';
import { active, call, ctx, current, onboard, rate, setNow } from './harness.ts';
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
  const level = (x: AppState) => current(x).map((i) => problemById.get(i.problemId)!.difficulty), ids = (x: AppState) => current(x).map((i) => i.id);
  it('one hard problem is a whole session, and counts in full', async () => {
    let s = await onboard(); const sessionId = active(s)!.id;
    s = await call('POST', '/session/plan', { sessionId, size: 1, difficulties: ['Hard'] });
    expect(level(s)).toEqual(['Hard']); expect(s.settings).toMatchObject({ sessionSize: 3, difficulties: [] });
    s = await rate(current(s)[0]!.id);
    expect(s.sessions).toHaveLength(1); expect(s.sessions[0]).toMatchObject({ status: 'completed', mode: 'normal', seq: 1 });
  });
  it('a usual session is remembered and used from then on', async () => {
    let s = await onboard();
    s = await call('POST', '/session/plan', { sessionId: active(s)!.id, size: 2, difficulties: ['Medium'], remember: true }); expect(level(s)).toEqual(['Medium', 'Medium']);
    for (const i of current(s)) await rate(i.id);
    s = await call('POST', '/session/ensure', {}); expect(level(s)).toEqual(['Medium', 'Medium']);
    await call('POST', '/session/finish', { sessionId: active(s)!.id });
    s = await call('POST', '/session/plan', { size: 1, difficulties: ['Easy'] }); expect(level(s)).toEqual(['Easy']); expect(s.settings.sessionSize).toBe(2);
  });
  it('changing the plan keeps questions that already fit, and answered ones', async () => {
    let s = await onboard(); const first = current(s)[0]!, sessionId = active(s)!.id;
    s = await call('POST', '/session/plan', { sessionId, size: 5, difficulties: [] }); expect(ids(s)).toHaveLength(5); expect(s.items.some((i) => i.outcome === 'returned')).toBe(false);
    await rate(first.id);
    s = await call('POST', '/session/plan', { sessionId, size: 1, difficulties: ['Hard'] });
    expect(current(s).map((i) => i.outcome)).toEqual(['rated', 'pending']); expect(level(s)[1]).toBe('Hard');
  });
  it('chosen topics hold for swaps, are remembered if asked, and survive a backup', async () => {
    let s = await onboard(); const sessionId = active(s)!.id, topics = (x: AppState) => new Set(current(x).map((i) => problemById.get(i.problemId)!.topic));
    s = await call('POST', '/session/plan', { sessionId, size: 2, difficulties: [], topics: ['Trees'] }); expect(ids(s)).toHaveLength(2); expect(topics(s)).toEqual(new Set(['Trees'])); expect(s.settings.topics).toEqual([]);
    const before = ids(s); s = await call('POST', '/session/swap', { sessionId }); expect(topics(s)).toEqual(new Set(['Trees'])); expect(ids(s)).not.toEqual(before);
    s = await call('POST', '/session/plan', { sessionId, size: 2, difficulties: [], topics: ['Stack', 'Trees'], remember: true }); expect(s.settings.topics).toEqual(['Stack', 'Trees']);
    for (const i of current(s)) await rate(i.id);
    s = await call('POST', '/session/ensure', {}); expect(topics(s)).toEqual(new Set(['Stack', 'Trees']));
    s = await call('POST', '/import', await call('GET', '/export')); expect(s.settings.topics).toEqual(['Stack', 'Trees']); expect(active(s)!.plan.topics).toEqual(['Stack', 'Trees']);
    s = await call('PATCH', '/settings', { topics: [] }); expect(s.settings.topics).toEqual([]);
  });
  it('sessions made before topics existed still swap', async () => {
    let s = await onboard(); await ctx.env.DB.prepare(`UPDATE practice_session SET plan = '{"size":3,"difficulties":[],"sets":[],"at":0}'`).run();
    s = await call('POST', '/session/swap', { sessionId: active(s)!.id }); expect(current(s)).toHaveLength(3); expect(active(s)!.plan.topics).toEqual([]);
  });
  it('rejects impossible plans', async () => {
    const s = await onboard(), sessionId = active(s)!.id;
    for (const bad of [{ size: 0, difficulties: [] }, { size: 6, difficulties: [] }, { size: 2, difficulties: ['Brutal'] }, { size: 2, difficulties: [], topics: ['Knitting'] }]) await call('POST', '/session/plan', { sessionId, ...bad }, 400);
    expect(await call('GET', '/state')).toEqual(s);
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
  it('a swap replaces every open question and can be taken back, both ways', async () => {
    let s = await onboard(); const one = ids(s), sessionId = active(s)!.id, go = (p: string) => call('POST', `/session/${p}`, { sessionId });
    s = await go('swap'); const two = ids(s); expect(two).toHaveLength(3); expect(two.some((i) => one.includes(i))).toBe(false);
    s = await go('swap'); const three = ids(s); expect(new Set([...one, ...two, ...three]).size).toBe(9);
    expect(ids(await go('previous'))).toEqual(two); expect(ids(await go('previous'))).toEqual(one); expect(ids(await go('previous'))).toEqual(one);
    expect(ids(await go('swap'))).toEqual(two); expect(ids(await go('swap'))).toEqual(three);
    expect((await call('GET', '/state')).sessions).toHaveLength(1);
  });
  it('swapping keeps what was answered, and going back restores only what was open', async () => {
    let s = await onboard(); const [a, b, c] = ids(s), sessionId = active(s)!.id;
    await rate(a!, 'red'); s = await call('POST', '/session/swap', { sessionId });
    expect(ids(s)).toHaveLength(3); expect(ids(s)[0]).toBe(a); await rate(ids(s)[1]!);
    s = await call('POST', '/session/previous', { sessionId });
    expect(s.attempts).toHaveLength(2); expect(current(s).filter((i) => i.outcome === 'pending').map((i) => i.id)).toEqual([b, c]);
  });
  it('two devices swapping at once leave one clean set', async () => {
    let s = await onboard(); const sessionId = active(s)!.id;
    await Promise.all([1, 2, 3].map(() => call('POST', '/session/swap', { sessionId })));
    s = await call('GET', '/state'); expect(ids(s)).toHaveLength(3); expect(active(s)).toBeTruthy();
  });
  it('a finished session cannot be swapped', async () => {
    let s = await onboard(); const sessionId = active(s)!.id; for (const i of current(s)) s = await rate(i.id);
    for (const p of ['swap', 'previous']) await call('POST', `/session/${p}`, { sessionId }, 409);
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

