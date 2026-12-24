import { useEffect, useRef, useState } from 'react';
import { daysBetween, localDay } from '../../core/clock.ts';
import { patternOf, problemById } from '../../shared/problems.ts';
import type { Rating, SessionItem } from '../../shared/types.ts';
import { Hops, nextGap, Returns } from '../components/Hops.tsx';
import { Icon } from '../components/Icon.tsx';
import { Menu } from '../components/Menu.tsx';
import { Badge, EditRating, RATINGS, ratingName } from '../components/Rating.tsx';
import { Learning, sessionFields } from '../components/Topic.tsx';
import { Note } from '../components/Note.tsx';
import { Clock, timerSeconds, useTimer } from '../components/Timer.tsx';
import { dateLabel, links, returnsLabel, useStore } from '../store.tsx';

const BREAK = 5; // days away before we say welcome back
/** Rough minutes to spend before asking for help. New problems get longer. */
const guideFor = (item: SessionItem) => (item.slot === 'C' ? 25 : 15);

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
    ? <div className="panel solo"><h1>No question to show yet</h1><p>Choose a topic to learn in <a href="/settings">Settings</a>. You can also mark more problems as attempted in the <a href="/library">library</a>.</p><button onClick={() => { asked.current = false; setFailed(false); void send('POST', '/session/ensure', {}).then((ok) => setFailed(!ok)); }}>Try again</button></div>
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
  const fields = sessionFields(state.settings.currentTopic);
  const low = session!.mode === 'low', sessionId = session!.id;

  const left = items.filter((i) => i.outcome === 'pending').reduce((n, i) => n + guideFor(i), 0);
  return (
    <>
      {back && <p className="welcome">Good to see you. Here is one place to start{low ? '.' : ', or do just one question.'}</p>}
      <div className="desk">
        <Question key={item.id} item={item} field={fields[at % 3]!} place={items.length > 1 ? `Problem ${at + 1} of ${items.length}` : 'Just this one'} onNext={() => { const n = items.findIndex((i) => i.outcome === 'pending'); if (n >= 0) setIndex(n); }} />
        <aside className="side" aria-label="This session">
          <section className="panel session">
          <header><h2>This session</h2><span className="muted">{left ? `About ${left} min left` : 'All answered'}</span></header>
          <ol className="path-list" aria-label="Questions in this session">
            {items.map((i, n) => {
              const rating = state.attempts.find((a) => a.itemId === i.id)?.rating, p = problemById.get(i.problemId)!;
              const status = rating ? ratingName(rating) : i.outcome === 'pending' ? `${p.difficulty}, about ${guideFor(i)} min` : i.outcome === 'not_seen' ? 'Not seen before' : 'Skipped';
              return (
                <li key={i.id}><button aria-current={n === at ? 'step' : undefined} onClick={() => setIndex(n)}>
                  <span className="sr">Question {n + 1}, </span>{rating ? <Badge rating={rating} /> : <span className={`badge field f${fields[n % 3]}`} aria-hidden="true">{n + 1}</span>}
                  <span><strong>{p.name}</strong><span className="sr">, </span><span className="muted small">{status}</span></span>
                </button></li>
              );
            })}
          </ol>
          <footer>
            {low
              ? !rated && <button disabled={busy} onClick={() => send('POST', '/session/mode', { sessionId, mode: 'normal' })}>Back to a full session</button>
              : !rated && items.length > 1 && <button disabled={busy} onClick={async () => { if (await send('POST', '/session/mode', { sessionId, mode: 'low' })) setIndex(0); }}>Low energy? Do just one</button>}
            {rated && <button disabled={busy} onClick={() => send('POST', '/session/finish', { sessionId })}>End session here</button>}
            <button className="quiet" disabled={busy} onClick={() => send('POST', '/session/restart', { sessionId })}>Swap these problems</button>
          </footer>
          </section>
          <Learning />
        </aside>
      </div>
    </>
  );
}

function Question({ item, field, place, onNext }: { item: SessionItem; field: number; place: string; onNext: () => void }) {
  const { state, memory, send, busy, seq } = useStore();
  const p = problemById.get(item.problemId)!, { main, other } = links(p, state.settings.site);
  const attempt = state.attempts.find((a) => a.itemId === item.id);
  const past = state.attempts.filter((a) => a.problemId === p.id && a.itemId !== item.id);
  const lastNote = past.filter((a) => a.note).at(-1)?.note;
  const [revealed, setRevealed] = useState(false), timer = useTimer(item.id), [rating, setRating] = useState(false);
  const asking = timer.started || rating;
  const learning = item.slot === 'C', knowledge = state.problemStates.find((s) => s.problemId === p.id)?.knowledge ?? 'never';

  const rate = async (rating: Rating) => {
    if (await send('PUT', `/items/${item.id}/result`, { outcome: 'rated', attemptId: crypto.randomUUID(), rating, seconds: timerSeconds(item.id), revealed })) timer.reset();
  };
  const mark = async (outcome: 'skipped' | 'not_seen') => { if (await send('PUT', `/items/${item.id}/result`, { outcome })) onNext(); };
  const last = past.at(-1);
  const why = last ? `Last time, on ${dateLabel(last.createdAt)}: ${ratingName(last.rating).toLowerCase()}. See what comes back to you.`
    : knowledge !== 'never' ? 'You have solved this before. Try it again without notes.' : learning ? `New for you, from ${patternOf(p)}. Take your time with it.` : 'Try it from memory first.';
  const undo = () => send('PUT', `/items/${item.id}/result`, { outcome: 'pending' });

  const rateRef = useRef(rate); rateRef.current = rate;
  const canRate = item.outcome === 'pending' && asking && !busy;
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
    <article className={`panel question ${attempt?.rating ?? ''} ${item.outcome === 'pending' && asking ? 'is-asking' : ''}`}>
      <div className={`stage field f${field}`}>
      <div className="meta"><span>{place}</span><span>{p.difficulty}</span>{learning && <span>Learning {patternOf(p)}</span>}{p.premium && <span>{p.neetcode ? 'Needs Premium on LeetCode' : 'Needs LeetCode Premium'}</span>}</div>
      {item.outcome === 'pending' && !asking && <figure><Hops interval={memory.get(p.id)?.interval ?? 0} /><figcaption>Solve it on your own and you may not see it for {nextGap(memory.get(p.id)?.interval ?? 0)} sessions.</figcaption></figure>}
      {attempt && <figure><Returns items={[{ gap: Math.max(1, memory.get(p.id)!.lastSeq + memory.get(p.id)!.interval - seq), rating: attempt.rating }]} /></figure>}
      <h1>{p.name}</h1>
      {item.outcome === 'pending' ? (
        <>
          {!asking && <p className="why">{why}</p>}
          {timer.started && <Clock timer={timer} guide={guideFor(item)} />}
          <div className="open">
            <a className={`button ${asking ? 'quiet' : 'primary big'}`} href={main.url} target="_blank" rel="noreferrer" onClick={timer.start} onAuxClick={timer.start}>{timer.started ? 'Open again' : `Start on ${main.label}`}<Icon name="out" /></a>
            {other && <a className="button quiet" href={other.url} target="_blank" rel="noreferrer" onClick={timer.start}>{timer.started ? other.label : `or on ${other.label}`}</a>}
          </div>
        </>
      ) : attempt ? <p className="outcome"><Badge rating={attempt.rating} /><span><strong>{ratingName(attempt.rating)}</strong><span>Comes back: {returnsLabel(memory.get(p.id)!, seq).toLowerCase()}</span></span></p>
        : <p className="why">{item.outcome === 'not_seen' ? `Moved back to new ${patternOf(p)} problems.` : state.problemStates.find((s) => s.problemId === p.id)?.paused ? 'Paused. You can bring it back from the library.' : 'Skipped. It stays in the pool.'}</p>}
      </div>

      {item.outcome === 'pending' ? (
        <>
          {asking ? (
            <section className="asking">
              <h2 id="rate">How did it go?</h2>
              <div className="ratings" role="group" aria-labelledby="rate">
                {RATINGS.map((r, n) => (
                  <button key={r.value} className={`rate ${r.value}`} disabled={busy} onClick={() => rate(r.value)}>
                    <Icon name={r.value} /><strong>{r.name}</strong><span>{r.meaning}</span><kbd aria-hidden="true">{n + 1}</kbd>
                  </button>
                ))}
              </div>
            </section>
          ) : null}
          {revealed && (
            <div className="hint">
              <p><strong>Topic:</strong> {p.topic}</p>
              {lastNote && <p><strong>Your last note:</strong> {lastNote}</p>}
              <p className="muted small">If this helped, "Needed help" is the honest rating.</p>
            </div>
          )}
          <div className="extras">
            {!asking && <button className="quiet" onClick={() => setRating(true)}>Already done? Rate it</button>}
            {!learning && !revealed && <button className="quiet" onClick={() => setRevealed(true)}>{lastNote ? 'Show topic and my last note' : 'Need a nudge? Show topic'}</button>}
            {learning && !revealed && lastNote && <button className="quiet" onClick={() => setRevealed(true)}>Show my last note</button>}
            <button className="quiet" disabled={busy} onClick={() => mark('skipped')}>Skip</button>
            <Menu label="More options">
              {!past.length && knowledge !== 'never' && <button disabled={busy} onClick={() => mark('not_seen')}>I have not seen this before</button>}
              <button disabled={busy} onClick={async () => { if (await send('PATCH', `/problems/${p.id}`, { paused: true })) await mark('skipped'); }}>Don't ask again</button>
            </Menu>
          </div>
        </>
      ) : attempt ? (
        <div className="result">
          <Note attemptId={attempt.id} note={attempt.note} label="Leave yourself a note (optional)" />
          <div className="open"><button className="primary big" onClick={onNext}>Next problem</button>{p.video && <a className="button" href={p.video} target="_blank" rel="noreferrer">Watch explanation</a>}<button className="quiet" disabled={busy} onClick={undo}>Undo rating</button></div>
        </div>
      ) : (
        <div className="result">
          <div className="open"><button className="primary big" onClick={onNext}>Next problem</button><button className="quiet" disabled={busy} onClick={undo}>Undo</button></div>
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
  const landed = items.filter((i) => i.outcome === 'rated').map((i) => { const m = memory.get(i.problemId)!; return { name: problemById.get(i.problemId)!.name, gap: Math.max(1, m.lastSeq + m.interval - seq), rating: m.lastRating }; });
  const amount = landed.length === 1 ? 'One problem' : landed.length === 2 ? 'Two problems' : 'Three problems';
  const best = landed.filter((l) => l.gap >= 5).sort((a, b) => b.gap - a.gap)[0], [changing, setChanging] = useState('');
  const own = [...memory.values()].filter((m) => m.greens > 0).length;
  return (
    <div className="desk">
      <section className="panel finished">
        <div className={`stage field f${sessionFields(state.settings.currentTopic)[3]}`}>{landed.length > 0 && <figure><Returns items={landed} /></figure>}<h1>{!done ? 'Nothing recorded, and that is fine' : back ? 'You are back, and that is one session done' : 'Done for today'}</h1>
        <p className="why">{done ? `${amount} practised, and you can stop here. ${best ? `${best.name} is off your plate for ${best.gap} sessions.` : 'Your next session will be here when you return.'}` : 'Every question went back to the pool.'}</p></div>
        <ul className="results">
          {items.filter((i) => i.outcome !== 'released' && i.outcome !== 'returned').map((i) => {
            const p = problemById.get(i.problemId)!, a = state.attempts.find((x) => x.itemId === i.id);
            return (
              <li key={i.id}>
                {a ? <Badge rating={a.rating} /> : <span className="badge"><Icon name="skip" /></span>}
                <div><strong>{p.name}</strong><span className="muted small">{a ? `Comes back: ${returnsLabel(memory.get(p.id)!, seq).toLowerCase()}` : i.outcome === 'not_seen' ? 'Not seen before' : 'Skipped'}</span></div>
                {a && changing === a.id && <EditRating attemptId={a.id} rating={a.rating} name={p.name} />}
                <Menu label={`More options for ${p.name}`}>
                  {a && <button onClick={() => setChanging(a.id)}>Change rating</button>}
                  {a && <button onClick={() => setNoting(a.id)}>{a.note ? 'Edit note' : 'Add note'}</button>}
                  <button disabled={busy} onClick={() => send('PUT', `/items/${i.id}/result`, { outcome: 'pending' })}>Undo</button>
                </Menu>
                {a && (noting === a.id ? <Note key={a.id} attemptId={a.id} note={a.note} label={`Note on ${p.name}`} /> : a.note && <p className="note-text">{a.note}</p>)}
              </li>
            );
          })}
        </ul>
      </section>
      <aside className="side after">
        <section className="panel session">
        <h2>So far</h2>
        <p className="so-far"><strong>{memory.size}</strong> {memory.size === 1 ? 'problem' : 'problems'} practised{own > 0 && <>, <strong>{own}</strong> solved on your own</>}.</p>
        <p className="muted">Close the tab, or keep going if you feel like it.</p>
        <footer><button className={done ? '' : 'primary'} disabled={busy} onClick={() => send('POST', '/session/ensure', {})}>Prepare another session</button></footer>
        </section>
        <Learning />
      </aside>
    </div>
  );
}
