import { useState, type FormEvent } from 'react';
import { api } from '../api.ts';

export const deviceZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';

/** Sign in, or create an account. An invite link opens straight on the second. */
export function Gate({ onDone }: { onDone: () => Promise<void> }) {
  const invited = new URLSearchParams(location.search).get('invite') ?? '';
  const [joining, setJoining] = useState(!!invited);
  const [username, setUsername] = useState(''), [password, setPassword] = useState(''), [invite, setInvite] = useState(invited);
  const [show, setShow] = useState(false), [error, setError] = useState(''), [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setError('');
    try {
      await api('POST', joining ? '/signup' : '/login', joining ? { username, password, invite, timezone: deviceZone() } : { username, password });
      if (invited) history.replaceState(null, '', '/');
      await onDone();
    } catch (err) { setError((err as Error).message); setBusy(false); }
  };
  return (
    <main className="gate">
      <h1>Recall</h1>
      <p className="muted">{joining ? 'Practise for coding interviews, one small session at a time. Recall remembers what to revisit.' : 'Sign in to pick up where you left off.'}</p>
      <form onSubmit={submit}>
        <label htmlFor="username">Username</label>
        <input id="username" autoComplete="username" autoCapitalize="none" spellCheck={false} autoFocus required value={username} onChange={(e) => setUsername(e.target.value)} />
        <label htmlFor="password">Password</label>
        <input id="password" type={show ? 'text' : 'password'} autoComplete={joining ? 'new-password' : 'current-password'} minLength={joining ? 10 : undefined} required value={password} aria-describedby={joining ? 'password-help' : undefined} onChange={(e) => setPassword(e.target.value)} />
        <label className="check show"><input type="checkbox" checked={show} onChange={(e) => setShow(e.target.checked)} />Show password</label>
        {joining && <p id="password-help" className="muted small">At least 10 characters. A few random words work well.</p>}
        {joining && <><label htmlFor="invite">Invite code</label><input id="invite" autoComplete="off" required value={invite} onChange={(e) => setInvite(e.target.value)} /></>}
        {error && <p className="error" role="alert">{error}</p>}
        <button className="primary" disabled={busy}>{joining ? 'Create account' : 'Sign in'}</button>
      </form>
      <button className="quiet" onClick={() => { setJoining(!joining); setError(''); }}>{joining ? 'I already have an account' : 'Create an account'}</button>
      <p className="muted small">{joining ? 'No email needed. Your practice is not shown to other users, but the person who runs this site manages its database and can reset passwords.' : 'Forgot your password? Ask the person who invited you to reset it.'}</p>
    </main>
  );
}
