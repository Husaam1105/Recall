import { useState } from 'react';
import { DAY } from '../../core/clock.ts';
import { compareAttempts } from '../../core/replay.ts';
import { PATTERNS, patternOf, practicePool, problemById } from '../../shared/problems.ts';
import { EditRating, ratingName } from '../components/Rating.tsx';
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
  const weak = topics.filter((t) => t.rated >= MIN_SAMPLE && t.yellow + t.red > 0).sort((a, b) => a.green / a.rated - b.green / b.rated || b.rated - a.rated).slice(0, 3);
  const now = topics.find((t) => t.name === state.settings.currentTopic);
  const history = [...state.attempts].sort(compareAttempts).reverse();

  return (
    <>
      <h1>Progress</h1>
      {rated === 0 ? <p className="lead">Rate your first question and it will show up here.</p> : (
        <p className="lead">You have solved <strong>{independent}</strong> of the <strong>{rated}</strong> {rated === 1 ? 'problem' : 'problems'} you have tried here on your own at least once.</p>
      )}
      <dl className="facts">
        <div><dt>Sessions in the last 7 days</dt><dd>{recent(7)}</dd></div>
        <div><dt>Sessions in the last 30 days</dt><dd>{recent(30)}</dd></div>
        {rated > 0 && <div><dt>Ready to revise</dt><dd>{ready} of {rated}</dd></div>}
        {now && <div><dt>{now.name} started</dt><dd>{now.rated + now.unrated} of {now.total}</dd></div>}
        {now && <div><dt>{now.name}, last try green</dt><dd>{now.rated ? `${now.green} of ${now.rated}` : 'None rated yet'}</dd></div>}
      </dl>
      <section>
        <h2>Patterns to work on</h2>
        {weak.length ? <ul className="plain">{weak.map((t) => <li key={t.name}>{t.name}: {t.green} of {t.rated} green on the last try</li>)}</ul> : <p className="muted">Nothing stands out yet. A pattern needs {MIN_SAMPLE} rated problems before it is judged.</p>}
      </section>
      <section>
        <h2>Topics by latest rating</h2>
        <ul className="bars">
          {topics.map((t) => (
            <li key={t.name}>
              <span>{t.name}</span>
              <span className="bar" aria-hidden="true">{(['green', 'yellow', 'red'] as const).map((r) => t[r] > 0 && <i key={r} className={r} style={{ width: `${(t[r] / t.total) * 100}%` }} />)}</span>
              <span className="small muted">{t.rated ? [t.green && `${t.green} green`, t.yellow && `${t.yellow} yellow`, t.red && `${t.red} red`].filter(Boolean).join(', ') + `, of ${t.total}` : t.unrated ? `${t.unrated} attempted, none rated` : 'Not started'}</span>
            </li>
          ))}
        </ul>
      </section>
      <section>
        <h2>Attempt history</h2>
        {!history.length && <p className="muted">No attempts yet.</p>}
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
      </section>
    </>
  );
}
