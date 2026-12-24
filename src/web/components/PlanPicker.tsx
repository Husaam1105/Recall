import { useId, useState } from 'react';
import type { Difficulty } from '../../shared/types.ts';
import { useStore } from '../store.tsx';

const LEVELS: Difficulty[] = ['Easy', 'Medium', 'Hard'], SIZES = [1, 2, 3, 4, 5];

/** Any mix of difficulties. Choosing all three is the same as any. */
export function Levels({ value, onChange, label, disabled }: { value: Difficulty[]; onChange: (v: Difficulty[]) => void; label: string; disabled?: boolean }) {
  const toggle = (d: Difficulty) => { const next = LEVELS.filter((x) => (x === d ? !value.includes(x) : value.includes(x))); onChange(next.length === LEVELS.length ? [] : next); };
  return (
    <div className="choices" role="group" aria-label={label}>
      <button type="button" disabled={disabled} aria-pressed={!value.length} onClick={() => onChange([])}>Any</button>
      {LEVELS.map((d) => <button key={d} type="button" disabled={disabled} aria-pressed={value.includes(d)} onClick={() => toggle(d)}>{d}</button>)}
    </div>
  );
}

/** Chooses how many problems and how hard, for the session on screen or for a new one. */
export function PlanPicker({ sessionId, more = false, onDone }: { sessionId?: string; more?: boolean; onDone?: () => void }) {
  const { state, session, send, busy } = useStore(), id = useId(), { settings } = state;
  const current = sessionId && session!.plan.size ? session!.plan : { size: settings.sessionSize, difficulties: settings.difficulties };
  const [size, setSize] = useState(more ? 1 : current.size), [difficulties, setDifficulties] = useState(current.difficulties), [remember, setRemember] = useState(false);
  const words = `${size}${more ? ' more' : ''} ${difficulties.map((d) => d.toLowerCase()).join(' or ')} ${size === 1 ? 'problem' : 'problems'}`.replace(/ +/g, ' ');
  return (
    <form className="planner" onSubmit={async (e) => { e.preventDefault(); if (await send('POST', '/session/plan', { sessionId, size, difficulties, remember })) onDone?.(); }}>
      <h3 id={id}>{more ? 'How many more?' : 'How many?'}</h3>
      <div className="choices" role="group" aria-labelledby={id}>{SIZES.map((n) => <button key={n} type="button" aria-pressed={n === size} onClick={() => setSize(n)}>{n}</button>)}</div>
      <h3>How hard?</h3>
      <Levels label="How hard?" value={difficulties} onChange={setDifficulties} />
      {!more && <label className="check"><input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />Make this my usual session</label>}
      <div className="planner-end"><button className="primary" disabled={busy}>Get {words}</button>{onDone && <button type="button" className="quiet" onClick={onDone}>Cancel</button>}</div>
    </form>
  );
}
