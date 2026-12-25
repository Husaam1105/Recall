import { useId, useState } from 'react';
import type { Difficulty } from '../../shared/types.ts';
import { listProblems, patternOf, PATTERNS, problemById } from '../../shared/problems.ts';
import { useStore, weakIn } from '../store.tsx';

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

/** Recall picks, or only the chosen topics. Ones already started come first in reach; the rest are a tap away. */
export function Topics({ value, onChange, label, disabled }: { value: string[]; onChange: (v: string[]) => void; label: string; disabled?: boolean }) {
  const { state, memory } = useStore(), [open, setOpen] = useState(value.length > 0), [all, setAll] = useState(false);
  const weak = weakIn(memory), touched = [...memory.keys(), ...state.problemStates.filter((s) => s.knowledge !== 'never').map((s) => s.problemId)];
  const started = new Set(touched.map((id) => patternOf(problemById.get(id)!))), listed = new Set([...listProblems(state.settings.list).map(patternOf), ...started]);
  const topics = PATTERNS.filter((t) => listed.has(t) || value.includes(t)), near = topics.filter((t) => started.has(t) || value.includes(t) || t === state.settings.currentTopic);
  const shown = (all || !near.length ? topics : near).sort((a, b) => Number(weak.includes(b)) - Number(weak.includes(a)) || PATTERNS.indexOf(a) - PATTERNS.indexOf(b));
  return (
    <div className="topic-choice" role="group" aria-label={label}>
      <div className="choices">
        <button type="button" disabled={disabled} aria-pressed={!open} onClick={() => { setOpen(false); if (value.length) onChange([]); }}>Pick for me</button>
        <button type="button" disabled={disabled} aria-pressed={open} onClick={() => setOpen(true)}>Choose topics</button>
      </div>
      {!open ? <p className="muted small">A mix of what is due, with extra turns for topics that need work.</p> : <>
        <div className="choices topic-list">
          {shown.map((t) => <button key={t} type="button" disabled={disabled} aria-pressed={value.includes(t)} onClick={() => onChange(value.includes(t) ? value.filter((x) => x !== t) : PATTERNS.filter((x) => x === t || value.includes(x)))}>{t}{weak.includes(t) && <small>Needs work</small>}</button>)}
        </div>
        {shown.length < topics.length && <button type="button" className="quiet" onClick={() => setAll(true)}>Show all {topics.length} topics</button>}
      </>}
    </div>
  );
}

/** Chooses how many problems, how hard and from which topics, for the session on screen or for a new one. */
export function PlanPicker({ sessionId, more = false, onDone }: { sessionId?: string; more?: boolean; onDone?: () => void }) {
  const { state, session, send, busy } = useStore(), id = useId(), { settings } = state;
  const current = sessionId && session!.plan.size ? session!.plan : { size: settings.sessionSize, difficulties: settings.difficulties, topics: settings.topics };
  const [size, setSize] = useState(more ? 1 : current.size), [difficulties, setDifficulties] = useState(current.difficulties), [topics, setTopics] = useState(current.topics), [remember, setRemember] = useState(false);
  const words = `${size}${more ? ' more' : ''} ${difficulties.map((d) => d.toLowerCase()).join(' or ')} ${size === 1 ? 'problem' : 'problems'}${topics.length === 1 ? ` in ${topics[0]}` : topics.length ? ` in ${topics.length} topics` : ''}`.replace(/ +/g, ' ');
  return (
    <form className="planner" onSubmit={async (e) => { e.preventDefault(); if (await send('POST', '/session/plan', { sessionId, size, difficulties, topics, remember })) onDone?.(); }}>
      <h3 id={id}>{more ? 'How many more?' : 'How many?'}</h3>
      <div className="choices" role="group" aria-labelledby={id}>{SIZES.map((n) => <button key={n} type="button" aria-pressed={n === size} onClick={() => setSize(n)}>{n}</button>)}</div>
      <h3>How hard?</h3>
      <Levels label="How hard?" value={difficulties} onChange={setDifficulties} />
      <h3>Which topics?</h3>
      <Topics label="Which topics?" value={topics} onChange={setTopics} />
      {!more && <label className="check"><input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />Make this my usual session</label>}
      <div className="planner-end"><button className="primary" disabled={busy}>Get {words}</button>{onDone && <button type="button" className="quiet" onClick={onDone}>Cancel</button>}</div>
    </form>
  );
}
