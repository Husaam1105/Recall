import { useEffect, useRef, type ReactNode } from 'react';
import { Icon } from './Icon.tsx';

/** Actions people need rarely. Closes on a choice, a click elsewhere or Escape. */
export function Menu({ label, children }: { label: string; children: ReactNode }) {
  const ref = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const click = (e: Event) => { if (!ref.current?.querySelector('summary')!.contains(e.target as Node)) ref.current!.open = false; };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape' && ref.current?.open) { ref.current.open = false; ref.current.querySelector('summary')!.focus(); } };
    addEventListener('click', click); addEventListener('keydown', key);
    return () => { removeEventListener('click', click); removeEventListener('keydown', key); };
  }, []);
  return <details className="menu" ref={ref}><summary aria-label={label} title={label}><Icon name="more" /></summary><div>{children}</div></details>;
}
