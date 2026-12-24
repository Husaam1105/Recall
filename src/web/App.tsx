import { useCallback, useEffect, useState, type MouseEvent, type ReactNode } from 'react';
import type { AppState } from '../shared/types.ts';
import { api, ApiError } from './api.ts';
import { Icon } from './components/Icon.tsx';
import { Gate } from './pages/Gate.tsx';
import { Library } from './pages/Library.tsx';
import { Onboarding } from './pages/Onboarding.tsx';
import { Progress } from './pages/Progress.tsx';
import { SettingsPage } from './pages/Settings.tsx';
import { Today } from './pages/Today.tsx';
import { Provider, useStore } from './store.tsx';

const PAGES = [['/', 'Today', 'today'], ['/library', 'Library', 'library'], ['/progress', 'Progress', 'progress'], ['/settings', 'Settings', 'settings']] as const;

export function App() {
  const [state, setState] = useState<AppState | 'login' | 'loading'>('loading');
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    setError('');
    try { setState(await api('GET', '/state')); }
    catch (e) { if (e instanceof ApiError && e.status === 401) setState('login'); else setError(e instanceof Error ? e.message : 'Could not load'); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  const signedOut = useCallback(() => setState('login'), []);

  if (error) return <main className="waiting"><h1>Recall</h1><p>{error}</p><button className="primary" onClick={load}>Try again</button></main>;
  if (state === 'loading') return <main className="waiting" aria-busy="true"><p className="muted">Opening your session</p></main>;
  if (state === 'login') return <Gate onDone={load} />;
  return <Provider initial={state} onSignedOut={signedOut}><Shell /></Provider>;
}

function Shell() {
  const { state } = useStore();
  const [path, setPath] = useState(location.pathname);
  useEffect(() => { const f = () => setPath(location.pathname); addEventListener('popstate', f); return () => removeEventListener('popstate', f); }, []);
  const page = PAGES.find(([p]) => p === path) ?? PAGES[0];
  useEffect(() => { document.title = page[0] === '/' ? 'Recall' : `${page[1]}, Recall`; }, [page]);
  if (!state.settings.onboarded) return <Onboarding />;

  const go = (e: MouseEvent, to: string) => { if (e.metaKey || e.ctrlKey || e.shiftKey) return; e.preventDefault(); history.pushState(null, '', to); setPath(to); scrollTo(0, 0); };
  const views: Record<string, ReactNode> = { '/': <Today />, '/library': <Library />, '/progress': <Progress />, '/settings': <SettingsPage /> };
  return (
    <>
      <header className="top">
        <a className="brand" href="/" onClick={(e) => go(e, '/')}><svg width="30" height="30" viewBox="0 0 30 30" fill="none" aria-hidden="true"><rect width="30" height="30" rx="9" className="brand-tile" /><path d="M6 20c1-6 5-6 6 0 1-12 11-12 12 0" stroke="#1c1c1c" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" /></svg>Recall</a>
        <nav aria-label="Main">{PAGES.map(([to, label, icon]) => <a key={to} href={to} aria-current={page[0] === to ? 'page' : undefined} onClick={(e) => go(e, to)}><Icon name={icon} />{label}</a>)}</nav>
        <ThemeButton />
      </header>
      <main key={page[0]} className={page[0] === '/' ? 'today' : 'page'}>{views[page[0]]}</main>
    </>
  );
}

/** One tap between the two themes. "Match device" stays available in Settings. */
function ThemeButton() {
  const { state, send, busy } = useStore(), t = state.settings.theme;
  const dark = t === 'dark' || (t === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  return (
    <button className="quiet theme" disabled={busy} aria-label={dark ? 'Use light theme' : 'Use dark theme'} onClick={() => send('PATCH', '/settings', { theme: dark ? 'light' : 'dark' })}>
      <Icon name={dark ? 'sun' : 'moon'} />
    </button>
  );
}
