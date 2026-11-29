import { posHex } from '../../lib/positions.js';

// Small label for status. Used sparingly.
export function Badge({ children, className = '', style }) {
  return (
    <span
      className={`inline-flex items-center px-1.5 h-5 text-xs font-semibold font-semi rounded ring-1 ${className}`}
      style={style}
    >
      {children}
    </span>
  );
}

// Position tag: a small color square leads the abbreviation, so the color
// identifies the position at a glance while the text carries the meaning.
export function PositionBadge({ position, muted = false, className = '' }) {
  const color = posHex(position);
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-1.5 h-5 text-xs font-bold font-semi rounded bg-text-primary/[0.06] ${
        muted ? 'text-text-muted' : 'text-text-primary'
      } ${className}`}
    >
      <span
        aria-hidden="true"
        className="w-2 h-2 rounded-[2px] shrink-0"
        style={{ background: muted ? 'var(--border-focus)' : color }}
      />
      {position}
    </span>
  );
}
