import { posHex } from '../../lib/positions.js';

// Small square-cornered label. Used sparingly (status, position).
export function Badge({ children, className = '', style }) {
  return (
    <span
      className={`inline-flex items-center px-1.5 h-[18px] text-[11px] font-semibold tracking-[0.02em] rounded-sm ring-1 ${className}`}
      style={style}
    >
      {children}
    </span>
  );
}

// Position marker: neutral chip with a colored left rule, so the color
// identifies the position without turning every row into a rainbow.
export function PositionBadge({ position, muted = false, className = '' }) {
  const color = posHex(position);
  return (
    <span
      className={`inline-flex items-center pl-1.5 pr-1.5 h-[18px] text-[11px] font-semibold font-mono rounded-sm bg-text-primary/[0.05] ${
        muted ? 'text-text-muted' : 'text-text-primary'
      } ${className}`}
      style={{ boxShadow: `inset 2px 0 0 ${muted ? 'var(--border-focus)' : color}` }}
    >
      {position}
    </span>
  );
}
