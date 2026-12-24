import { useState } from 'react';
import type { Memory } from '../../core/replay.ts';
import { isQueued } from '../../core/select.ts';
import { LISTS, listProblems } from '../../shared/problems.ts';
import type { ListId, Problem } from '../../shared/types.ts';
import { Drawing, topicField } from '../components/Topic.tsx';
import { Icon } from '../components/Icon.tsx';
import { Badge, ratingName } from '../components/Rating.tsx';
import { links, returnsLabel, useStore } from '../store.tsx';

const STATUS = { new: 'Not started', solved: 'Solved before', green: ratingName('green'), yellow: ratingName('yellow'), red: ratingName('red'), next: 'Up next', paused: 'Paused' };
interface Row { p: Problem; m: Memory | undefined; solved: boolean; next: boolean; paused: boolean }
const PAGE = 50;
const count = (n: number) => n.toLocaleString('en-IN');

export function Library() {
  const { state, memory, send, busy } = useStore(), mine = state.settings.list;
  const [list, setList] = useState<ListId>(mine), [q, setQ] = useState(''), [difficulty, setDifficulty] = useState(''), [status, setStatus] = useState(''), [filters, setFilters] = useState(false);
  const [open, setOpen] = useState(state.settings.currentTopic);
  const states = new Map(state.problemStates.map((s) => [s.problemId, s]));
  const about = (p: Problem): Row => {
    const m = memory.get(p.id), s = states.get(p.id);
    return { p, m, solved: (s?.knowledge ?? 'never') !== 'never', next: isQueued(s?.queuedAt ?? null, m), paused: s?.paused ?? false };
  };
  const all = listProblems(list).map(about), text = q.trim().toLowerCase();
  const matches = (r: Row) => r.p.name.toLowerCase().includes(text) && (!difficulty || r.p.difficulty === difficulty) &&
    (!status || (status === 'next' ? r.next : status === 'paused' ? r.paused : (r.m?.lastRating ?? (r.solved ? 'solved' : 'new')) === status));
  const filtering = !!(text || difficulty || status), rows = filtering ? all.filter(matches) : all;
  const clear = () => { setQ(''); setDifficulty(''); setStatus(''); };
  const topics = [...new Set(all.map((r) => r.p.topic))].map((name) => {
    const inTopic = all.filter((r) => r.p.topic === name);
    return { name, rows: inTopic, done: inTopic.filter((r) => r.m || r.solved).length };
  });
  const topic = topics.find((t) => t.name === open) ?? topics[0]!;

  return (
    <>
      <h1>Library</h1>
      <p className="lead">Tick what you have solved before and it comes back for revision. Add any problem to your next session.</p>
      <div className={`filters ${filters ? 'expanded' : ''}`}>
        <input type="search" aria-label="Search problems" placeholder="Search by name" value={q} onChange={(e) => setQ(e.target.value)} />
        <button className="filters-toggle" aria-expanded={filters} onClick={() => setFilters(!filters)}><Icon name="settings" />Filters</button>
        <select aria-label="List" value={list} onChange={(e) => setList(e.target.value as ListId)}>{LISTS.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select>
        <select aria-label="Difficulty" value={difficulty} onChange={(e) => setDifficulty(e.target.value)}><option value="">Any difficulty</option>{['Easy', 'Medium', 'Hard'].map((d) => <option key={d}>{d}</option>)}</select>
        <select aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value)}><option value="">Any status</option>{Object.entries(STATUS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
      </div>
      <div className="list-bar">
        <p className="muted small" aria-live="polite">{rows.length === 1 ? '1 problem' : `${count(rows.length)} problems`}{list === mine ? '. Your sessions use this list.' : ''}</p>
        {list !== mine && <button disabled={busy} onClick={() => send('PATCH', '/settings', { list })}>Use this list for sessions</button>}
        {filtering && <button className="quiet" onClick={clear}>Clear filters</button>}
      </div>
      {filtering ? (
        rows.length ? <section className="panel"><ProblemRows key={`${list}${text}${difficulty}${status}`} rows={rows} showTopic /></section> : <p className="empty">Nothing here matches. {list !== 'all' && <button onClick={() => setList('all')}>Search everything</button>}</p>
      ) : (
        <div className="shelf">
          <nav className="topics-nav" aria-label="Topics"><ul>{topics.map((t) => (
            <li key={t.name}><button aria-current={t === topic ? 'true' : undefined} onClick={() => setOpen(t.name)}><i className={topicField(t.name)} /><span>{t.name}</span><span className="small">{count(t.done)} / {count(t.rows.length)}</span></button></li>
          ))}</ul></nav>
          <select className="topics-pick" aria-label="Topic" value={topic.name} onChange={(e) => setOpen(e.target.value)}>{topics.map((t) => <option key={t.name} value={t.name}>{t.name} ({t.done} / {t.rows.length})</option>)}</select>
          <section className="panel book">
            <header className={topicField(topic.name)}><div><h2>{topic.name}</h2><p>{count(topic.done)} of {count(topic.rows.length)} solved before or practised</p><span className="meter" aria-hidden="true"><i style={{ width: `${(topic.done / topic.rows.length) * 100}%` }} /></span></div><Drawing topic={topic.name} /></header>
            <ProblemRows key={`${list}${topic.name}`} rows={topic.rows} />
          </section>
        </div>
      )}
    </>
  );
}

function ProblemRows({ rows, showTopic = false }: { rows: Row[]; showTopic?: boolean }) {
  const { state, seq, send, busy } = useStore(), [shown, setShown] = useState(PAGE);
  const change = (p: Problem, body: object) => send('PATCH', `/problems/${p.id}`, body);
  return (
    <>
      <p className="columns muted small" aria-hidden="true"><span>Solved before</span><span>Next session</span></p>
      <ul className="library">
        {rows.slice(0, shown).map(({ p, m, solved, next, paused }) => (
          <li key={p.id}>
            {m ? <span className="tick"><Badge rating={m.lastRating} /><span className="sr">{ratingName(m.lastRating)}</span></span>
              : <label className="tick"><input type="checkbox" aria-label={`Solved before: ${p.name}`} checked={solved} disabled={busy} onChange={() => change(p, { knowledge: solved ? 'never' : 'attempted' })} /></label>}
            <div className="lib-name"><a href={links(p, state.settings.site).main.url} target="_blank" rel="noreferrer">{p.name}</a>
              <span className="muted small">{[showTopic && p.topic, !links(p, state.settings.site).free && 'Premium', paused ? 'Paused' : m && (returnsLabel(m, seq) === 'Ready' ? 'Ready to revise' : `Back ${returnsLabel(m, seq).toLowerCase()}`)].filter(Boolean).join(', ')}</span></div>
            <span className="level muted small">{p.difficulty}</span>
            {paused ? <button className="quiet" aria-label={`Resume: ${p.name}`} disabled={busy} onClick={() => change(p, { paused: false })}>Resume</button>
              : <button className={next ? 'up-next' : ''} aria-pressed={next} aria-label={`${next ? 'Added to' : 'Add to'} next session: ${p.name}`} disabled={busy} onClick={() => change(p, { queued: !next })}><Icon name={next ? 'green' : 'plus'} />{next ? 'Added' : 'Add'}</button>}
          </li>
        ))}
      </ul>
      {rows.length > shown && <button className="more" onClick={() => setShown(shown + PAGE)}>Show {Math.min(PAGE, rows.length - shown)} more</button>}
    </>
  );
}
