import { useEffect, useState } from 'react';

interface T { total: number; since: number | null }
const key = (id: string) => `recall-timer-${id}`;
const load = (id: string): T => { try { return JSON.parse(localStorage.getItem(key(id))!) ?? { total: 0, since: null }; } catch { return { total: 0, since: null }; } };
const elapsed = (t: T) => t.total + (t.since ? Date.now() - t.since : 0);
export const timerSeconds = (id: string) => { const s = Math.round(elapsed(load(id)) / 1000); return s > 0 ? Math.min(s, 86400) : null; };
export const clearTimer = (id: string) => { try { localStorage.removeItem(key(id)); } catch { /* storage may be blocked */ } };

/** Optional. Survives a refresh and keeps running in the background. */
export function Timer({ id, guide }: { id: string; guide: number }) {
  const [t, setT] = useState(() => load(id));
  const [, tick] = useState(0);
  useEffect(() => { if (!t.since) return; const i = setInterval(() => tick((n) => n + 1), 1000); return () => clearInterval(i); }, [t.since]);
  const update = (n: T) => { setT(n); try { localStorage.setItem(key(id), JSON.stringify(n)); } catch { /* storage may be blocked */ } };
  const s = Math.floor(elapsed(t) / 1000), label = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  return (
    <div className="timer">
      <button onClick={() => update(t.since ? { total: elapsed(t), since: null } : { ...t, since: Date.now() })}>{t.since ? 'Pause timer' : s ? 'Resume timer' : 'Start timer'}</button>
      {s > 0 || t.since ? <span className="clock" role="timer">{label}</span> : <span className="muted small">about {guide} min</span>}
    </div>
  );
}
