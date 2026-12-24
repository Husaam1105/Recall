import { practicePool, PROBLEMS } from '../shared/problems.ts';
import type { Memory } from '../core/replay.ts';
import type { Knowledge, ListId, ProblemState } from '../shared/types.ts';

export function parseCsv(text: string): string[][] {
  const rows: string[][] = [[]]; let cell = '', quoted = false;
  const s = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < s.length; i++) {
    const c = s[i]!;
    if (quoted) { if (c === '"') { if (s[i + 1] === '"') { cell += '"'; i++; } else quoted = false; } else cell += c; }
    else if (c === '"') quoted = true;
    else if (c === ',') { rows.at(-1)!.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && s[i + 1] === '\n') i++; rows.at(-1)!.push(cell); cell = ''; rows.push([]); }
    else cell += c;
  }
  rows.at(-1)!.push(cell);
  return rows.map((r) => r.map((x) => x.trim())).filter((r) => r.some(Boolean));
}

const STATUS: Record<string, Knowledge> = { never: 'never', 'never seen': 'never', attempted: 'attempted', solved: 'attempted', done: 'attempted', confident: 'confident' };
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** Reads rows of "problem, status". A problem can be a name, a slug or a LeetCode link. */
export function readStatuses(text: string) {
  const byName = new Map(PROBLEMS.flatMap((p) => [[norm(p.name), p.id], [norm(p.id), p.id]] as const));
  const states = new Map<string, Knowledge>(), unknown: string[] = [];
  parseCsv(text).forEach(([name = '', status = ''], i) => {
    if (i === 0 && norm(name) === 'problem') return;
    const id = byName.get(norm(/leetcode\.com\/problems\/([^/]+)/.exec(name)?.[1] ?? name)), k = STATUS[norm(status)];
    if (id && k) states.set(id, k); else unknown.push(name || `row ${i + 1}`);
  });
  return { states: [...states].map(([problemId, knowledge]) => ({ problemId, knowledge })), unknown };
}

export function writeStatuses(states: ProblemState[], memory: Map<string, Memory>, list: ListId) {
  const known = new Map(states.map((s) => [s.problemId, s.knowledge]));
  const quote = (s: string) => (/[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
  return ['problem,status,topic,difficulty,last_rating,last_attempt', ...practicePool(list, [...known.keys(), ...memory.keys()]).map((p) => {
    const m = memory.get(p.id);
    return [p.name, m && (known.get(p.id) ?? 'never') === 'never' ? 'attempted' : known.get(p.id) ?? 'never', p.topic, p.difficulty, m?.lastRating ?? '', m ? new Date(m.lastAt).toISOString() : ''].map(quote).join(',');
  })].join('\n') + '\n';
}
