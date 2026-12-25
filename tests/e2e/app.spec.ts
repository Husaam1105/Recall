import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

const settings = { onboarded: false, currentTopic: 'Dynamic Programming', timezone: 'Asia/Kolkata', site: 'neetcode', theme: 'light', reminderMinutes: 660, remindersPaused: false };
const blank = { app: 'recall', version: 1, exportedAt: 1, settings, problemStates: [], sessions: [], items: [], attempts: [] };
const DAY = 86_400_000;

let people = 0;
async function join(page: Page, key = '') {
  const username = `user_${Date.now() % 1e6}_${people++}`;
  await page.goto(key ? '/?owner' : '/'); if (key) await page.getByLabel('Owner access key').fill(key); else await page.getByRole('button', { name: 'Create an account' }).click();
  await page.getByLabel('Username').fill(username); await page.getByLabel('Password', { exact: true }).fill('correct horse battery');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByLabel('Username')).toBeHidden();
  return username;
}
async function start(page: Page, data: object = blank) {
  await join(page);
  await page.evaluate(async (d) => { const r = await fetch('/api/import', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(d) }); if (!r.ok) throw new Error(await r.text()); }, data);
  await page.goto('/');
}
async function onboard(page: Page, signIn = true) {
  if (signIn) await start(page);
  await page.getByRole('radio', { name: /Partway through/ }).check();
  await page.getByLabel('What are you learning now?').selectOption('Dynamic Programming');
  for (const t of ['Arrays & Hashing', 'Trees', 'Stack']) await page.getByRole('checkbox', { name: new RegExp(`^${t}`) }).check();
  await page.getByRole('button', { name: 'Start first session' }).click();
  await expect(page.getByRole('link', { name: 'Open on NeetCode' })).toBeVisible();
}
const title = (page: Page) => page.getByRole('heading', { level: 1 });
const NAMES: Record<string, string> = { Green: 'Solved it', Yellow: 'Needed help', Red: 'Not yet' };
async function rate(page: Page, name: string, note = '') {
  await page.getByRole('button', { name: "I'm done" }).click();
  await page.getByRole('radio', { name: NAMES[name]!, exact: true }).check();
  if (note) await page.getByLabel('Note for next time (optional)').fill(note);
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByRole('radio', { name: NAMES[name]!, exact: true })).toBeHidden();
}
const accessible = async (page: Page) => {
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible(); // An empty page that is still loading is not worth checking.
  expect((await new AxeBuilder({ page }).analyze()).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(' | ')}`)).toEqual([]);
};
const noSideScroll = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
const layout = () => test.info().project.name.split('-')[0];
const shot = (page: Page, name: string) => page.screenshot({ path: `test-results/shots/${layout()}-${name}.png`, fullPage: true });

test('onboarding to a finished full session', async ({ page }) => {
  await start(page);
  await noSideScroll(page); await accessible(page); await shot(page, '1-onboarding');
  await onboard(page, false);
  await noSideScroll(page); await accessible(page); await shot(page, '2-today');
  await expect(page.locator('.meta')).not.toContainText(/Arrays|Trees|Stack/); await expect(page.getByText('Topic:')).toBeHidden(); // topic stays hidden
  await expect(page.getByRole('link', { name: 'Open on NeetCode' })).toHaveAttribute('href', /^https:\/\/neetcode\.io\/problems\/.+\/question$/);
  await page.getByRole('button', { name: "I'm done" }).click();
  await expect(page.getByRole('button', { name: 'Save', exact: true })).toBeDisabled(); await expect(page.getByText('Back next session')).toBeVisible(); await expect(page.getByText('Back in 5 sessions')).toBeVisible();
  await accessible(page); await shot(page, '2a-review');
  await page.keyboard.press('3'); await page.getByRole('button', { name: 'Edge cases' }).click(); await page.getByLabel('Note for next time (optional)').fill('Forgot the base case');
  await noSideScroll(page); await accessible(page); await shot(page, '2b-review-red'); await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('comes back next session.')).toBeVisible(); await shot(page, '2c-saved');
  await rate(page, 'Green'); await expect(page.getByText('comes back in 5 sessions.')).toBeVisible();
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await rate(page, 'Yellow'); await expect(page.getByText('comes back in 2 sessions.')).toBeVisible();
  await expect(page.locator('.meta').getByText('Learning Dynamic Programming')).toBeVisible();
  await expect(title(page)).toHaveText('Climbing Stairs');
  await rate(page, 'Green');
  await expect(title(page)).toHaveText('Done for today');
  await expect(page.getByText('Got in the way: edge cases.')).toBeVisible(); await expect(page.getByText('Forgot the base case')).toBeVisible();
  await accessible(page); await shot(page, '3-done');
  await page.reload(); await expect(title(page)).toHaveText('Done for today');
  await page.getByRole('button', { name: 'Prepare another session' }).click();
  await expect(page.getByRole('link', { name: 'Open on NeetCode' })).toBeVisible();
});

test('refresh keeps the session, rating and timer', async ({ page }) => {
  await onboard(page); const first = await title(page).textContent();
  const opened = page.waitForEvent('popup'); await page.getByRole('link', { name: 'Open on NeetCode' }).click(); await (await opened).close(); await expect(page.getByRole('timer')).toBeHidden(); // opening a problem starts nothing
  await expect(page.getByRole('link', { name: 'Open on NeetCode' })).toBeVisible(); await page.getByRole('button', { name: 'Time myself' }).click(); await expect(page.getByRole('timer')).toBeVisible(); await shot(page, '2d-timer'); await accessible(page); await page.waitForTimeout(1200);
  await page.reload();
  await expect(title(page)).toHaveText(first!); await expect(page.getByRole('timer')).toBeVisible();
  await rate(page, 'Red'); await expect(page.getByText('comes back')).toBeVisible();
  await page.reload();
  await expect(title(page)).not.toHaveText(first!);
  await page.getByRole('button', { name: /^Question 1, .*Not yet/ }).click(); await expect(title(page)).toHaveText(first!);
});

test('choose how many and how hard', async ({ page }) => {
  await onboard(page); const questions = page.getByRole('list', { name: 'Questions in this session' }).getByRole('listitem');
  await page.getByRole('button', { name: 'Change this session' }).click();
  await page.getByRole('group', { name: 'How many?' }).getByRole('button', { name: '2' }).click(); await page.getByRole('group', { name: 'How hard?' }).getByRole('button', { name: 'Medium' }).click();
  await noSideScroll(page); await accessible(page); await shot(page, '2e-plan');
  await page.getByLabel('Make this my usual session').check(); await page.getByRole('button', { name: 'Get 2 medium problems' }).click();
  await expect(questions).toHaveCount(2); await expect(questions.filter({ hasText: 'Medium' })).toHaveCount(2); await accessible(page);
  await rate(page, 'Yellow'); await page.getByRole('button', { name: 'End session here' }).click(); await expect(title(page)).toHaveText('Done for today');
  await page.getByRole('button', { name: 'Choose number, difficulty and topics' }).click();
  await page.getByRole('group', { name: 'How many?' }).getByRole('button', { name: '1' }).click(); await page.getByRole('group', { name: 'How hard?' }).getByRole('button', { name: 'Medium' }).click(); await page.getByRole('group', { name: 'How hard?' }).getByRole('button', { name: 'Hard' }).click();
  await page.getByRole('button', { name: 'Get 1 hard problem' }).click(); await expect(questions).toHaveCount(1); await expect(questions).toContainText('Hard');
  await rate(page, 'Green'); await expect(title(page)).toHaveText('Done for today');
  await page.goto('/settings'); await expect(page.getByRole('combobox', { name: /^Problems per session/ })).toHaveValue('2');
});

test('choose topics to recall', async ({ page }) => {
  await onboard(page); const questions = page.getByRole('list', { name: 'Questions in this session' }).getByRole('listitem'), which = page.getByRole('group', { name: 'Which topics?' });
  await page.getByRole('button', { name: 'Change this session' }).click(); await expect(which.getByRole('button', { name: 'Pick for me' })).toHaveAttribute('aria-pressed', 'true');
  await which.getByRole('button', { name: 'Choose topics' }).click(); await which.getByRole('button', { name: /^Show all/ }).click();
  await which.getByRole('button', { name: 'Trees', exact: true }).click(); await which.getByRole('button', { name: 'Graphs', exact: true }).click();
  await noSideScroll(page); await accessible(page); await shot(page, '2f-topics');
  await page.getByRole('button', { name: 'Get 3 problems in 2 topics' }).click(); await expect(questions).toHaveCount(3); await expect(page.getByText('Only from Trees and Graphs.')).toBeVisible(); await accessible(page); await shot(page, '2g-focused');
  await page.goto('/settings'); const usual = page.getByRole('group', { name: 'Usual topics' }); await expect(usual.getByRole('button', { name: 'Pick for me' })).toHaveAttribute('aria-pressed', 'true');
  await usual.getByRole('button', { name: 'Choose topics' }).click(); await usual.getByRole('button', { name: /^Trees/ }).click(); await expect(usual.getByRole('button', { name: /^Trees/ })).toHaveAttribute('aria-pressed', 'true');
  await accessible(page); await noSideScroll(page); await shot(page, '2h-usual'); await page.reload(); await expect(usual.getByRole('button', { name: /^Trees/ })).toHaveAttribute('aria-pressed', 'true');
});

test('choose: weak topics are marked, and a stuck problem sends a similar one first', async ({ page }) => {
  const day = (n: number) => Date.now() - n * DAY, tried: [number, string, string][] = [[1, 'number-of-islands', 'red'], [1, 'clone-graph', 'red'], [2, 'number-of-islands', 'red']];
  const sessions = [1, 2].map((n) => ({ id: `session-${n}`, seq: n, mode: 'normal', status: 'completed', createdAt: day(4 - n), lastActivityAt: day(4 - n), endedAt: day(4 - n), remindedAt: null, nudgedAt: null, snoozedUntil: null }));
  const items = tried.map(([n, problemId], i) => ({ id: `question-${i}`, sessionId: `session-${n}`, problemId, slot: 'A', position: i, outcome: 'rated', prevKnowledge: null }));
  const attempts = tried.map(([n, problemId, rating], i) => ({ id: `attempt-${i}`, itemId: `question-${i}`, problemId, mode: 'normal', rating, originalRating: rating, note: '', seconds: null, revealed: false, createdAt: day(4 - n) + i, editedAt: null }));
  await start(page, { ...blank, settings: { ...settings, onboarded: true, currentTopic: '' }, sessions, items, attempts });
  await page.getByRole('button', { name: 'Change this session' }).click(); const which = page.getByRole('group', { name: 'Which topics?' });
  await which.getByRole('button', { name: 'Choose topics' }).click(); await which.getByRole('button', { name: 'Graphs Needs work' }).click(); await accessible(page); await shot(page, '2i-weak');
  await page.getByRole('group', { name: 'How many?' }).getByRole('button', { name: '2' }).click(); await page.getByRole('button', { name: 'Get 2 problems in Graphs' }).click();
  await page.getByRole('list', { name: 'Questions in this session' }).getByRole('button').nth(1).click(); // the other graph problem was waiting longer
  await expect(page.getByText('A similar problem to try before Number of Islands comes back.')).toBeVisible(); await accessible(page); await noSideScroll(page); await shot(page, '2j-similar');
  await page.goto('/progress'); await expect(page.getByText('0 of 2 solved last time')).toBeVisible();
});

test('coming back after a week: same session, no guilt', async ({ page }) => {
  const then = Date.now() - 8 * DAY, s = { mode: 'normal', remindedAt: null, nudgedAt: null, snoozedUntil: null };
  const item = (id: string, sessionId: string, problemId: string, slot: string, position: number, outcome: string) => ({ id, sessionId, problemId, slot, position, outcome, prevKnowledge: null });
  await start(page, { ...blank, settings: { ...settings, onboarded: true },
    problemStates: ['two-sum', 'min-stack', 'valid-parentheses'].map((problemId) => ({ problemId, knowledge: 'attempted', queuedAt: null })),
    sessions: [{ ...s, id: 'session-1', seq: 1, status: 'completed', createdAt: then, lastActivityAt: then, endedAt: then }, { ...s, id: 'session-2', seq: 2, status: 'active', createdAt: then, lastActivityAt: then, endedAt: null }],
    items: [item('item-0001', 'session-1', 'two-sum', 'A', 0, 'rated'), item('item-0002', 'session-2', 'min-stack', 'A', 0, 'pending'), item('item-0003', 'session-2', 'climbing-stairs', 'C', 1, 'pending')],
    attempts: [{ id: 'attempt-1', itemId: 'item-0001', problemId: 'two-sum', mode: 'normal', rating: 'red', originalRating: 'red', note: '', seconds: null, revealed: false, createdAt: then, editedAt: null }] });
  await expect(title(page)).toHaveText('Min Stack');
  await expect(page.getByText('Good to see you.')).toBeVisible();
  await expect(page.locator('body')).not.toContainText(/overdue|missed|behind|streak|late\b/i);
  await shot(page, '4-return');
  await page.getByRole('button', { name: 'Swap for others' }).click();
  await expect(title(page)).not.toHaveText('Min Stack');
  await page.getByRole('button', { name: 'Previous set' }).click(); await expect(title(page)).toHaveText('Min Stack');
  await expect(page.getByRole('button', { name: 'Next set' })).toBeVisible();
});

test('library, progress and settings', async ({ page }) => {
  await onboard(page); await rate(page, 'Red'); await expect(page.getByText('comes back')).toBeVisible();
  const nav = page.getByRole('navigation', { name: 'Main' });
  await nav.getByRole('link', { name: 'Library' }).click();
  await expect(page.getByText('150 problems. Your sessions use this list.')).toBeVisible();
  if (layout() === 'mobile') await page.getByLabel('Topic', { exact: true }).selectOption('Trees'); else await page.getByRole('button', { name: /^Trees/ }).click(); await expect(page.getByLabel('Solved before: Same Tree')).toBeChecked();
  await page.getByLabel('Solved before: Same Tree').click(); await expect(page.getByLabel('Solved before: Same Tree')).not.toBeChecked();
  await noSideScroll(page); await accessible(page); await shot(page, '5-library-topics');
  await page.getByLabel('Search problems').fill('aggressive cows'); await expect(page.getByText('0 problems')).toBeVisible();
  await page.getByRole('button', { name: 'Search everything' }).click();
  await expect(page.getByRole('link', { name: 'Aggressive Cows' })).toHaveAttribute('href', /geeksforgeeks|takeuforward/);
  await page.getByLabel('Search problems').fill('word search'); await page.getByRole('button', { name: 'Add to next session: Word Search', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Added to next session: Word Search', exact: true })).toBeVisible();
  await noSideScroll(page); await accessible(page);
  await page.screenshot({ path: `test-results/shots/${layout()}-5-library.png` });
  await nav.getByRole('link', { name: 'Progress' }).click();
  await expect(page.getByText(/1 practised in Recall/)).toBeVisible();
  await page.getByLabel(/^Rating for/).selectOption('green');
  await expect(page.getByText(/1 practised in Recall, 1 solved on your own/)).toBeVisible();
  await noSideScroll(page); await accessible(page); await shot(page, '6-progress');
  await nav.getByRole('link', { name: 'Settings' }).click();
  await page.getByRole('combobox', { name: /^Theme/ }).selectOption('dark');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await noSideScroll(page); await accessible(page); await shot(page, '7-settings-dark');
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download backup' }).click()]);
  await page.getByLabel('Import a JSON or CSV file').setInputFiles({ name: 'p.csv', mimeType: 'text/csv', buffer: Buffer.from('problem,status\n"N Queens",confident\nMystery,attempted\n') });
  await expect(page.getByText(/status of 1 problems.*Mystery/)).toBeVisible(); await page.getByRole('button', { name: 'Import statuses' }).click();
  await expect(page.getByText('Statuses imported.')).toBeVisible();
  await page.getByLabel('Import a JSON or CSV file').setInputFiles(await file.path().then(async (path) => ({ name: 'b.json', mimeType: 'application/json', buffer: (await import('node:fs')).readFileSync(path) })));
  await page.getByRole('button', { name: 'Replace my data' }).click(); await expect(page.getByText('Backup restored.')).toBeVisible();
  await nav.getByRole('link', { name: 'Today' }).click(); await accessible(page); await shot(page, '8-today-dark');
});

test('a beginner starts at the beginning, and comes back with a password', async ({ page }) => {
  await page.goto('/'); await accessible(page); await shot(page, '9-signin');
  await page.getByRole('button', { name: 'Create an account' }).click(); await accessible(page); await shot(page, '10-signup');
  const username = await join(page);
  await expect(title(page)).toContainText(username); await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole('button', { name: 'Start first session' })).toBeHidden(); // nothing is assumed
  await page.getByRole('radio', { name: /Starting fresh/ }).check(); await page.getByRole('button', { name: 'Start first session' }).click();
  await expect(title(page)).toHaveText('Contains Duplicate'); await page.getByLabel('More options').click(); await page.getByRole('button', { name: "Don't ask again" }).click();
  await page.getByRole('button', { name: 'Undo' }).click(); await expect(page.locator('.meta').getByText('Learning Arrays & Hashing')).toBeVisible();
  await rate(page, 'Yellow'); await expect(page.getByText('comes back')).toBeVisible();
  await page.goto('/settings'); await expect(page.getByRole('heading', { name: 'People' })).toBeHidden();
  await accessible(page); await noSideScroll(page); await shot(page, '11-settings');
  await page.getByRole('button', { name: 'Sign out' }).click();
  await page.getByLabel('Username').fill(username); await page.getByLabel('Password', { exact: true }).fill('wrong password'); await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('alert')).toHaveText('That username and password do not match');
  await page.getByLabel('Password', { exact: true }).fill('correct horse battery'); await page.getByRole('button', { name: 'Sign in' }).click();
  await page.getByRole('link', { name: 'Progress' }).click(); await expect(page.getByText(/1 practised in Recall/)).toBeVisible();
});

test('the owner resets a password; revision-only works', async ({ page }) => {
  const friend = await join(page);
  await page.getByRole('radio', { name: /Revising/ }).check(); await page.getByRole('button', { name: 'Select all topics' }).click(); await shot(page, '12-revise');
  await page.getByRole('button', { name: 'Start first session' }).click();
  await expect(page.getByText('You have solved this before')).toBeVisible(); await expect(page.getByRole('button', { name: /^Question 3/ })).toBeVisible();
  await page.context().clearCookies(); await join(page, 'local-dev-key');
  await page.getByRole('radio', { name: /Starting fresh/ }).check(); await page.getByRole('button', { name: 'Start first session' }).click(); await expect(page.locator('.meta').getByText('Learning ')).toBeVisible();
  await page.goto('/settings');
  await page.getByLabel('Username to reset').fill(friend); await page.getByRole('button', { name: 'Reset password' }).click();
  await expect(page.getByText(`New password for ${friend}`)).toBeVisible(); await accessible(page); await noSideScroll(page); await shot(page, '13-owner');
});
