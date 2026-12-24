import type { ReactNode } from 'react';
import { listProblems, patternOf, PATTERNS } from '../../shared/problems.ts';
import { useStore } from '../store.tsx';

const c = (x: number, y: number, r = 7, on = false) => <circle key={`c${x},${y}`} cx={x} cy={y} r={r} className={on ? 'on' : undefined} />;
const b = (x: number, y: number, w: number, h: number, on = false) => <rect key={`b${x},${y}`} x={x} y={y} width={w} height={h} rx={Math.min(5, h / 2)} className={on ? 'on' : undefined} />;
const l = (d: string) => <path key={d} d={d} className="line" />;
const row = (y: number, n: number, on: number[], s = 15, gap = 3) => Array.from({ length: n }, (_, i) => b(48 - (n * (s + gap) - gap) / 2 + i * (s + gap), y, s, s, on.includes(i)));

/** One small drawing per topic, showing the shape of the idea. */
const DRAWINGS: [RegExp, ReactNode][] = [
  [/two pointers/i, [...row(20, 5, [0, 4]), l('M14 56V44m-5 5 5-5 5 5M82 56V44m-5 5 5-5 5 5')]],
  [/sliding/i, [...row(29, 5, [1, 2, 3]), l('M27 20H69a5 5 0 0 1 5 5V47a5 5 0 0 1-5 5H27a5 5 0 0 1-5-5V25a5 5 0 0 1 5-5Z')]],
  [/stack|queue(?! ?\/)(?<!priority queue)/i, [b(24, 54, 48, 12), b(24, 38, 48, 12), b(24, 22, 48, 12), b(24, 4, 48, 12, true)]],
  [/binary search(?! tree)/i, [b(6, 12, 84, 12), b(48, 30, 42, 12), b(48, 48, 21, 12, true)]],
  [/linked/i, [l('M22 36h16m-5-5 5 5-5 5M58 36h16m-5-5 5 5-5 5'), c(14, 36, 9, true), c(48, 36, 9), c(82, 36, 9)]],
  [/heap|priority/i, [l('M48 16 24 42M48 16l24 26M24 42 12 60M24 42l12 18'), c(48, 14, 12, true), c(24, 40, 9), c(72, 40, 9), c(12, 60, 6), c(36, 60, 6)]],
  [/trie/i, [l('M48 12 20 34M48 12v22M48 12l28 22M20 34v24M48 34v24'), c(48, 12), c(20, 35, 7, true), c(48, 35), c(76, 35), c(20, 59, 7, true), c(48, 59)]],
  [/tree|bst/i, [l('M48 13 24 36M48 13l24 23M24 36 12 59M24 36l12 23M72 36 60 59M72 36l12 23'), c(48, 13, 8, true), c(24, 36), c(72, 36), c(12, 59, 6), c(36, 59, 6), c(60, 59, 6), c(84, 59, 6)]],
  [/graph/i, [l('M18 20 50 12 80 30 64 60 28 56ZM50 12 28 56M18 20l62 10'), c(18, 20), c(50, 12, 8, true), c(80, 30), c(64, 60), c(28, 56)]],
  [/backtrack|recursion/i, [l('M12 60V36h24V14h24M36 36h24v24M60 14h24'), c(12, 60, 6), c(36, 36, 6), c(60, 60, 6), c(84, 14, 8, true)]],
  [/dynamic/i, [b(10, 52, 17, 14), b(30, 38, 17, 28), b(50, 24, 17, 42), b(70, 8, 17, 58, true)]],
  [/greedy/i, [b(10, 40, 17, 26), b(30, 8, 17, 58, true), b(50, 28, 17, 38), b(70, 48, 17, 18)]],
  [/interval/i, [b(8, 10, 44, 12), b(36, 30, 50, 12, true), b(18, 50, 34, 12)]],
  [/math|geometry/i, [c(34, 38, 24), l('M46 60 68 12l22 48Z')]],
  [/bit/i, [...row(16, 5, [0, 2, 3]), ...row(40, 5, [1, 2])]],
];
export const Drawing = ({ topic }: { topic: string }) => (
  <svg className="drawing" viewBox="0 0 96 72" fill="none" aria-hidden="true">{DRAWINGS.find(([r]) => r.test(topic))?.[1] ?? [...row(29, 5, [1])]}</svg>
);
/** Each topic keeps one of the five soft colours everywhere. */
export const topicField = (topic: string) => `field f${(Math.max(0, PATTERNS.indexOf(topic)) % 5) + 1}`;

/** Colours for the problems in a session and its finish, never the one the current topic uses. */
export const sessionFields = (topic: string) => [1, 2, 3, 4, 5].filter((n) => !topicField(topic).endsWith(String(n)) || !topic);

/** What the person is learning now, and what comes after it. */
export function Learning() {
  const { state, send, busy } = useStore(), { currentTopic: topic, list } = state.settings;
  if (!topic) return null;
  const touched = new Set([...state.attempts.map((a) => a.problemId), ...state.problemStates.filter((s) => s.knowledge !== 'never').map((s) => s.problemId)]);
  const all = listProblems(list), inTopic = all.filter((p) => patternOf(p) === topic), started = inTopic.filter((p) => touched.has(p.id)).length;
  const unfinished = (t: string) => all.some((p) => patternOf(p) === t && !(list === 'all' && p.premium) && !touched.has(p.id));
  const next = unfinished(topic) ? null : [...PATTERNS.slice(PATTERNS.indexOf(topic) + 1), ...PATTERNS].find(unfinished);
  return (
    <section className={`learning ${topicField(topic)}`}>
      <Drawing topic={topic} />
      <h2>Learning {topic}</h2>
      {next === null ? <p>{started} of {inTopic.length} started</p> : <><p>You have started every problem here.{next && ` ${next} comes next.`}</p>{next && <button className="primary" disabled={busy} onClick={() => send('PATCH', '/settings', { currentTopic: next })}>Learn {next} next</button>}</>}
      <span className="meter" aria-hidden="true"><i style={{ width: `${inTopic.length ? (started / inTopic.length) * 100 : 0}%` }} /></span>
    </section>
  );
}
