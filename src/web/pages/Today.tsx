import { useEffect, useRef, useState, type ReactNode } from 'react';
import { daysBetween, localDay } from '../../core/clock.ts';
import { patternOf, problemById } from '../../shared/problems.ts';
import { nearbySet } from '../../core/sets.ts';
import { isStuck } from '../../core/topics.ts';
import type { Rating, SessionItem } from '../../shared/types.ts';
import { Comeback } from '../components/Comeback.tsx';
import { Icon } from '../components/Icon.tsx';
import { Menu } from '../components/Menu.tsx';
import { PlanPicker } from '../components/PlanPicker.tsx';
import { Badge, EditRating, ratingName } from '../components/Rating.tsx';
import { backIn, Review, useGaps } from '../components/Review.tsx';
import { Learning, sessionFields } from '../components/Topic.tsx';
import { Note } from '../components/Note.tsx';
import { Clock, timerSeconds, useTimer } from '../components/Timer.tsx';
import { dateLabel, helpsWith, links, returnsLabel, useStore } from '../store.tsx';

/** The ratings, as they read before the problem has been tried. */
const IF: Record<Rating, string> = { green: 'If you solve it', yellow: 'If you need help', red: 'If you get stuck' };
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
    ? <div className="panel solo"><h1>No question to show yet</h1><p>Nothing fits your usual session. Choose something else here, or change your topic or problem list in <a href="/settings">Settings</a>.</p><PlanPicker /><button onClick={() => { asked.current = false; setFailed(false); void send('POST', '/session/ensure', {}).then((ok) => setFailed(!ok)); }}>Try again</button></div>
    : <p className="muted" aria-busy="true">Preparing your session</p>;
  return session.status === 'active' ? <Active key={session.id} /> : <Finished />;
}

function Active() {
  const { state, session, items: all, send, busy, offset } = useStore();
  const items = all.filter((i) => i.outcome !== 'returned'), sessionId = session!.id, plan = session!.plan;
  const [chosen, setChosen] = useState(''), [planning, setPlanning] = useState(false), [saved, setSaved] = useState<SessionItem | null>(null);
  const item = items.find((i) => i.id === chosen) ?? items.find((i) => i.outcome === 'pending') ?? items[0]!, at = items.indexOf(item);
  const answered = items.filter((i) => i.outcome !== 'pending').length, rated = items.some((i) => i.outcome === 'rated');
  const lastAt = Math.max(0, ...state.attempts.map((a) => a.createdAt));
  const back = answered === 0 && lastAt > 0 && daysBetween(lastAt, Date.now(), offset) >= BREAK;
  const fields = sessionFields(state.settings.currentTopic);
  const seen = (id: string) => state.attempts.some((a) => a.problemId === id) || (state.problemStates.find((s) => s.problemId === id)?.knowledge ?? 'never') !== 'never';
  const shown = plan.sets[plan.at]?.length ?? items.length, short = plan.size > shown;
  const change = async (path: string) => { if (await send('POST', path, { sessionId })) { setChosen(''); setSaved(null); } };

  return (
    <>
      {back && <p className="welcome">Good to see you. Here is one place to start.</p>}
      <div className="desk">
        <Question key={item.id} item={item} field={fields[at % 3]!} place={items.length > 1 ? `Problem ${at + 1} of ${items.length}` : 'Just this one'} onNext={() => setChosen('')} onSaved={() => { setChosen(''); setSaved(item); scrollTo(0, 0); }}>
          {saved && saved.id !== item.id && <Saved item={saved} onUndo={async () => { if (await send('PUT', `/items/${saved.id}/result`, { outcome: 'pending' })) { setChosen(saved.id); setSaved(null); } }} />}
        </Question>
        <aside className="side" aria-label="This session">
          <section className="panel session">
          <header><h2>This session</h2><span className="muted">{answered} of {items.length} done</span></header>
          {planning ? <PlanPicker sessionId={sessionId} more={answered > 0} onDone={() => { setPlanning(false); setChosen(''); setSaved(null); }} /> : <>
          <ol className="path-list" aria-label="Questions in this session">
            {items.map((i, n) => {
              const rating = state.attempts.find((a) => a.itemId === i.id)?.rating, p = problemById.get(i.problemId)!;
              const status = rating ? ratingName(rating) : i.outcome === 'pending' ? `${p.difficulty}, ${seen(p.id) ? 'revision' : 'new'}` : i.outcome === 'not_seen' ? 'Not seen before' : 'Skipped';
              return (
                <li key={i.id}><button aria-current={n === at ? 'step' : undefined} onClick={() => setChosen(i.id)}>
                  <span className="sr">Question {n + 1}, </span>{rating ? <Badge rating={rating} /> : <span className={`badge field f${fields[n % 3]}`} aria-hidden="true">{n + 1}</span>}
                  <span><strong>{p.name}</strong><span className="sr">, </span><span className="muted small">{status}</span></span>
                </button></li>
              );
            })}
          </ol>
          {plan.topics.length > 0 && <p className="muted small">Only from {new Intl.ListFormat('en').format(plan.topics)}.</p>}
          {short && <p className="muted small">Only {shown} {shown === 1 ? 'problem fits' : 'problems fit'} what you asked for right now.</p>}
          <footer>
            <button disabled={busy} onClick={() => setPlanning(true)}>{answered ? 'Choose what comes next' : 'Change this session'}</button>
            <div className="swap">
              {nearbySet(plan, all, -1) !== null && <button className="quiet" disabled={busy} onClick={() => change('/session/previous')}>Previous set</button>}
              <button className="quiet" disabled={busy} onClick={() => change('/session/swap')}>{nearbySet(plan, all, 1) !== null ? 'Next set' : 'Swap for others'}</button>
            </div>
            {rated && <button className="quiet" disabled={busy} onClick={() => send('POST', '/session/finish', { sessionId })}>End session here</button>}
          </footer></>}
          </section>
          <Learning />
        </aside>
      </div>
    </>
  );
}

/** Confirms the last answer above the next problem, with a way back. */
function Saved({ item, onUndo }: { item: SessionItem; onUndo: () => void }) {
  const { memory, seq, busy, state } = useStore(), m = memory.get(item.problemId), a = state.attempts.find((x) => x.itemId === item.id);
  return <p className="saved" role="status">{a ? <Badge rating={a.rating} /> : <span className="badge"><Icon name="skip" /></span>}<span><strong>{problemById.get(item.problemId)!.name}</strong> {a && m ? `comes back ${isStuck(m) ? 'after a similar problem' : backIn(m.lastSeq + m.interval - seq)}` : 'was skipped'}.</span><button className="quiet" disabled={busy} onClick={onUndo}>Undo</button></p>;
}

function Question({ item, field, place, onNext, onSaved, children }: { item: SessionItem; field: number; place: string; onNext: () => void; onSaved: () => void; children: ReactNode }) {
  const { state, memory, send, busy, seq } = useStore();
  const p = problemById.get(item.problemId)!, { main, other } = links(p, state.settings.site);
  const attempt = state.attempts.find((a) => a.itemId === item.id);
  const past = state.attempts.filter((a) => a.problemId === p.id && a.itemId !== item.id);
  const lastNote = past.filter((a) => a.note).at(-1)?.note;
  const [revealed, setRevealed] = useState(false), timer = useTimer(item.id), [open, setOpen] = useState(false), [rating, setRating] = useState<Rating | null>(null), gaps = useGaps(item);
  const best = gaps.find((g) => g.rating === 'green')!.gap, longer = best < 10 ? '10, then 20' : best < 20 ? '20' : '';
  const reviewing = open && item.outcome === 'pending';
  const learning = item.slot === 'C', knowledge = state.problemStates.find((s) => s.problemId === p.id)?.knowledge ?? 'never';

  const save = async (note: string) => {
    if (await send('PUT', `/items/${item.id}/result`, { outcome: 'rated', attemptId: crypto.randomUUID(), rating, note, seconds: timerSeconds(item.id), revealed })) { timer.reset(); onSaved(); }
  };
  const mark = async (outcome: 'skipped' | 'not_seen') => { if (await send('PUT', `/items/${item.id}/result`, { outcome })) onSaved(); };
  const last = past.at(-1);
  const helps = last ? undefined : helpsWith(p, memory);
  const why = helps ? `A similar problem to try before ${helps} comes back.` : last ? `Last time, on ${dateLabel(last.createdAt)}: ${ratingName(last.rating).toLowerCase()}. See what comes back to you.`
    : knowledge !== 'never' ? 'You have solved this before. Try it again without notes.' : learning ? `New for you, from ${patternOf(p)}. Take all the time you need.` : 'Try it from memory first.';
  const undo = () => send('PUT', `/items/${item.id}/result`, { outcome: 'pending' });

  return (
    <article className={`panel question ${attempt?.rating ?? ''} ${reviewing ? 'is-reviewing' : ''}`}>
      {!reviewing && children}
      <div className={`stage field f${field}`}>
      <div className="meta"><span>{place}</span><span>{p.difficulty}</span>{learning && <span>Learning {patternOf(p)}</span>}{p.premium && <span>{p.neetcode ? 'Needs Premium on LeetCode' : 'Needs LeetCode Premium'}</span>}</div>
      <h1>{p.name}</h1>
      {item.outcome === 'pending' ? !reviewing && (
        <>
          <p className="why">{why}</p>
          {timer.started && <Clock timer={timer} />}
          <div className="open">
            <a className="button big" href={main.url} target="_blank" rel="noreferrer">Open on {main.label}<Icon name="out" /></a>
            {other && <a className="button quiet" href={other.url} target="_blank" rel="noreferrer">or on {other.label}</a>}
            <button className="done" onClick={() => setOpen(true)}>I'm done</button>
          </div>
        </>
      ) : !attempt && <p className="why">{item.outcome === 'not_seen' ? `Moved back to new ${patternOf(p)} problems.` : state.problemStates.find((s) => s.problemId === p.id)?.paused ? 'Paused. You can bring it back from the library.' : 'Skipped. It stays in the pool.'}</p>}
      {item.outcome === 'pending' && !reviewing && <Comeback title="When you will see this again" rows={gaps.map((g) => ({ ...g, name: IF[g.rating] }))}>{longer && `Keep solving it and the wait grows to ${longer} sessions.`}</Comeback>}
      {attempt && <Comeback title="When you will see this again" rows={[{ rating: attempt.rating, name: ratingName(attempt.rating), gap: Math.max(1, memory.get(p.id)!.lastSeq + memory.get(p.id)!.interval - seq), when: returnsLabel(memory.get(p.id)!, seq).toLowerCase() }]} />}
      </div>

      {item.outcome === 'pending' ? (
        <>
          {reviewing && <Review problem={p} gaps={gaps} rating={rating} onRating={setRating} onSave={save} onBack={() => { setOpen(false); setRating(null); }} />}
          {revealed && !reviewing && (
            <div className="hint">
              <p><strong>Topic:</strong> {p.topic}</p>
              {lastNote && <p><strong>Your last note:</strong> {lastNote}</p>}
              <p className="muted small">If this helped, "Needed help" is the honest rating.</p>
            </div>
          )}
          {!reviewing && <div className="extras">
            {!timer.started && <button className="quiet" onClick={timer.start}>Time myself</button>}
            {!learning && !revealed && <button className="quiet" onClick={() => setRevealed(true)}>{lastNote ? 'Show topic and my last note' : 'Need a nudge? Show topic'}</button>}
            {learning && !revealed && lastNote && <button className="quiet" onClick={() => setRevealed(true)}>Show my last note</button>}
            <button className="quiet" disabled={busy} onClick={() => mark('skipped')}>Skip</button>
            <Menu label="More options">
              {!past.length && knowledge !== 'never' && <button disabled={busy} onClick={() => mark('not_seen')}>I have not seen this before</button>}
              <button disabled={busy} onClick={async () => { if (await send('PATCH', `/problems/${p.id}`, { paused: true })) await mark('skipped'); }}>Don't ask again</button>
            </Menu>
          </div>}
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
  const landed = items.filter((i) => i.outcome === 'rated').map((i) => { const m = memory.get(i.problemId)!; return { name: problemById.get(i.problemId)!.name, gap: Math.max(1, m.lastSeq + m.interval - seq) }; });
  const amount = landed.length === 1 ? 'One problem' : `${['', '', 'Two', 'Three', 'Four', 'Five'][landed.length] ?? landed.length} problems`;
  const best = landed.filter((l) => l.gap >= 5).sort((a, b) => b.gap - a.gap)[0], [changing, setChanging] = useState(''), [planning, setPlanning] = useState(false);
  const own = [...memory.values()].filter((m) => m.greens > 0).length;
  return (
    <div className="desk">
      <section className="panel finished">
        <div className={`stage field f${sessionFields(state.settings.currentTopic)[3]}`}><h1>{!done ? 'Nothing recorded, and that is fine' : back ? 'You are back, and that is one session done' : 'Done for today'}</h1>
        <p className="why">{done ? `${amount} practised, and you can stop here. ${best ? `${best.name} is off your plate for ${best.gap} sessions.` : 'Your next session will be here when you return.'}` : 'Every question went back to the pool.'}</p></div>
        <ul className="results">
          {items.filter((i) => i.outcome !== 'released' && i.outcome !== 'returned').map((i) => {
            const p = problemById.get(i.problemId)!, a = state.attempts.find((x) => x.itemId === i.id);
            return (
              <li key={i.id}>
                {a ? <Badge rating={a.rating} /> : <span className="badge"><Icon name="skip" /></span>}
                <div><strong>{p.name}</strong><span className="muted small">{a ? `${ratingName(a.rating)}. Comes back ${returnsLabel(memory.get(p.id)!, seq).toLowerCase()}.` : i.outcome === 'not_seen' ? 'Not seen before' : 'Skipped'}</span></div>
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
        {planning ? <PlanPicker onDone={() => setPlanning(false)} /> : <footer><button className={done ? '' : 'primary'} disabled={busy} onClick={() => send('POST', '/session/ensure', {})}>Prepare another session</button><button className="quiet" onClick={() => setPlanning(true)}>Choose number, difficulty and topics</button></footer>}
        </section>
        <Learning />
      </aside>
    </div>
  );
}
