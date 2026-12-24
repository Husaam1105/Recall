import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { getPlatformProxy } from 'wrangler';
import type { Env } from '../../src/worker/env.ts';
import { loadState } from '../../src/worker/db.ts';

it('moving to accounts keeps every existing record for the owner', async () => {
  const proxy = await getPlatformProxy<Env>({ persist: false }), db = proxy.env.DB;
  const run = (sql: string) => db.batch(sql.replace(/--.*$/gm, '').split(';').map((s) => s.trim()).filter(Boolean).map((s) => db.prepare(s)));
  await run(readFileSync('migrations/0001_init.sql', 'utf8'));
  await run(`UPDATE settings SET onboarded = 1, theme = 'dark';
    INSERT INTO problem_state VALUES ('two-sum', 'attempted', 5);
    INSERT INTO practice_session VALUES ('s1', 1, 'normal', 'completed', 1, 1, 2, NULL, NULL, NULL), ('s2', 2, 'normal', 'active', 3, 3, NULL, 4, NULL, NULL);
    INSERT INTO session_item VALUES ('i1', 's1', 'two-sum', 'A', 0, 'rated', NULL), ('i2', 's2', 'min-stack', 'A', 0, 'pending', NULL);
    INSERT INTO attempt VALUES ('a1', 'i1', 'two-sum', 'green', 'red', 'normal', 'note', 60, 1, 2, 9);
    INSERT INTO push_subscription VALUES ('https://e', 'p', 'a', 1)`);
  await run(readFileSync('migrations/0002_accounts.sql', 'utf8'));
  await run(readFileSync('migrations/0003_lists.sql', 'utf8'));
  await run(readFileSync('migrations/0004_plans.sql', 'utf8'));
  const s = await loadState(db, 'owner');
  expect(s.settings).toEqual({ onboarded: true, list: 'neetcode150', currentTopic: 'Dynamic Programming', timezone: 'Asia/Kolkata', site: 'neetcode', theme: 'dark', reminderMinutes: 660, remindersPaused: false, sessionSize: 3, difficulties: [] });
  expect(s.sessions.map((x) => [x.id, x.seq, x.status, x.remindedAt])).toEqual([['s1', 1, 'completed', null], ['s2', 2, 'active', 4]]);
  expect(s.sessions[1]!.plan).toEqual({ size: 0, difficulties: [], sets: [], at: 0 });
  expect(s.items.map((x) => x.id)).toEqual(['i1', 'i2']); expect(s.devices).toBe(1);
  expect(s.attempts[0]).toMatchObject({ id: 'a1', rating: 'green', originalRating: 'red', note: 'note', seconds: 60, revealed: true, editedAt: 9 });
  expect(s.problemStates).toEqual([{ problemId: 'two-sum', knowledge: 'attempted', queuedAt: 5, paused: false }]);
  expect((await db.prepare('PRAGMA foreign_key_check').all()).results).toEqual([]);
  await proxy.dispose();
});
