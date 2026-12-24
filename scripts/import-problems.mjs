// Rebuilds src/shared/catalogue.json from public pages. Names, difficulty, topics and links only: no statements or solutions.
//   LeetCode: every problem.  NeetCode: Blind 75, 150, 250, topics, videos.
//   takeuforward: Striver's A2Z sheet.  GeeksforGeeks: problems it tags with at least two big tech companies.
import { readFile, writeFile } from 'node:fs/promises';
const OUT = new URL('../src/shared/catalogue.json', import.meta.url);
const BIG_TECH = ['Amazon', 'Google', 'Microsoft', 'Facebook', 'Apple'];
const DIFFICULTY = ['Easy', 'Medium', 'Hard'];

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function get(url, options, as = 'text') {
  for (let i = 0; ; i++) {
    try { const r = await fetch(url, options); if (!r.ok) throw new Error(`HTTP ${r.status}`); return await r[as](); }
    catch (e) { if (i === 4 || /HTTP 4(?!29)/.test(e.message)) throw new Error(`${url}: ${e.message}`); await wait(1000 * 2 ** i); }
  }
}
/** Runs a few requests at a time, so no site is hammered. */
async function pages(numbers, f) { const queue = [...numbers], out = []; await Promise.all([1, 2, 3].map(async () => { while (queue.length) out.push(...await f(queue.shift())); })); return out; }

async function leetcode() {
  const query = 'query q($skip:Int){list:questionList(categorySlug:"",limit:100,skip:$skip,filters:{}){total:totalNum data{title titleSlug difficulty isPaidOnly acRate categoryTitle topicTags{slug}}}}';
  const page = async (skip) => (await get('https://leetcode.com/graphql', { method: 'POST', headers: { 'content-type': 'application/json', referer: 'https://leetcode.com/problemset/' }, body: JSON.stringify({ query, variables: { skip } }) }, 'json')).data.list;
  const first = await page(0);
  const rest = await pages(Array.from({ length: Math.ceil(first.total / 100) - 1 }, (_, i) => (i + 1) * 100), async (s) => (await page(s)).data);
  const all = new Map([...first.data, ...rest].map((p) => [p.titleSlug, p]));
  if (all.size !== first.total) throw new Error(`LeetCode lists ${first.total} problems but ${all.size} arrived`);
  return all;
}

async function neetcode() {
  const base = 'https://neetcode.io/', main = (await get(base + 'practice/practice/neetcode150')).match(/src="(main\.[^"]+\.js)"/)?.[1];
  if (!main) throw new Error('Could not find the NeetCode site bundle');
  const str = (o, k) => { const m = o.match(new RegExp(`(?:^|,|\\{)${k}:("(?:[^"\\\\]|\\\\.)*")`)); return m ? JSON.parse(m[1]) : undefined; };
  const out = new Map();
  for (const [o] of (await get(base + main)).matchAll(/\{problem:"[^{}]*\}/g)) {
    const slug = str(o, 'link')?.replace(/\/$/, '');
    if (!slug || out.has(slug)) continue;
    out.set(slug, { slug, name: str(o, 'problem'), topic: str(o, 'pattern'), nc: str(o, 'ncLink')?.replace(/\/$/, ''), video: str(o, 'video'), in: ['blind75', 'neetcode150', 'neetcode250'].filter((l) => o.includes(l + ':!0')) });
  }
  return out;
}

async function striver() {
  const html = await get('https://takeuforward.org/dsa/strivers-a2z-sheet-learn-dsa-a-to-z', { headers: { 'user-agent': 'Mozilla/5.0' } });
  const text = [...html.matchAll(/self\.__next_f\.push\(\[1,("(?:[^"\\]|\\.)*")\]\)/g)].map((m) => JSON.parse(m[1])).join('');
  const array = (key) => {
    const from = text.indexOf(`"${key}":[`, text.indexOf('"sheet_syllabus"')) + key.length + 3;
    let depth = 0, quoted = false;
    for (let i = from; i < text.length; i++) {
      const c = text[i];
      if (quoted) { if (c === '\\') i++; else if (c === '"') quoted = false; } else if (c === '"') quoted = true; else if (c === '[') depth++; else if (c === ']' && !--depth) return JSON.parse(text.slice(from, i + 1));
    }
    throw new Error('Could not read the Striver sheet');
  };
  const fields = array('fields'), rows = array('rows').map((r) => Object.fromEntries(fields[r[0]].map((f, i) => [f, r[i + 1]])));
  const inner = new Set(rows.flatMap((r) => (r.type === 'category' ? r.children : []))), out = [];
  const walk = (i, chapter) => { const r = rows[i]; if (r.type === 'category') r.children.forEach((c) => walk(c, chapter ?? r.label.trim())); else if (r.type === 'item' && r.layoutType === 'practice') out.push({ ...r, chapter }); };
  rows.forEach((r, i) => { if (r.type === 'category' && !inner.has(i)) walk(i); });
  return out.filter((r) => r.chapter !== 'Beginner Problems'); // Star patterns, digit sums and other first-programs are not interview questions.
}

async function geeks() {
  const api = (company, page) => get(`https://practiceapi.geeksforgeeks.org/api/vr/problems/?pageMode=explore&page=${page}&sortBy=submissions&company=${company}`, undefined, 'json');
  const all = new Map();
  for (const company of BIG_TECH) {
    const first = await api(company, 1), last = Math.ceil(first.total / first.count);
    for (const p of [...first.results, ...await pages(Array.from({ length: last - 1 }, (_, i) => i + 2), async (n) => (await api(company, n)).results)]) all.set(p.slug, p);
  }
  return [...all.values()].filter((p) => p.problem_type === 1 && p.tags.company_tags.filter((c) => BIG_TECH.includes(c)).length >= 2).sort((a, b) => b.all_submissions - a.all_submissions);
}

const DP = 'Dynamic Programming';
// First match wins, so the most telling tag decides.
const RULES = [
  [/^trie$/, 'Tries'], [/shortest-path|spanning-tree|eulerian|connected-component|biconnected|bellman|dijkstra/, 'Advanced Graphs'], [/graph|union-find|disjoint|topological/, 'Graphs'],
  [/dynamic-programming|^dp$/, DP], [/backtracking/, 'Backtracking'], [/tree|^bst$/, 'Trees'], [/linked-list/, 'Linked List'], [/sliding-window/, 'Sliding Window'], [/heap|priority/, 'Heap / Priority Queue'],
  [/stack|queue/, 'Stack'], [/binary-search/, 'Binary Search'], [/two-pointer/, 'Two Pointers'], [/greedy/, 'Greedy'], [/bit/, 'Bit Manipulation'], [/recursion/, 'Backtracking'], [/interval/, 'Intervals'],
  [/^(math.*|geometry|number-theory|combinatorics|game-theory|probability.*|prime.*|sieve|matrix)$/, 'Math & Geometry'],
];
const topicFrom = (tags) => { const slugs = tags.map((t) => t.toLowerCase().replace(/[^a-z0-9]+/g, '-')); for (const [rule, topic] of RULES) if (slugs.some((s) => rule.test(s))) return topic; return 'Arrays & Hashing'; };
const CHAPTER = { 'Binary Search': 'Binary Search', Recursion: 'Backtracking', 'Linked-List': 'Linked List', 'Bit Manipulation': 'Bit Manipulation', 'Greedy Algorithms': 'Greedy', 'Sliding Window / 2 Pointer': 'Sliding Window', 'Stack / Queues': 'Stack', 'Binary Trees': 'Trees', 'Binary Search Trees': 'Trees', Heaps: 'Heap / Priority Queue', Graphs: 'Graphs', 'Dynamic Programming': DP, Tries: 'Tries', Maths: 'Math & Geometry' };

const [lc, nc, tuf, gfg] = await Promise.all([leetcode(), neetcode(), striver(), geeks()]);
const norm = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
const problems = new Map(), byName = new Map();
const add = (p) => { problems.set(p.id, p); if (!byName.has(norm(p.name))) byName.set(norm(p.name), p.id); return p.id; };
const addLeetcode = (q) => {
  const n = nc.get(q.titleSlug);
  add({ id: q.titleSlug, name: n?.name ?? q.title, topic: q.categoryTitle !== 'Algorithms' ? q.categoryTitle : n?.topic && n.topic !== 'JavaScript' ? n.topic.replace(/^[12]-D (?=Dynamic)/, '') : topicFrom(q.topicTags.map((t) => t.slug)), difficulty: q.difficulty, premium: q.isPaidOnly, nc: n?.nc, video: n?.video });
};
const lists = { blind75: [], neetcode150: [], neetcode250: [], striver: [], bigtech: [] };
for (const n of nc.values()) if (n.in.length) { const q = lc.get(n.slug); if (!q || !n.nc) throw new Error(`Incomplete NeetCode entry ${n.slug}`); addLeetcode(q); n.in.forEach((l) => lists[l].push(n.slug)); }
// The rest of LeetCode: easy to hard, then the ones people most often get accepted first.
for (const q of [...lc.values()].filter((q) => !problems.has(q.titleSlug)).sort((a, b) => DIFFICULTY.indexOf(a.difficulty) - DIFFICULTY.indexOf(b.difficulty) || b.acRate - a.acRate)) addLeetcode(q);
const put = (list, id) => { if (!lists[list].includes(id)) lists[list].push(id); };
for (const r of tuf) {
  const slug = /problems\/([a-z0-9-]+)/.exec(r.leetcode_link ?? '')?.[1], known = lc.has(slug) ? slug : byName.get(norm(r.label));
  const video = /(?:youtu\.be\/|v=)([\w-]{11})/.exec(r.yt_video ?? '')?.[1];
  if (known) { problems.get(known).video ??= video; put('striver', known); continue; }
  put('striver', add({ id: `tuf-${r.slug.toLowerCase().replace(/[^a-z0-9-]/g, '')}`, name: r.label.trim(), topic: CHAPTER[r.chapter] ?? 'Arrays & Hashing', difficulty: { basic: 'Easy', core: 'Medium', pro: 'Hard' }[r.difficulty], premium: false, tuf: r.slug, video }));
}
for (const p of gfg) {
  const known = byName.get(norm(p.problem_name)), slug = /problems\/([^/]+)\/1/.exec(p.problem_url)?.[1];
  if (known) { if (known.startsWith('tuf-')) problems.get(known).gfg ??= slug; put('bigtech', known); continue; }
  if (slug) put('bigtech', add({ id: `gfg-${slug.toLowerCase()}`, name: p.problem_name.trim(), topic: topicFrom(p.tags.topic_tags), difficulty: { School: 'Easy', Basic: 'Easy' }[p.difficulty] ?? p.difficulty, premium: false, gfg: slug }));
}

for (const [l, n] of [['blind75', 75], ['neetcode150', 150], ['neetcode250', 250]]) if (lists[l].length !== n) throw new Error(`Expected ${n} in ${l}, found ${lists[l].length}`);
if (lists.striver.length < 300 || lists.bigtech.length < 100) throw new Error(`Suspiciously short lists: Striver ${lists.striver.length}, big tech ${lists.bigtech.length}`);
for (const p of problems.values()) if (!p.name || !DIFFICULTY.includes(p.difficulty) || !/^[a-z0-9_-]+$/.test(p.id)) throw new Error(`Incomplete entry: ${JSON.stringify(p)}`);
// People's history points at these ids, so none may ever disappear.
const before = await readFile(OUT, 'utf8').then((t) => JSON.parse(t).problems.map((p) => p[0]), () => []), lost = before.filter((id) => !problems.has(id));
if (lost.length) throw new Error(`These problems would disappear: ${lost.join(', ')}`);

const topics = [...new Set([...problems.values()].map((p) => p.topic))];
const row = (p) => { const r = [p.id, p.name, topics.indexOf(p.topic), DIFFICULTY.indexOf(p.difficulty), p.premium ? 1 : 0, p.nc ?? 0, p.video ?? 0, p.tuf ?? 0, p.gfg ?? 0]; while (r.at(-1) === 0 && r.length > 4) r.pop(); return r; };
await writeFile(OUT, `{"topics":${JSON.stringify(topics)},\n"lists":${JSON.stringify(lists)},\n"problems":[\n${[...problems.values()].map((p) => JSON.stringify(row(p))).join(',\n')}\n]}\n`);
const other = [...problems.keys()].filter((id) => /^(tuf|gfg)-/.test(id)).length;
console.log(`${problems.size} problems: ${lc.size} on LeetCode, ${other} from elsewhere. ${Object.entries(lists).map(([l, ids]) => `${l} ${ids.length}`).join(', ')}`);
