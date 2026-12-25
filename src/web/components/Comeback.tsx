import type { Rating } from '../../shared/types.ts';
import { Badge } from './Rating.tsx';

/** When problems return: one row each, with a dot for every session until then. The words alone say it all. */
export function Comeback({ title, rows, children }: { title: string; rows: { rating: Rating; name: string; gap: number; when: string }[]; children?: React.ReactNode }) {
  return (
    <figure className="comeback">
      <figcaption>{title}</figcaption>
      <ul>
        {rows.map((r, i) => (
          <li key={i}><Badge rating={r.rating} /><strong>{r.name}</strong><span className="sr">, </span>
            <span className="wait" aria-hidden="true">{Array.from({ length: r.gap }, (_, n) => <i key={n} />)}</span><span>{r.when}</span></li>
        ))}
      </ul>
      {children && <p>{children}</p>}
    </figure>
  );
}
