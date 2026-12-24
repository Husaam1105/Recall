import type { Rating } from '../../shared/types.ts';
import { useStore } from '../store.tsx';

export const RATINGS: { value: Rating; name: string; meaning: string }[] = [
  { value: 'green', name: 'Green', meaning: 'Solved on my own, and I can explain the approach and complexity' },
  { value: 'yellow', name: 'Yellow', meaning: 'Used a hint, took too long or made real mistakes' },
  { value: 'red', name: 'Red', meaning: 'Could not solve it without the solution' },
];
export const ratingName = (r: Rating) => RATINGS.find((x) => x.value === r)!.name;

export const Mark = ({ rating }: { rating: Rating }) => <span className={`mark ${rating}`}><span className="dot" />{ratingName(rating)}</span>;

/** Corrects a recorded rating. The original stays in the history. */
export function EditRating({ attemptId, rating, name }: { attemptId: string; rating: Rating; name: string }) {
  const { send, busy } = useStore();
  return (
    <span className={`edit-rating ${rating}`}><span className="dot" /><select aria-label={`Rating for ${name}`} value={rating} disabled={busy} onChange={(e) => send('PATCH', `/attempts/${attemptId}`, { rating: e.target.value })}>
      {RATINGS.map((r) => <option key={r.value} value={r.value}>{r.name}</option>)}
    </select></span>
  );
}
