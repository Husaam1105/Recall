const POINTS = [20, 180, 390, 706], PEAK = [66, 88, 112], WHEN = ['Solved', '5 sessions', '10 more', '20 more'], Y = 118;
const arc = (a: number, b: number, peak: number) => `M${a} ${Y}C${a + (b - a) * 0.18} ${Y - peak * 1.1} ${b - (b - a) * 0.18} ${Y - peak * 1.1} ${b} ${Y}`;

/** The idea behind Recall, for the sign-in page: each solve keeps a problem away for longer. */
export function Hops() {
  return (
    <svg className="hops" viewBox="0 0 720 150" fill="none" preserveAspectRatio="xMinYMid" role="img" aria-label="A problem you solve comes back 5 sessions later, then after 10 more, then after 20 more.">
      {PEAK.map((peak, i) => <path key={i} d={arc(POINTS[i]!, POINTS[i + 1]!, peak)} />)}
      {POINTS.map((x, i) => <g key={x}><circle cx={x} cy={Y} r="8" /><text x={i === 0 ? 9 : i === 3 ? 716 : x} y="148" textAnchor={i === 0 ? 'start' : i === 3 ? 'end' : 'middle'}>{WHEN[i]}</text></g>)}
    </svg>
  );
}
