import type { Rating } from '../../shared/types.ts';
import { useStore } from '../store.tsx';
import { Icon } from './Icon.tsx';

export const RATINGS: { value: Rating; name: string; meaning: string }[] = [
  { value: 'green', name: 'Solved it', meaning: 'On my own, and I can explain the approach and complexity' },
  { value: 'yellow', name: 'Needed help', meaning: 'Used a hint, took too long or made real mistakes' },
  { value: 'red', name: 'Not yet', meaning: 'Could not solve it without the solution' },
];
export const ratingName = (r: Rating) => RATINGS.find((x) => x.value === r)!.name;

export const Badge = ({ rating }: { rating: Rating }) => <span className={`badge ${rating}`}><Icon name={rating} /></span>;

/** Corrects a recorded rating. The original stays in the history. */
export function EditRating({ attemptId, rating, name }: { attemptId: string; rating: Rating; name: string }) {
  const { send, busy } = useStore();
  return (
    <select className={`edit-rating ${rating}`} aria-label={`Rating for ${name}`} value={rating} disabled={busy} onChange={(e) => send('PATCH', `/attempts/${attemptId}`, { rating: e.target.value })}>
      {RATINGS.map((r) => <option key={r.value} value={r.value}>{r.name}</option>)}
    </select>
  );
}
