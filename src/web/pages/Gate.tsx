import { useState, type FormEvent } from 'react';
import { Hops } from '../components/Hops.tsx';
import { api } from '../api.ts';

export const deviceZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';

/** Sign in, or create an account. The page /?owner also asks for the owner's access key. */
export function Gate({ onDone }: { onDone: () => Promise<void> }) {
  const owner = new URLSearchParams(location.search).has('owner');
  const [joining, setJoining] = useState(owner);
  const [username, setUsername] = useState(''), [password, setPassword] = useState(''), [accessKey, setAccessKey] = useState('');
  const [show, setShow] = useState(false), [error, setError] = useState(''), [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setError('');
    try {
      await api('POST', joining ? '/signup' : '/login', joining ? { username, password, timezone: deviceZone(), ...(owner && { accessKey }) } : { username, password });
      if (location.search) history.replaceState(null, '', '/');
      await onDone();
    } catch (err) { setError((err as Error).message); setBusy(false); }
  };
  return (
    <main className="gate">
      <div className="stage field f1"><h1>Recall</h1><Hops interval={0} /><p>Three problems at a time. The right ones come back before you forget them.</p></div>
      <div className="gate-form">
      <h2>{joining ? 'Create your account' : 'Welcome back'}</h2>
      <p className="muted">{joining ? 'Practise for coding interviews, one small session at a time.' : 'Sign in to pick up where you left off.'}</p>
      <form onSubmit={submit}>
        <label htmlFor="username">Username</label>
        <input id="username" autoComplete="username" autoCapitalize="none" spellCheck={false} autoFocus required value={username} onChange={(e) => setUsername(e.target.value)} />
        <label htmlFor="password">Password</label>
        <input id="password" type={show ? 'text' : 'password'} autoComplete={joining ? 'new-password' : 'current-password'} minLength={joining ? 10 : undefined} required value={password} aria-describedby={joining ? 'password-help' : undefined} onChange={(e) => setPassword(e.target.value)} />
        <label className="check show"><input type="checkbox" checked={show} onChange={(e) => setShow(e.target.checked)} />Show password</label>
        {joining && <p id="password-help" className="muted small">At least 10 characters. A few random words work well.</p>}
        {joining && owner && <><label htmlFor="access-key">Owner access key</label><input id="access-key" type="password" autoComplete="off" required value={accessKey} onChange={(e) => setAccessKey(e.target.value)} /></>}
        {error && <p className="error" role="alert">{error}</p>}
        <button className="primary" disabled={busy}>{joining ? 'Create account' : 'Sign in'}</button>
      </form>
      <button className="quiet" onClick={() => { setJoining(!joining); setError(''); }}>{joining ? 'I already have an account' : 'Create an account'}</button>
      <p className="muted small">{joining ? 'No email needed. Your practice is not shown to other users, but the person who runs this site manages its database and can reset passwords.' : 'Forgot your password? Ask the person who runs this site to reset it.'}</p>
      </div>
    </main>
  );
}
