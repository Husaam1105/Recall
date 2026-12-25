import type { Memory } from './replay.ts';

/** Only the newest problems of a topic count, so it stops being weak soon after it improves. */
const RECENT = 8;
const WEAK = 0.3;
const COST = { red: 1, yellow: 0.5, green: 0 } as const;

/** Two reds in a row, or three yellows, and a problem is not simply asked again: another one from its topic comes first. */
export const isStuck = (m: Memory | undefined) => !!m && m.trouble >= (m.lastRating === 'red' ? 5 : 6);

/** Topics the latest ratings say need work, weakest first. One bad day with one problem is not enough. */
export function weakTopics(rated: Iterable<{ topic: string; m: Memory }>): string[] {
  const topics = new Map<string, Memory[]>();
  for (const { topic, m } of rated) topics.set(topic, [...(topics.get(topic) ?? []), m]);
  return [...topics].flatMap(([topic, all]) => {
    const recent = all.sort((a, b) => b.lastAt - a.lastAt).slice(0, RECENT);
    // The extra 2 stops a topic with few ratings from looking worse than one with many.
    const score = recent.reduce((n, m) => n + COST[m.lastRating], 0) / (recent.length + 2);
    return recent.length >= 2 && score >= WEAK ? [{ topic, score }] : [];
  }).sort((a, b) => b.score - a.score || a.topic.localeCompare(b.topic)).map((t) => t.topic);
}
