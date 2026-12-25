import { useEffect, useRef, useState } from 'react';
import { applyAttempt } from '../../core/replay.ts';
import { isStuck } from '../../core/topics.ts';
import type { Attempt, Problem, Rating, SessionItem } from '../../shared/types.ts';
import { useStore } from '../store.tsx';
import { Icon } from './Icon.tsx';
import { RATINGS } from './Rating.tsx';

const SNAGS = ['Spotting the pattern', 'Turning the idea into code', 'Edge cases', 'Time or space complexity'];
export const backIn = (gap: number) => (gap <= 1 ? 'next session' : `in ${gap} sessions`);

/** How many sessions each answer would keep this problem away, by the same rules the server uses, and that in words. */
export function useGaps(item: SessionItem) {
  const { memory, session, offset } = useStore();
  const after = (rating: Rating) => applyAttempt(memory.get(item.problemId), { problemId: item.problemId, rating, mode: session!.mode, sessionSeq: session!.seq, createdAt: Date.now() } as Attempt, offset);
  return RATINGS.map((r) => { const m = after(r.value); return { rating: r.value, name: r.name, gap: m.interval, when: isStuck(m) ? 'after a similar problem' : backIn(m.interval) }; });
}

/** One short look back: how it went, what got in the way, and a note. Nothing is saved until Save. */
export function Review({ problem, gaps, rating, onRating, onSave, onBack }: {
  problem: Problem; gaps: { rating: Rating; when: string }[]; rating: Rating | null; onRating: (r: Rating) => void; onSave: (note: string) => void; onBack: () => void;
}) {
  const { busy } = useStore(), [snags, setSnags] = useState<string[]>([]), [note, setNote] = useState(''), heading = useRef<HTMLHeadingElement>(null);
  const choose = useRef(onRating); choose.current = onRating;
  useEffect(() => {
    heading.current?.focus({ preventScroll: true }); scrollTo(0, 0);
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.repeat || (e.target as HTMLElement).closest('textarea, select, input:not([type="radio"])')) return;
      const r = RATINGS[Number(e.key) - 1];
      if (r) choose.current(r.value);
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, []);
  const stuck = rating !== null && rating !== 'green';
  const text = [stuck && snags.length ? `Got in the way: ${snags.map((s) => s.toLowerCase()).join(', ')}.` : '', note.trim()].filter(Boolean).join('\n');
  return (
    <form className="review" onSubmit={(e) => { e.preventDefault(); if (rating) onSave(text); }}>
      <h2 id="rate" ref={heading} tabIndex={-1}>How did it go?</h2>
      <div className="ratings" role="radiogroup" aria-labelledby="rate">
        {RATINGS.map((r, n) => (
          <label key={r.value} className={`rate ${r.value}`}>
            <input type="radio" name="rating" aria-label={r.name} aria-describedby={`means-${r.value}`} checked={rating === r.value} onChange={() => onRating(r.value)} />
            <Icon name={r.value} /><strong>{r.name}</strong><span id={`means-${r.value}`}>{r.meaning}<b>Back {gaps[n]!.when}</b></span>
          </label>
        ))}
      </div>
      {stuck && (
        <div className="snags">
          <h3 id="snags">What got in the way?</h3>
          <div className="choices" role="group" aria-labelledby="snags">{SNAGS.map((s) => <button key={s} type="button" aria-pressed={snags.includes(s)} onClick={() => setSnags((x) => (x.includes(s) ? x.filter((y) => y !== s) : [...x, s]))}>{s}</button>)}</div>
        </div>
      )}
      {rating && <div className="note"><label htmlFor="review-note">Note for next time (optional)</label><textarea id="review-note" rows={2} maxLength={3800} value={note} placeholder="The key insight, a bug, or a case you forgot" onChange={(e) => setNote(e.target.value)} /></div>}
      <div className="open">
        <button className="primary big" disabled={!rating || busy}>Save</button>
        {stuck && problem.video && <a className="button" href={problem.video} target="_blank" rel="noreferrer">Watch explanation<Icon name="out" /></a>}
        <button type="button" className="quiet" onClick={onBack}>Not done yet</button>
      </div>
    </form>
  );
}
