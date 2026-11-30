import { Button } from './ui/Button.jsx';
import { money } from '../lib/cap.js';

// Shown when a saved offseason is reopened after the contract data changed:
// who left or joined the real roster, moves that no longer work, and how cap
// space moved. "Got it" stores a fresh snapshot.
export function SinceBanner({ since, onDone }) {
  if (!since) return null;
  const when = since.at ? new Date(since.at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : 'you last saved';
  const list = (xs) => (xs.length > 6 ? `${xs.slice(0, 6).join(', ')} and ${xs.length - 6} more` : xs.join(', '));
  return (
    <div className="max-w-[1680px] mx-auto px-4 sm:px-6 mt-4">
      <section className="rounded-lg border border-accent bg-accent/10 p-4 grid gap-2" role="status" aria-label="What changed since you saved">
        <h3 className="text-[15px] font-bold text-text-primary">Since you saved on {when}, the contracts were updated</h3>
        <ul className="grid gap-1 text-[14px] text-text-secondary">
          {since.gone.length > 0 && <li><b className="text-text-primary">Off the roster:</b> {list(since.gone)}</li>}
          {since.added.length > 0 && <li><b className="text-text-primary">New on the roster:</b> {list(since.added)}</li>}
          {since.skipped.map((s) => <li key={s.label}><b className="text-bad">No longer works:</b> {s.label} <span className="text-text-muted">({s.error})</span></li>)}
          {Math.abs(since.startDelta) >= 50_000 && <li><b className="text-text-primary">Starting cap space:</b> <span className={since.startDelta > 0 ? 'text-good' : 'text-bad'}>{money(since.startDelta, { sign: true })}</span></li>}
          {Math.abs(since.endDelta) >= 50_000 && <li><b className="text-text-primary">Cap space after your moves:</b> <span className={since.endDelta > 0 ? 'text-good' : 'text-bad'}>{money(since.endDelta, { sign: true })}</span>, now {money(since.endNow)}</li>}
        </ul>
        <span className="flex flex-wrap gap-2">
          {since.skipped.length > 0 && <Button size="sm" variant="secondary" onClick={() => document.getElementById('moves')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}>Review moves</Button>}
          <Button size="sm" onClick={onDone}>Got it</Button>
        </span>
      </section>
    </div>
  );
}
