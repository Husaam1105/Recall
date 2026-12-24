import { useState } from 'react';
import { DAY } from '../../core/clock.ts';
import { compareAttempts } from '../../core/replay.ts';
import { PATTERNS, patternOf, practicePool, problemById } from '../../shared/problems.ts';
import { Badge, EditRating, ratingName } from '../components/Rating.tsx';
import { Drawing, Learning, topicField } from '../components/Topic.tsx';
import { Note } from '../components/Note.tsx';
import { dateLabel, returnsLabel, useStore } from '../store.tsx';

const MIN_SAMPLE = 3; // fewer rated problems than this says nothing about a pattern

export function Progress() {
  const { state, memory, seq } = useStore();
  const [shown, setShown] = useState(20), [editing, setEditing] = useState('');
  const knowledge = new Map(state.problemStates.map((s) => [s.problemId, s.knowledge]));
  const pool = practicePool(state.settings.list, [...knowledge.keys(), ...memory.keys()]);
  const ready = [...memory.values()].filter((m) => returnsLabel(m, seq) === 'Ready').length;
  const topics = PATTERNS.map((name) => {
    const all = pool.filter((p) => patternOf(p) === name), rated = all.flatMap((p) => memory.get(p.id) ?? []);
    const n = (r: string) => rated.filter((m) => m.lastRating === r).length;
    return { name, total: all.length, rated: rated.length, green: n('green'), yellow: n('yellow'), red: n('red'), unrated: all.filter((p) => !memory.has(p.id) && (knowledge.get(p.id) ?? 'never') !== 'never').length };
  }).filter((t) => t.total);
  const rated = memory.size, independent = [...memory.values()].filter((m) => m.greens > 0).length;
  const recent = (days: number) => state.sessions.filter((s) => s.status === 'completed' && s.endedAt! >= Date.now() - days * DAY).length;
  const covered = topics.reduce((n, t) => n + t.rated + t.unrated, 0);
  const weak = topics.filter((t) => t.rated >= MIN_SAMPLE && t.yellow + t.red > 0).sort((a, b) => a.green / a.rated - b.green / b.rated || b.rated - a.rated).slice(0, 3);
  const started = topics.filter((t) => t.rated + t.unrated > 0), ahead = topics.filter((t) => !started.includes(t));
  const history = [...state.attempts].sort(compareAttempts).reverse();

  return (
    <>
      <div className="stage field f2 headline">
        <div><h1>Progress</h1>
          <div><p className="lead">{covered === 0 ? 'Rate your first problem and it will show up here.' : `${covered.toLocaleString('en-IN')} ${covered === 1 ? 'problem' : 'problems'} covered so far.`}</p>
            {rated > 0 && <p className="sub">{rated} practised in Recall{independent > 0 ? `, ${independent} solved on your own.` : '. Each one comes back until you can solve it on your own.'}</p>}</div></div>
        {rated > 0 && <div className="beads" aria-hidden="true">{[...memory.values()].slice(-60).map((m, i) => <Badge key={i} rating={m.lastRating} />)}</div>}
      </div>
      <div className="desk">
        <section className="panel">
          <h2>Topics</h2>
          {!started.length && <p className="muted">Topics appear here as you practise them.</p>}
          <ul className="bars tiles">
            {started.map((t) => (
              <li key={t.name}>
                <span className={`swatch ${topicField(t.name)}`}><Drawing topic={t.name} /></span>
                <span className="bar-head"><strong>{t.name}</strong><span className="small muted">{t.rated + t.unrated} of {t.total} started</span></span>
                <span className="bar" aria-hidden="true">{(['green', 'yellow', 'red', 'unrated'] as const).map((r) => t[r] > 0 && <i key={r} className={r} style={{ width: `${(t[r] / t.total) * 100}%` }} />)}</span>
                <span className="small muted">{[t.green && `${t.green} solved`, t.yellow && `${t.yellow} needed help`, t.red && `${t.red} not yet`, t.unrated && `${t.unrated} done before Recall`].filter(Boolean).join(', ')}</span>
              </li>
            ))}
          </ul>
          {started.length > 0 && <p className="legend-row muted small"><span><i className="green" />Solved</span><span><i className="yellow" />Needed help</span><span><i className="red" />Not yet</span><span><i className="unrated" />Done before Recall</span></p>}
          {ahead.length > 0 && <details className="ahead"><summary>{ahead.length === 1 ? '1 topic' : `${ahead.length} topics`} ahead</summary><p className="muted">{ahead.map((t) => t.name).join(', ')}</p></details>}
        </section>
        <aside className="side">
          <Learning />
          <section className="panel session">
          {(recent(30) > 0 || ready > 0) && <><h2>Lately</h2>
          <dl className="facts">
            {recent(30) > 0 && <><div><dt>Sessions this week</dt><dd>{recent(7)}</dd></div><div><dt>Sessions this month</dt><dd>{recent(30)}</dd></div></>}
            {ready > 0 && <div><dt>Ready to revise</dt><dd>{ready}</dd></div>}
          </dl></>}
          <h2>Worth another look</h2>
          {weak.length ? <ul className="plain">{weak.map((t) => <li key={t.name}><strong>{t.name}</strong> <span className="muted">{t.green} of {t.rated} solved last time</span></li>)}</ul> : <p className="muted">Nothing stands out yet. This fills in after {MIN_SAMPLE} rated problems in a topic.</p>}
          </section>
        </aside>
      </div>
      {history.length > 0 && <section className="panel">
        <h2>History</h2>
        <ul className="history">
          {history.slice(0, shown).map((a) => {
            const name = problemById.get(a.problemId)!.name;
            return (
              <li key={a.id}>
                <div className="summary-head"><strong>{name}</strong><span className="muted small">{dateLabel(a.createdAt)}{a.seconds ? `, ${Math.max(1, Math.round(a.seconds / 60))} min` : ''}{a.originalRating !== a.rating ? `, first rated ${ratingName(a.originalRating).toLowerCase()}` : ''}</span>
                  <EditRating attemptId={a.id} rating={a.rating} name={name} />
                  <button className="quiet" aria-expanded={editing === a.id} onClick={() => setEditing(editing === a.id ? '' : a.id)}>{editing === a.id ? 'Close' : a.note ? 'Edit note' : 'Add note'}<span className="sr"> for {name}</span></button></div>
                {editing === a.id ? <Note attemptId={a.id} note={a.note} label={`Note on ${name}`} /> : a.note && <p className="small note-text">{a.note}</p>}
              </li>
            );
          })}
        </ul>
        {history.length > shown && <button onClick={() => setShown(shown + 50)}>Show older attempts</button>}
      </section>}
    </>
  );
}
