import data from './catalogue.json';
import type { ListId, Problem } from './types.ts';

type Row = [id: string, name: string, topic: number, difficulty: number, premium?: number, neetcode?: string | 0, video?: string | 0, takeuforward?: string | 0, geeksforgeeks?: string | 0];
const DIFFICULTY = ['Easy', 'Medium', 'Hard'] as const;
/** Every problem Recall knows, in learning order: NeetCode 250 first, then easy to hard. */
export const PROBLEMS: Problem[] = (data.problems as unknown as Row[]).map(([id, name, topic, difficulty, premium, nc, video, tuf, gfg], order) => ({
  id, name, topic: data.topics[topic]!, difficulty: DIFFICULTY[difficulty]!, order, premium: !!premium,
  leetcode: tuf || gfg ? null : `https://leetcode.com/problems/${id}/`,
  neetcode: nc ? `https://neetcode.io/problems/${nc}/question` : null,
  takeuforward: tuf ? `https://takeuforward.org/practice/dsa/${encodeURIComponent(tuf)}` : null,
  geeksforgeeks: gfg ? `https://www.geeksforgeeks.org/problems/${gfg}/1` : null,
  video: video ? `https://www.youtube.com/watch?v=${video}` : null,
}));
export const problemById = new Map(PROBLEMS.map((p) => [p.id, p]));

export const DP = 'Dynamic Programming';
export const patternOf = (p: Problem) => p.topic;
/** The topics you can learn, in NeetCode's order. LeetCode's database, shell and similar questions are searchable but are not a topic. */
export const PATTERNS = [...new Set(data.lists.neetcode150.map((id) => patternOf(problemById.get(id)!)))];

export const LISTS: { id: ListId; name: string; about: string }[] = [
  { id: 'blind75', name: 'Blind 75', about: 'The shortest list. Good when an interview is close.' },
  { id: 'neetcode150', name: 'NeetCode 150', about: 'The usual choice. Covers every core pattern.' },
  { id: 'neetcode250', name: 'NeetCode 250', about: 'NeetCode 150 plus more practice in each pattern.' },
  { id: 'striver', name: "Striver's A2Z", about: 'Longer and more gradual, with classics that LeetCode does not have.' },
  { id: 'bigtech', name: 'Big tech on GeeksforGeeks', about: 'Tagged there with at least two of Amazon, Google, Microsoft, Facebook and Apple.' },
  { id: 'all', name: 'Everything', about: 'All of LeetCode and every list above. New problems run from easy to hard.' },
];
const members = new Map<ListId, Problem[]>();
/** A list's problems in its own order. */
export function listProblems(list: ListId): Problem[] {
  let found = members.get(list);
  if (!found) members.set(list, found = list === 'all' ? PROBLEMS : data.lists[list].map((id) => problemById.get(id)!));
  return found;
}
/** What a session may choose from: the list, plus anything the person already has a history with. */
export function practicePool(list: ListId, touched: Iterable<string>): Problem[] {
  const pool = new Map<string, Problem>();
  listProblems(list).forEach((p, order) => { if (list !== 'all' || (!p.premium && PATTERNS.includes(p.topic))) pool.set(p.id, { ...p, order }); });
  for (const id of touched) { const p = problemById.get(id); if (p && !pool.has(id)) pool.set(id, { ...p, order: p.order + PROBLEMS.length }); }
  return [...pool.values()];
}
