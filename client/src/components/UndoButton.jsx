import { useState } from 'react';
import { Button } from './ui/Button.jsx';

// Undo for one move in the log. If later moves depend on it (a signing the
// restructure paid for, a trade of the player it re-signed), it says which
// would drop out and asks first.
export function UndoButton({ off, index, label }) {
  const [broken, setBroken] = useState(null);
  const click = () => {
    const b = off.wouldBreak(index);
    if (b.length) setBroken(b); else off.removeMove(index);
  };
  if (!broken) return <Button size="xs" variant="ghost" onClick={click} aria-label={`Undo: ${label}`}>Undo</Button>;
  return (
    <span role="alertdialog" aria-label="Undo would drop later moves" className="basis-full grid gap-1.5 rounded-md border border-[color:var(--error-text)] bg-bad/10 p-2.5 text-[13px]">
      <span className="text-text-primary">
        Undoing this also drops {broken.length === 1 ? 'a later move' : `${broken.length} later moves`}:
      </span>
      <ul className="grid gap-0.5">
        {broken.map((b) => <li key={b.label}><b>{b.label}</b> <span className="text-bad">({b.error})</span></li>)}
      </ul>
      <span className="flex gap-2">
        <Button size="xs" variant="danger" onClick={() => { setBroken(null); off.removeMove(index); }}>Undo anyway</Button>
        <Button size="xs" variant="ghost" onClick={() => setBroken(null)}>Keep it</Button>
      </span>
    </span>
  );
}
