import { useState } from 'react';
import { LISTS, listProblems, PATTERNS as ALL, patternOf } from '../../shared/problems.ts';
import type { Knowledge, ListId } from '../../shared/types.ts';
import { useStore } from '../store.tsx';

const OPTIONS: [Knowledge, string][] = [['never', 'Never seen'], ['attempted', 'Attempted'], ['confident', 'Confident']];

type Path = 'fresh' | 'partway' | 'revise';
const PATHS: [Path, string, string][] = [
  ['fresh', 'Starting fresh', 'New to most of these. Begin with Arrays & Hashing and build up.'],
  ['partway', 'Partway through', 'Keep learning a topic while earlier ones come back for revision.'],
  ['revise', 'Revising', 'Been through most of it before. Old problems only, nothing new.'],
];

export function Onboarding() {
  const { state, send, busy } = useStore();
  const [path, setPath] = useState<Path | null>(null), [topic, setTopic] = useState('');
  const [list, setList] = useState<ListId>('neetcode150');
  const PATTERNS = ALL.filter((t) => listProblems(list).some((p) => patternOf(p) === t));
  const current = path === 'fresh' ? PATTERNS[0]! : path === 'partway' ? topic : '';
  const [known, setKnown] = useState<Record<string, Knowledge>>({});
  const inTopic = (t: string) => listProblems(list).filter((p) => patternOf(p) === t);
  const count = (t: string) => inTopic(t).filter((p) => (known[p.id] ?? 'never') !== 'never').length;
  const setTopics = (topics: string[], k: Knowledge) => setKnown((s) => ({ ...s, ...Object.fromEntries(topics.flatMap(inTopic).map((p) => [p.id, k])) }));
  const earlier = path === 'revise' ? PATTERNS : PATTERNS.slice(0, Math.max(0, PATTERNS.indexOf(current)));
  const ready = path === 'fresh' || (path === 'partway' && topic !== '') || (path === 'revise' && Object.values(known).some((k) => k !== 'never'));
  const start = () => send('POST', '/onboarding', { currentTopic: current, list, states: path === 'fresh' ? [] : Object.entries(known).map(([problemId, knowledge]) => ({ problemId, knowledge })) });
  const total = Object.values(known).filter((k) => k !== 'never').length;

  return (
    <main className="page setup">
      <h1>Hi {state.account.username}, where are you with DSA?</h1>
      <p className="lead">Recall gives you up to three problems at a time and brings each one back before you forget it. You can change this answer later.</p>
      <div className="paths" role="radiogroup" aria-label="Where are you with DSA?">
        {PATHS.map(([v, name, text], n) => (
          <label key={v} className={`path field f${n + 1}`}><input type="radio" name="path" checked={path === v} onChange={() => setPath(v)} /><span><strong>{name}</strong><span className="muted">{text}</span></span></label>
        ))}
      </div>
      {path && <section className="panel">
        <h2><label htmlFor="list">Which problems?</label></h2>
        <select id="list" value={list} onChange={(e) => { setList(e.target.value as ListId); setKnown({}); setTopic(''); }}>{LISTS.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select>
        <p className="muted">{listProblems(list).length.toLocaleString('en-IN')} problems. {LISTS.find((l) => l.id === list)!.about}</p>
      </section>}
      {path === 'partway' && <section className="panel">
        <h2><label htmlFor="topic">What are you learning now?</label></h2>
        <select id="topic" value={topic} onChange={(e) => setTopic(e.target.value)}><option value="" disabled>Choose a topic</option>{PATTERNS.map((t) => <option key={t}>{t}</option>)}</select>
      </section>}
      {(path === 'partway' || path === 'revise') && <section className="panel">
        <h2>Which topics have you studied before?</h2>
        <p className="muted">These count as attempted, not mastered. Recall will check a few at a time.</p>
        {earlier.length > 0 && <button onClick={() => setTopics(earlier, 'attempted')}>{path === 'revise' ? 'Select all topics' : `Select everything before ${current}`}</button>}
        <ul className="topics">
          {PATTERNS.map((t) => {
            const n = count(t), all = inTopic(t).length;
            return (
              <li key={t}>
                <label className="check"><input type="checkbox" checked={n > 0} ref={(el) => { if (el) el.indeterminate = n > 0 && n < all; }} onChange={() => setTopics([t], n ? 'never' : 'attempted')} /><span>{t}</span><span className="muted small">{n ? `${n} of ${all}` : all}</span></label>
                <details>
                  <summary>Adjust problems<span className="sr"> in {t}</span></summary>
                  {inTopic(t).slice(0, 150).map((p) => (
                    <label key={p.id} className="adjust"><span>{p.name}</span>
                      <select value={known[p.id] ?? 'never'} onChange={(e) => setKnown((s) => ({ ...s, [p.id]: e.target.value as Knowledge }))}>{OPTIONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
                    </label>
                  ))}
                </details>
              </li>
            );
          })}
        </ul>
      </section>}
      {path && <div className="setup-end">
        <button className="primary" disabled={busy || !ready} onClick={start}>Start first session</button>
        <span className="muted small">{ready ? (path !== 'fresh' && total ? `${total} problems marked` : '') : path === 'partway' ? 'Choose a topic to continue' : 'Tick at least one topic to continue'}</span>
      </div>}
    </main>
  );
}
