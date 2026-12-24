import { useEffect, useRef, useState } from 'react';
import { daysBetween, localDay } from '../../core/clock.ts';
import { listProblems, patternOf, PATTERNS, problemById } from '../../shared/problems.ts';
import type { Rating, SessionItem } from '../../shared/types.ts';
import { EditRating, Mark, RATINGS, ratingName } from '../components/Rating.tsx';
import { Note } from '../components/Note.tsx';
import { clearTimer, Timer, timerSeconds } from '../components/Timer.tsx';
import { links, returnsLabel, useStore } from '../store.tsx';

const BREAK = 5; // days away before we say welcome back

export function Today() {
  const { session, send, offset } = useStore();
  const endedEarlier = session && session.status !== 'active' && localDay(session.endedAt!, offset) < localDay(Date.now(), offset);
  const needsSession = !session || endedEarlier;
  const asked = useRef(false), [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!needsSession || asked.current) return;
    asked.current = true;
    void send('POST', '/session/ensure', {}).then((ok) => setFailed(!ok));
  }, [needsSession, send]);

  if (needsSession) return failed
    ? <><h1>No question to show yet</h1><p>Choose a topic to learn in <a href="/settings">Settings</a>. You can also mark more problems as attempted in the <a href="/library">library</a>.</p><button onClick={() => { asked.current = false; setFailed(false); void send('POST', '/session/ensure', {}).then((ok) => setFailed(!ok)); }}>Try again</button></>
    : <p className="muted" aria-busy="true">Preparing your session</p>;
  return session.status === 'active' ? <Active key={session.id} /> : <Finished />;
}

function Active() {
  const { state, session, items, send, busy, offset } = useStore();
  const firstPending = items.findIndex((i) => i.outcome === 'pending');
  const [index, setIndex] = useState(Math.max(0, firstPending));
  const at = Math.min(index, items.length - 1), item = items[at]!;
  const answered = items.filter((i) => i.outcome !== 'pending').length;
  const rated = items.some((i) => i.outcome === 'rated');
  const lastAt = Math.max(0, ...state.attempts.map((a) => a.createdAt));
  const back = answered === 0 && lastAt > 0 && daysBetween(lastAt, Date.now(), offset) >= BREAK;
  const topic = state.settings.currentTopic, touched = new Set([...state.attempts.map((a) => a.problemId), ...state.problemStates.filter((s) => s.knowledge !== 'never').map((s) => s.problemId)]);
  const unfinished = (t: string) => listProblems(state.settings.list).some((p) => patternOf(p) === t && !(state.settings.list === 'all' && p.premium) && !touched.has(p.id));
  const topicDone = topic !== '' && !unfinished(topic);
  const nextTopic = [...PATTERNS.slice(PATTERNS.indexOf(topic) + 1), ...PATTERNS].find(unfinished);
  const low = session!.mode === 'low', sessionId = session!.id;

  return (
    <>
      {back && <p className="welcome">Good to see you. Here is one place to start{low ? '.' : ', or switch to a single question below.'}</p>}
      {items.length > 1 && (
        <ol className="track" aria-label="Questions in this session">
          {items.map((i, n) => (
            <li key={i.id}><button className={state.attempts.find((a) => a.itemId === i.id)?.rating ?? i.outcome} aria-current={n === at ? 'step' : undefined} onClick={() => setIndex(n)}>
              <span className="sr">{`Question ${n + 1}, ${i.outcome === 'rated' ? ratingName(state.attempts.find((a) => a.itemId === i.id)!.rating) : i.outcome === 'pending' ? 'not answered' : i.outcome === 'not_seen' ? 'not seen before' : i.outcome}`}</span>
            </button></li>
          ))}
        </ol>
      )}
      {items.length > 1 && <p className="sr" aria-live="polite">Question {at + 1} of {items.length}</p>}
      <Question key={item.id} item={item} onNext={() => { const n = items.findIndex((i) => i.outcome === 'pending'); if (n >= 0) setIndex(n); }} />
      {topicDone && !low && <div className="hint"><p>You have started every {topic} problem.{nextTopic && ` ${nextTopic} comes next.`}</p>{nextTopic && <div className="open"><button disabled={busy} onClick={() => send('PATCH', '/settings', { currentTopic: nextTopic })}>Learn {nextTopic} next</button></div>}</div>}
      <footer className="session-actions">
        {low
          ? !rated && <button className="quiet" disabled={busy} onClick={() => send('POST', '/session/mode', { sessionId, mode: 'normal' })}>Back to a full session</button>
          : !rated && items.length > 1 && <button className="quiet" disabled={busy} onClick={async () => { if (await send('POST', '/session/mode', { sessionId, mode: 'low' })) setIndex(0); }}>Low energy: just one question</button>}
        {rated && <button className="quiet" disabled={busy} onClick={() => send('POST', '/session/finish', { sessionId })}>End session here</button>}
        <button className="quiet" disabled={busy} onClick={() => send('POST', '/session/restart', { sessionId })}>Swap for a fresh session</button>
      </footer>
    </>
  );
}

function Question({ item, onNext }: { item: SessionItem; onNext: () => void }) {
  const { state, memory, send, busy, seq } = useStore();
  const p = problemById.get(item.problemId)!, { main, other } = links(p, state.settings.site);
  const attempt = state.attempts.find((a) => a.itemId === item.id);
  const past = state.attempts.filter((a) => a.problemId === p.id && a.itemId !== item.id);
  const lastNote = past.filter((a) => a.note).at(-1)?.note;
  const [revealed, setRevealed] = useState(false);
  const learning = item.slot === 'C', knowledge = state.problemStates.find((s) => s.problemId === p.id)?.knowledge ?? 'never';

  const rate = async (rating: Rating) => {
    if (await send('PUT', `/items/${item.id}/result`, { outcome: 'rated', attemptId: crypto.randomUUID(), rating, seconds: timerSeconds(item.id), revealed })) clearTimer(item.id);
  };
  const mark = async (outcome: 'skipped' | 'not_seen') => { if (await send('PUT', `/items/${item.id}/result`, { outcome })) onNext(); };
  const undo = () => send('PUT', `/items/${item.id}/result`, { outcome: 'pending' });

  const rateRef = useRef(rate); rateRef.current = rate;
  const canRate = item.outcome === 'pending' && !busy;
  useEffect(() => {
    if (!canRate) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.repeat || (e.target as HTMLElement).closest('input, textarea, select')) return;
      const r = RATINGS[Number(e.key) - 1];
      if (r) void rateRef.current(r.value);
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [canRate]);

  return (
    <article className="question">
      <h1>{p.name}</h1>
      <p className="meta"><span>{learning ? `Learning: ${patternOf(p)}` : 'From memory'}</span><span>{p.difficulty}</span>{p.premium && <span>{p.neetcode ? 'Needs Premium on LeetCode' : 'Needs LeetCode Premium'}</span>}</p>

      {item.outcome === 'pending' ? (
        <>
          <div className="open">
            <a className="button primary" href={main.url} target="_blank" rel="noreferrer">Open on {main.label}</a>
            {other && <a className="button" href={other.url} target="_blank" rel="noreferrer">{other.label}</a>}
            <Timer id={item.id} guide={learning ? 25 : 15} />
          </div>
          <h2 id="rate">How did it go?</h2>
          <div className="ratings" role="group" aria-labelledby="rate">
            {RATINGS.map((r, n) => (
              <button key={r.value} className={`rate ${r.value}`} disabled={busy} onClick={() => rate(r.value)}>
                <strong><span className="dot" />{r.name}<kbd aria-hidden="true">{n + 1}</kbd></strong><span>{r.meaning}</span>
              </button>
            ))}
          </div>
          {revealed && (
            <div className="hint">
              <p><strong>Topic:</strong> {p.topic}</p>
              {lastNote && <p><strong>Your last note:</strong> {lastNote}</p>}
              <p className="muted small">If this helped, Yellow is the honest rating.</p>
            </div>
          )}
          <div className="aside">
            {!learning && !revealed && <button className="quiet" onClick={() => setRevealed(true)}>{lastNote ? 'Show topic and my last note' : 'Show topic'}</button>}
            {learning && !revealed && lastNote && <button className="quiet" onClick={() => setRevealed(true)}>Show my last note</button>}
            {!past.length && knowledge !== 'never' && <button className="quiet" disabled={busy} onClick={() => mark('not_seen')}>Not seen before</button>}
            <button className="quiet" disabled={busy} onClick={() => mark('skipped')}>Skip</button>
            <button className="quiet" disabled={busy} onClick={async () => { if (await send('PATCH', `/problems/${p.id}`, { paused: true })) await mark('skipped'); }}>Don't ask again</button>
          </div>
        </>
      ) : attempt ? (
        <div className="result">
          <p><Mark rating={attempt.rating} /><span className="muted">Comes back: {returnsLabel(memory.get(p.id)!, seq).toLowerCase()}</span></p>
          <Note attemptId={attempt.id} note={attempt.note} />
          <div className="open"><button className="primary" onClick={onNext}>Next question</button>{p.video && <a className="button" href={p.video} target="_blank" rel="noreferrer">Watch explanation</a>}<button className="quiet" disabled={busy} onClick={undo}>Undo rating</button></div>
        </div>
      ) : (
        <div className="result">
          <p>{item.outcome === 'not_seen' ? `Moved back to new ${patternOf(p)} problems.` : state.problemStates.find((s) => s.problemId === p.id)?.paused ? 'Paused. You can bring it back from the library.' : 'Skipped. It stays in the pool.'}</p>
          <div className="open"><button className="primary" onClick={onNext}>Next question</button><button className="quiet" disabled={busy} onClick={undo}>Undo</button></div>
        </div>
      )}
    </article>
  );
}

function Finished() {
  const { state, session, items, memory, send, busy, seq, offset } = useStore();
  const done = session!.status === 'completed';
  const mine = new Set(items.map((i) => i.id));
  const before = Math.max(0, ...state.attempts.filter((a) => !mine.has(a.itemId)).map((a) => a.createdAt));
  const [noting, setNoting] = useState('');
  const back = done && before > 0 && daysBetween(before, session!.endedAt!, offset) >= BREAK;
  return (
    <>
      <h1>{!done ? 'Nothing recorded, and that is fine' : back ? 'You are back, and that is one session done' : 'Session done'}</h1>
      <p className="lead">{done ? 'That is enough for today. Your next session will be here when you return.' : 'Every question went back to the pool.'}</p>
      <ul className="summary">
        {items.filter((i) => i.outcome !== 'released' && i.outcome !== 'returned').map((i) => {
          const p = problemById.get(i.problemId)!, a = state.attempts.find((x) => x.itemId === i.id);
          return (
            <li key={i.id}>
              <div className="summary-head"><strong>{p.name}</strong><span className="muted small">{a ? returnsLabel(memory.get(p.id)!, seq) : i.outcome === 'not_seen' ? 'Not seen before' : 'Skipped'}</span>
                {a && <EditRating attemptId={a.id} rating={a.rating} name={p.name} />}
                {a && !a.note && noting !== a.id && <button className="quiet" onClick={() => setNoting(a.id)}>Add note<span className="sr"> on {p.name}</span></button>}
                <button className="quiet" disabled={busy} onClick={() => send('PUT', `/items/${i.id}/result`, { outcome: 'pending' })}>Undo</button></div>
              {a && (a.note || noting === a.id) && <Note key={a.id} attemptId={a.id} note={a.note} label={`Note on ${p.name}`} />}
            </li>
          );
        })}
      </ul>
      <button className={done ? '' : 'primary'} disabled={busy} onClick={() => send('POST', '/session/ensure', {})}>Prepare another session</button>
    </>
  );
}
