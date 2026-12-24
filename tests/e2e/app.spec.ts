import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

const settings = { onboarded: false, currentTopic: 'Dynamic Programming', timezone: 'Asia/Kolkata', site: 'neetcode', theme: 'light', reminderMinutes: 660, remindersPaused: false };
const blank = { app: 'recall', version: 1, exportedAt: 1, settings, problemStates: [], sessions: [], items: [], attempts: [] };
const DAY = 86_400_000;

let people = 0;
async function join(page: Page, code = 'local-invite') {
  const username = `user_${Date.now() % 1e6}_${people++}`;
  await page.goto(`/?invite=${code}`);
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
const rate = (page: Page, name: string) => page.getByRole('group', { name: 'How did it go?' }).getByRole('button', { name }).click();
const accessible = async (page: Page) => expect((await new AxeBuilder({ page }).analyze()).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(' | ')}`)).toEqual([]);
const noSideScroll = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
const shot = (page: Page, name: string) => page.screenshot({ path: `test-results/shots/${test.info().project.name}-${name}.png`, fullPage: true });

test('onboarding to a finished full session', async ({ page }) => {
  await start(page);
  await noSideScroll(page); await accessible(page); await shot(page, '1-onboarding');
  await onboard(page, false);
  await noSideScroll(page); await accessible(page); await shot(page, '2-today');
  await expect(page.locator('main')).not.toContainText(/Arrays|Trees|Stack/); // topic stays hidden
  await expect(page.getByRole('link', { name: 'Open on NeetCode' })).toHaveAttribute('href', /^https:\/\/neetcode\.io\/problems\/.+\/question$/);
  await rate(page, 'Red');
  await expect(page.getByText('Comes back: next session')).toBeVisible();
  await page.getByLabel('Note (optional)').fill('Forgot the base case');
  await page.getByRole('button', { name: 'Next question' }).click();
  await page.keyboard.press('1');
  await expect(page.getByText('Comes back: in 5 sessions')).toBeVisible();
  await page.getByRole('button', { name: 'Undo rating' }).click();
  await rate(page, 'Yellow'); await expect(page.getByText('Comes back: in 2 sessions')).toBeVisible();
  await page.getByRole('button', { name: 'Next question' }).click();
  await expect(page.getByText('Learning: Dynamic Programming')).toBeVisible();
  await expect(title(page)).toHaveText('Climbing Stairs');
  await rate(page, 'Green');
  await expect(title(page)).toHaveText('Session done');
  await expect(page.getByLabel(/^Note on/).first()).toHaveValue('Forgot the base case');
  await accessible(page); await shot(page, '3-done');
  await page.reload(); await expect(title(page)).toHaveText('Session done');
  await page.getByRole('button', { name: 'Prepare another session' }).click();
  await expect(page.getByRole('link', { name: 'Open on NeetCode' })).toBeVisible();
});

test('refresh keeps the session, rating and timer', async ({ page }) => {
  await onboard(page); const first = await title(page).textContent();
  await page.getByRole('button', { name: 'Start timer' }).click(); await page.waitForTimeout(1200);
  await page.reload();
  await expect(title(page)).toHaveText(first!); await expect(page.getByRole('timer')).toBeVisible();
  await rate(page, 'Red'); await expect(page.getByText('Comes back')).toBeVisible();
  await page.reload();
  await expect(title(page)).not.toHaveText(first!);
  await page.getByRole('button', { name: 'Question 1, Red' }).click(); await expect(title(page)).toHaveText(first!);
});

test('low energy is one question; partial sessions can end early', async ({ page }) => {
  await onboard(page);
  await page.getByRole('button', { name: 'Low energy: just one question' }).click();
  await expect(page.getByRole('list', { name: 'Questions in this session' })).toBeHidden();
  await rate(page, 'Green'); await expect(title(page)).toHaveText('Session done');
  await page.getByRole('button', { name: 'Prepare another session' }).click();
  await rate(page, 'Yellow'); await page.getByRole('button', { name: 'End session here' }).click();
  await expect(title(page)).toHaveText('Session done');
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
  await page.getByRole('button', { name: 'Swap for a fresh session' }).click();
  await expect(title(page)).not.toHaveText('Min Stack');
});

test('library, progress and settings', async ({ page }) => {
  await onboard(page); await rate(page, 'Red'); await expect(page.getByText('Comes back')).toBeVisible();
  const nav = page.getByRole('navigation', { name: 'Main' });
  await nav.getByRole('link', { name: 'Library' }).click();
  await expect(page.getByText('150 problems. Your sessions use this list.')).toBeVisible();
  await page.getByRole('button', { name: /^Trees/ }).click(); await expect(page.getByLabel('Solved before: Same Tree')).toBeChecked();
  await page.getByLabel('Solved before: Same Tree').click(); await expect(page.getByLabel('Solved before: Same Tree')).not.toBeChecked();
  await noSideScroll(page); await accessible(page); await shot(page, '5-library-topics');
  await page.getByLabel('Search problems').fill('aggressive cows'); await expect(page.getByText('0 problems')).toBeVisible();
  await page.getByRole('button', { name: 'Search everything' }).click();
  await expect(page.getByRole('link', { name: 'Aggressive Cows' })).toHaveAttribute('href', /geeksforgeeks|takeuforward/);
  await page.getByLabel('Search problems').fill('word search'); await page.getByRole('button', { name: 'Practise next: Word Search', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Up next: Word Search', exact: true })).toBeVisible();
  await noSideScroll(page); await accessible(page);
  await page.screenshot({ path: `test-results/shots/${test.info().project.name}-5-library.png` });
  await nav.getByRole('link', { name: 'Progress' }).click();
  await expect(page.getByText(/You have solved 0 of the 1/)).toBeVisible();
  await page.getByLabel(/^Rating for/).selectOption('green');
  await expect(page.getByText(/You have solved 1 of the 1/)).toBeVisible();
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
  await expect(title(page)).toHaveText('Contains Duplicate'); await page.getByRole('button', { name: "Don't ask again" }).click();
  await page.getByRole('button', { name: 'Undo' }).click(); await expect(page.getByText('Learning: Arrays & Hashing')).toBeVisible();
  await rate(page, 'Yellow'); await expect(page.getByText('Comes back')).toBeVisible();
  await page.goto('/settings'); await expect(page.getByRole('heading', { name: 'People' })).toBeHidden();
  await accessible(page); await noSideScroll(page); await shot(page, '11-settings');
  await page.getByRole('button', { name: 'Sign out' }).click();
  await page.getByLabel('Username').fill(username); await page.getByLabel('Password', { exact: true }).fill('wrong password'); await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('alert')).toHaveText('That username and password do not match');
  await page.getByLabel('Password', { exact: true }).fill('correct horse battery'); await page.getByRole('button', { name: 'Sign in' }).click();
  await page.getByRole('link', { name: 'Progress' }).click(); await expect(page.getByText(/of the 1 problem/)).toBeVisible();
});

test('the owner invites people and resets a password; revision-only works', async ({ page }) => {
  const friend = await join(page);
  await page.getByRole('radio', { name: /Revising/ }).check(); await page.getByRole('button', { name: 'Select all topics' }).click(); await shot(page, '12-revise');
  await page.getByRole('button', { name: 'Start first session' }).click();
  await expect(page.getByText('From memory')).toBeVisible(); await expect(page.getByRole('button', { name: /^Question 3/ })).toBeVisible();
  await page.context().clearCookies(); await join(page, 'local-dev-key');
  await page.getByRole('radio', { name: /Starting fresh/ }).check(); await page.getByRole('button', { name: 'Start first session' }).click(); await expect(page.getByText('Learning:')).toBeVisible();
  await page.goto('/settings');
  await expect(page.getByLabel('Invite link')).toHaveValue(/\?invite=local-invite$/);
  await page.getByLabel('Username to reset').fill(friend); await page.getByRole('button', { name: 'Reset password' }).click();
  await expect(page.getByText(`New password for ${friend}`)).toBeVisible(); await accessible(page); await noSideScroll(page); await shot(page, '13-owner');
});
