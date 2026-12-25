import { useEffect, useRef, useState } from 'react';
import { offsetAt } from '../../core/clock.ts';
import type { Backup } from '../../shared/schemas.ts';
import { LISTS, listProblems, PATTERNS } from '../../shared/problems.ts';
import type { Settings } from '../../shared/types.ts';
import { api } from '../api.ts';
import { readStatuses, writeStatuses } from '../csv.ts';
import { Levels, Topics } from '../components/PlanPicker.tsx';
import { deviceZone } from './Gate.tsx';
import { disablePush, enablePush, pushStatus, type PushStatus } from '../push.ts';
import { dateLabel, useStore } from '../store.tsx';

const PUSH_TEXT: Record<PushStatus, string> = {
  on: 'On for this device. Reminders arrive even when Recall is closed, as long as your browser and phone allow them.',
  off: 'Off for this device.',
  blocked: 'Notifications are off in this browser. To get reminders, allow them for Recall in the site settings, then reload.',
  install: 'On iPhone and iPad, add Recall to your Home Screen from the Share menu, then open it from there to turn on reminders.',
  unsupported: 'This browser cannot receive notifications when it is closed. Try Chrome, Edge, Firefox or an installed Safari app.',
};
const today = () => new Date().toISOString().slice(0, 10);
function download(name: string, text: string, type: string) {
  const url = URL.createObjectURL(new Blob([text], { type })), a = document.createElement('a');
  a.href = url; a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
}
const saveBackup = async () => download(`recall-backup-${today()}.json`, JSON.stringify(await api<Backup>('GET', '/export'), null, 2), 'application/json');

export function SettingsPage() {
  const { state, send, busy, notify, memory, session, offset } = useStore(), s = state.settings;
  const set = (patch: Partial<Settings>) => send('PATCH', '/settings', patch);
  const [push, setPush] = useState<PushStatus | null>(null), [working, setWorking] = useState(false);
  const [pending, setPending] = useState<{ kind: 'json'; data: Backup } | { kind: 'csv'; states: { problemId: string; knowledge: string }[]; unknown: string[] } | null>(null);
  const file = useRef<HTMLInputElement>(null);
  useEffect(() => { void pushStatus().then(setPush); }, []);

  const attempt = async (f: () => Promise<void>) => { setWorking(true); try { await f(); } catch (e) { notify((e as Error).message); } finally { setWorking(false); setPush(await pushStatus()); } };
  const read = async (f: File) => {
    const text = await f.text();
    if (/\.csv$/i.test(f.name)) { const r = readStatuses(text); return r.states.length ? setPending({ kind: 'csv', ...r }) : notify('No known problems in that file. Each row needs a problem name and a status: never, attempted or confident.'); }
    try { const data = JSON.parse(text) as Backup; if (data.app !== 'recall' || !Array.isArray(data.attempts)) throw 0; setPending({ kind: 'json', data }); }
    catch { notify('That is not a Recall backup file.'); }
  };
  const snoozable = session?.status === 'active' && session.nudgedAt === null;

  return (
    <>
      <h1>Settings</h1>
      <div className="boards">
      <section className="panel">
        <h2>Practice</h2>
        <label className="row"><span>Problem list<small>{LISTS.find((l) => l.id === s.list)!.about}</small></span><select value={s.list} disabled={busy} onChange={(e) => set({ list: e.target.value as Settings['list'] })}>{LISTS.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></label>
        <label className="row"><span>Current topic<small>Applies from your next session</small></span><select value={s.currentTopic} disabled={busy} onChange={(e) => set({ currentTopic: e.target.value })}><option value="">None, revision only</option>{PATTERNS.filter((t) => t === s.currentTopic || listProblems(s.list).some((p) => p.topic === t)).map((t) => <option key={t}>{t}</option>)}</select></label>
        <label className="row"><span>Problems per session<small>You can change any single session from Today</small></span><select value={s.sessionSize} disabled={busy} onChange={(e) => set({ sessionSize: Number(e.target.value) })}>{[1, 2, 3, 4, 5].map((n) => <option key={n}>{n}</option>)}</select></label>
        <div className="row wraps"><span>Usual difficulty</span><Levels label="Usual difficulty" value={s.difficulties} disabled={busy} onChange={(difficulties) => set({ difficulties })} /></div>
        <div className="row wraps"><span>Usual topics</span><Topics label="Usual topics" value={s.topics} disabled={busy} onChange={(topics) => set({ topics })} /></div>
        <label className="row"><span>Open problems on</span><select value={s.site} disabled={busy} onChange={(e) => set({ site: e.target.value as Settings['site'] })}><option value="neetcode">NeetCode</option><option value="leetcode">LeetCode</option></select></label>
        <label className="row"><span>Theme</span><select value={s.theme} disabled={busy} onChange={(e) => set({ theme: e.target.value as Settings['theme'] })}><option value="system">Match device</option><option value="light">Light</option><option value="dark">Dark</option></select></label>
      </section>
      <section className="panel">
        <h2>Reminders</h2>
        <p className="muted">One message when a session is waiting. If you leave it, one more after three days, then nothing until you come back.</p>
        <p>{state.push.publicKey ? push && PUSH_TEXT[push] : 'Notifications are not set up on this server. The README explains how to add the keys.'}</p>
        {state.push.publicKey && <div className="open">
          {push === 'off' && <button className="primary" disabled={working} onClick={() => attempt(() => enablePush(state.push.publicKey!))}>Turn on for this device</button>}
          {push === 'on' && <><button disabled={working} onClick={() => attempt(async () => { const { sent } = await api<{ sent: number }>('POST', '/push/test'); notify(sent ? `Test sent to ${sent === 1 ? '1 device' : `${sent} devices`}.` : 'No device accepted the test. Turn reminders off and on again here.'); })}>Send a test</button><button disabled={working} onClick={() => attempt(disablePush)}>Turn off for this device</button></>}
        </div>}
        <TimeRow key={s.reminderMinutes} minutes={s.reminderMinutes} onSave={(reminderMinutes) => set({ reminderMinutes })} />
        <div className="row"><span>Time zone<small>{s.timezone.replace(/_/g, ' ')}</small></span>{offsetAt(deviceZone(), Date.now()) !== offset && <button disabled={busy} onClick={() => set({ timezone: deviceZone() })}>Use {deviceZone().replace(/_/g, ' ')}</button>}</div>
        <label className="row"><span>Pause all reminders</span><input type="checkbox" className="switch" checked={s.remindersPaused} disabled={busy} onChange={(e) => set({ remindersPaused: e.target.checked })} /></label>
        {snoozable && !s.remindersPaused && <label className="row"><span>Snooze this session{session.snoozedUntil && session.snoozedUntil > Date.now() ? ` (quiet until ${dateLabel(session.snoozedUntil)})` : ''}</span>
          <select value="" disabled={busy} onChange={(e) => send('POST', '/push/snooze', { by: e.target.value })}><option value="" disabled>Choose</option><option value="3h">3 hours</option><option value="1d">Until tomorrow</option><option value="3d">3 days</option><option value="7d">1 week</option></select></label>}
      </section>
      <section className="panel">
        <h2>Backup</h2>
        <p className="muted">Your data syncs across your devices. A backup file is an extra copy that you keep.</p>
        <div className="open">
          <button disabled={working} onClick={() => attempt(saveBackup)}>Download backup</button>
          <button onClick={() => download(`recall-problems-${today()}.csv`, writeStatuses(state.problemStates, memory, s.list), 'text/csv')}>Download CSV</button>
          <button onClick={() => file.current!.click()}>Import a file</button>
          <input ref={file} type="file" accept=".json,.csv" className="sr" tabIndex={-1} aria-label="Import a JSON or CSV file" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void read(f); }} />
        </div>
        {pending && (
          <div className="hint" role="alert">
            {pending.kind === 'json'
              ? <p>This backup from {dateLabel(pending.data.exportedAt)} has {pending.data.attempts.length} attempts. It will replace the {state.attempts.length} attempts here now. Your current data is downloaded first.</p>
              : <p>This will set the status of {pending.states.length} problems. Your ratings stay as they are.{pending.unknown.length > 0 && ` Skipped ${pending.unknown.length} rows that did not match: ${pending.unknown.slice(0, 3).join(', ')}.`}</p>}
            <div className="open">
              <button className="primary" disabled={busy || working} onClick={() => attempt(async () => {
                if (pending.kind === 'json') { await saveBackup(); if (await send('POST', '/import', pending.data)) { setPending(null); notify('Backup restored.'); } }
                else if (await send('POST', '/problems/statuses', { states: pending.states })) { setPending(null); notify('Statuses imported.'); }
              })}>{pending.kind === 'json' ? 'Replace my data' : 'Import statuses'}</button>
              <button onClick={() => setPending(null)}>Cancel</button>
            </div>
          </div>
        )}
      </section>
      {state.account.owner && <People />}
      <Account />
      </div>
    </>
  );
}

/** Owner only: helps people who forgot their password. */
function People() {
  const { notify } = useStore();
  const [username, setUsername] = useState(''), [reset, setReset] = useState<{ username: string; password: string } | null>(null);
  return (
    <section className="panel">
      <h2>People</h2>
      <p className="muted">Anyone can create an account. If someone forgets their password, reset it here.</p>
      <form className="row" onSubmit={async (e) => { e.preventDefault(); try { const r = await api<{ password: string }>('POST', '/owner/reset-password', { username }); setReset({ username, password: r.password }); setUsername(''); } catch (err) { notify((err as Error).message); } }}>
        <input aria-label="Username to reset" placeholder="Username" autoCapitalize="none" autoComplete="off" required value={username} onChange={(e) => setUsername(e.target.value)} /><button>Reset password</button>
      </form>
      {reset && <p className="hint" role="status">New password for {reset.username}: <strong>{reset.password}</strong>{'\n'}Send it to them privately. It will not be shown again, and they can change it in Settings.</p>}
    </section>
  );
}

function Account() {
  const { state, send, busy, notify, signOut } = useStore();
  const [open, setOpen] = useState<'password' | 'delete' | null>(null), [current, setCurrent] = useState(''), [next, setNext] = useState('');
  const show = (v: typeof open) => { setOpen(open === v ? null : v); setCurrent(''); setNext(''); };
  return (
    <section className="panel">
      <h2>Account</h2>
      <p>Signed in as <strong>{state.account.username}</strong></p>
      <div className="open"><button onClick={signOut}>Sign out</button><button aria-expanded={open === 'password'} onClick={() => show('password')}>Change password</button><button className="quiet danger" aria-expanded={open === 'delete'} onClick={() => show('delete')}>Delete account</button></div>
      {open && <form className="hint form" onSubmit={async (e) => {
        e.preventDefault();
        if (open === 'password') { if (await send('POST', '/account/password', { current, next })) { show(null); notify('Password changed. Other devices are signed out.'); } }
        else try { await api('POST', '/account/delete', { password: current }); location.assign('/'); } catch (err) { notify((err as Error).message); }
      }}>
        {open === 'delete' && <p>This permanently deletes your account, ratings and notes. Download a backup first if you may want them.</p>}
        <label htmlFor="current">{open === 'delete' ? 'Password' : 'Current password'}</label><input id="current" type="password" autoComplete="current-password" required value={current} onChange={(e) => setCurrent(e.target.value)} />
        {open === 'password' && <><label htmlFor="next">New password</label><input id="next" type="password" autoComplete="new-password" minLength={10} required value={next} onChange={(e) => setNext(e.target.value)} /></>}
        <button className="primary" disabled={busy}>{open === 'delete' ? 'Delete my account' : 'Change password'}</button>
      </form>}
    </section>
  );
}

function TimeRow({ minutes, onSave }: { minutes: number; onSave: (m: number) => void }) {
  const [v, setV] = useState(`${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`);
  return <label className="row"><span>Reminder time</span><input type="time" value={v} onChange={(e) => setV(e.target.value)} onBlur={() => { const [h, m] = v.split(':').map(Number); const n = h! * 60 + m!; if (Number.isFinite(n) && n !== minutes) onSave(n); }} /></label>;
}
