import type { Rating } from '../../shared/types.ts';

const POINTS = [20, 180, 390, 706], GAPS = [5, 10, 20], PEAK = [66, 88, 112], Y = 118;
const levelOf = (interval: number) => (interval >= 20 ? 3 : interval >= 10 ? 2 : interval >= 5 ? 1 : 0);
const arc = (a: number, b: number, peak: number) => `M${a} ${Y}C${a + (b - a) * 0.18} ${Y - peak * 1.1} ${b - (b - a) * 0.18} ${Y - peak * 1.1} ${b} ${Y}`;
/** Sessions a problem can stay away if it is solved this time. */
export const nextGap = (interval: number) => GAPS[levelOf(interval)] ?? 20;

/** How far a problem has travelled: each solve on your own sends it further before it returns. The caption says the same in words. */
export function Hops({ interval }: { interval: number }) {
  const level = Math.min(2, levelOf(interval));
  return (
    <svg className="hops" viewBox="0 0 720 150" fill="none" preserveAspectRatio="xMinYMid" aria-hidden="true">
      {GAPS.map((g, i) => (
        <g key={g} className={i < level ? 'hop done' : i === level ? 'hop next' : 'hop'}>
          <path pathLength={1} d={arc(POINTS[i]!, POINTS[i + 1]!, PEAK[i]!)} /><circle cx={POINTS[i + 1]} cy={Y} r="5" />
        </g>
      ))}
      <circle className="here" cx={POINTS[level]} cy={Y} r="11" /><text className="now" x={POINTS[level]} y="148" textAnchor="middle">Now</text>
    </svg>
  );
}

/** Where rated problems land, each in the colour of its rating. The words nearby give the same facts. */
export function Returns({ items }: { items: { gap: number; rating: Rating }[] }) {
  const x = (n: number) => 20 + (660 * Math.log(1 + n)) / Math.log(21);
  return (
    <svg className="hops" viewBox="0 0 720 150" fill="none" preserveAspectRatio="xMinYMid" aria-hidden="true">
      {[...new Map(items.map((i) => [i.gap, i])).values()].sort((a, b) => b.gap - a.gap).map(({ gap: n, rating }) => (
        <g key={n} className={`hop done ${rating}`}><path pathLength={1} d={arc(20, x(n), 44 + 68 * (x(n) / 700))} /><circle cx={x(n)} cy={Y} r="8" />
          <text x={x(n)} y="148" textAnchor="middle">{items.length === 1 && <tspan className="unit">Back in </tspan>}{n === 1 ? (items.length === 1 ? '1' : 'Next') : n}<tspan className="unit">{n === 1 ? ' session' : ' sessions'}</tspan></text></g>
      ))}
      <circle className="here" cx="20" cy={Y} r="11" /><text className="now" x="20" y="148" textAnchor="middle">Now</text>
    </svg>
  );
}
