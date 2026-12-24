import { useEffect, useState } from 'react';
import { Icon } from './Icon.tsx';

interface T { total: number; since: number | null }
const key = (id: string) => `recall-stopwatch-${id}`;
const load = (id: string): T => { try { return JSON.parse(localStorage.getItem(key(id))!) ?? { total: 0, since: null }; } catch { return { total: 0, since: null }; } };
const elapsed = (t: T) => t.total + (t.since ? Date.now() - t.since : 0);
export const timerSeconds = (id: string) => { const s = Math.round(elapsed(load(id)) / 1000); return s > 0 ? Math.min(s, 86400) : null; };

/** Off until someone starts it. Survives a refresh and keeps running in the background. */
export function useTimer(id: string) {
  const [t, setT] = useState(() => load(id));
  const [, tick] = useState(0);
  useEffect(() => { if (!t.since) return; const i = setInterval(() => tick((n) => n + 1), 1000); return () => clearInterval(i); }, [t.since]);
  const update = (n: T) => { setT(n); try { localStorage.setItem(key(id), JSON.stringify(n)); } catch { /* storage may be blocked */ } };
  const s = Math.floor(elapsed(t) / 1000);
  return {
    started: s > 0 || t.since !== null, running: t.since !== null, label: `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`,
    reset: () => { setT({ total: 0, since: null }); try { localStorage.removeItem(key(id)); } catch { /* storage may be blocked */ } },
    start: () => { if (!t.since) update({ ...t, since: Date.now() }); }, toggle: () => update(t.since ? { total: elapsed(t), since: null } : { ...t, since: Date.now() }),
  };
}
export function Clock({ timer }: { timer: ReturnType<typeof useTimer> }) {
  return (
    <div className="timer">
      <button className="round" aria-label={timer.running ? 'Pause timer' : 'Resume timer'} onClick={timer.toggle}><Icon name={timer.running ? 'pause' : 'play'} /></button>
      <span className="clock" role="timer">{timer.label}</span>{!timer.running && <span className="muted">Paused</span>}<button className="quiet" onClick={timer.reset}>Remove timer</button>
    </div>
  );
}
