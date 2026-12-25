import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { offsetAt } from '../core/clock.ts';
import { replay, type Memory } from '../core/replay.ts';
import { isStuck, weakTopics } from '../core/topics.ts';
import { patternOf, problemById } from '../shared/problems.ts';
import type { AppState, Problem, Session, Settings, SessionItem } from '../shared/types.ts';
import { api, ApiError } from './api.ts';
import { disablePush } from './push.ts';

interface Store {
  state: AppState; memory: Map<string, Memory>;
  /** The active session, or the one that ended most recently. */
  session: Session | undefined; items: SessionItem[];
  /** Session number that "returns in" labels are counted from. */
  seq: number;
  /** Minutes the person's time zone is ahead of UTC. */
  offset: number;
  busy: boolean;
  /** Runs a change on the server and shows the result. Resolves to false if it failed. */
  send: (method: string, path: string, body?: unknown, quiet?: boolean) => Promise<boolean>;
  notify: (message: string) => void;
  signOut: () => Promise<void>;
}
const Ctx = createContext<Store>(null as never);
export const useStore = () => useContext(Ctx);

export function Provider({ initial, onSignedOut, children }: { initial: AppState; onSignedOut: () => void; children: ReactNode }) {
  const [state, setState] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const running = useRef(false);

  const send = useCallback<Store['send']>(async (method, path, body, quiet = false) => {
    if (!quiet) { if (running.current) return false; running.current = true; setBusy(true); }
    try { setState(await api(method, path, body)); setMessage(''); return true; }
    catch (e) {
      if (e instanceof ApiError && e.status === 401) onSignedOut();
      setMessage(e instanceof Error ? e.message : 'Something went wrong');
      if (e instanceof ApiError && e.status === 409) await api('GET', '/state').then(setState).catch(() => {});
      return false;
    } finally { if (!quiet) { running.current = false; setBusy(false); } }
  }, [onSignedOut]);

  useEffect(() => { if (!message) return; const t = setTimeout(() => setMessage(''), 8000); return () => clearTimeout(t); }, [message]);
  // Picks up changes made on another device when this one comes back into view.
  useEffect(() => {
    const refresh = () => { if (document.visibilityState === 'visible' && !running.current) api('GET', '/state').then(setState).catch(() => {}); };
    document.addEventListener('visibilitychange', refresh);
    return () => document.removeEventListener('visibilitychange', refresh);
  }, []);
  useEffect(() => {
    const t = state.settings.theme;
    if (t === 'system') delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = t;
    try { localStorage.setItem('recall-theme', t); } catch { /* storage may be blocked */ }
  }, [state.settings.theme]);

  const value = useMemo<Store>(() => {
    const session = state.sessions.find((s) => s.status === 'active') ?? state.sessions.at(-1);
    const offset = offsetAt(state.settings.timezone, Date.now());
    return {
      offset, state, busy, send, session, memory: replay(state.attempts, offset),
      items: state.items.filter((i) => i.sessionId === session?.id).sort((a, b) => a.position - b.position),
      seq: Math.max(0, ...state.sessions.map((s) => s.seq ?? 0)), notify: setMessage,
      signOut: async () => { await disablePush().catch(() => {}); await api('POST', '/logout').catch(() => {}); onSignedOut(); },
    };
  }, [state, busy, send, onSignedOut]);

  return (
    <Ctx.Provider value={value}>
      {children}
      <div role="status" className="toast-region">{message && <div className="toast"><span>{message}</span><button className="quiet" onClick={() => setMessage('')}>Dismiss</button></div>}</div>
    </Ctx.Provider>
  );
}

/** Topics that need work, weakest first. */
export const weakIn = (memory: Map<string, Memory>) => weakTopics([...memory].map(([id, m]) => ({ topic: patternOf(problemById.get(id)!), m })));
/** The problem this one is standing in for, if there is one that keeps going badly. */
export const helpsWith = (p: Problem, memory: Map<string, Memory>) => {
  if (isStuck(memory.get(p.id))) return undefined;
  const id = [...memory].find(([k, m]) => k !== p.id && isStuck(m) && patternOf(problemById.get(k)!) === patternOf(p))?.[0];
  return id && problemById.get(id)!.name;
};
export function returnsLabel(m: Memory, seq: number) {
  const left = m.lastSeq + m.interval - seq;
  return left <= 0 ? 'Ready' : isStuck(m) ? 'After a similar problem' : left === 1 ? 'Next session' : `In ${left} sessions`;
}
export function links(p: Problem, site: Settings['site']) {
  const nc = { label: 'NeetCode', url: p.neetcode }, lc = { label: 'LeetCode', url: p.leetcode };
  const open = [...(site === 'leetcode' ? [lc, nc] : [nc, lc]), { label: 'GeeksforGeeks', url: p.geeksforgeeks }, { label: 'takeuforward', url: p.takeuforward }].filter((l) => l.url && !(l === lc && p.premium));
  const [main = lc, other = null] = open as { label: string; url: string }[];
  return { main: main as { label: string; url: string }, other, free: open.length > 0 };
}
export const dateLabel = (t: number) => new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }).format(t);
