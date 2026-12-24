import { useEffect, useId, useRef, useState } from 'react';
import { useStore } from '../store.tsx';

/** Saves when you leave the field, and when it disappears with unsaved text. */
export function Note({ attemptId, note, label = 'Note (optional)' }: { attemptId: string; note: string; label?: string }) {
  const { send } = useStore();
  const id = useId(), [text, setText] = useState(note), [saved, setSaved] = useState(false);
  const latest = useRef({ text, stored: note });
  latest.current.text = text;
  const save = async () => {
    const l = latest.current;
    if (l.text === l.stored) return;
    const value = l.text, previous = l.stored;
    l.stored = value;
    if (await send('PATCH', `/attempts/${attemptId}`, { note: value }, true)) setSaved(true); else l.stored = previous;
  };
  const saveRef = useRef(save); saveRef.current = save;
  useEffect(() => () => { void saveRef.current(); }, []);
  return (
    <div className="note">
      <label htmlFor={id}>{label}</label>
      <textarea id={id} rows={2} maxLength={4000} value={text} placeholder="What I forgot, an edge case, a bug or the key insight" onChange={(e) => { setText(e.target.value); setSaved(false); }} onBlur={save} />
      <span className="muted small" aria-live="polite">{saved ? 'Saved' : ''}</span>
    </div>
  );
}
