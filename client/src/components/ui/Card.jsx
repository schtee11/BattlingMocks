// Flat panel: 1px border, small radius, no shadow. `glass` kept for
// back-compat (renders the same).
export function Card({ className = '', glass: _glass = false, children, ...rest }) {
  return (
    <div className={`bg-panel border border-border-subtle rounded-md ${className}`} {...rest}>
      {children}
    </div>
  );
}

// Panel with a title row — the default container for data sections.
export function Panel({ title, actions, children, className = '', bodyClassName = '' }) {
  return (
    <section className={`bg-panel border border-border-subtle rounded-md ${className}`}>
      {(title || actions) && (
        <header className="flex items-center justify-between gap-2 px-3 h-9 border-b border-border-subtle">
          <h2 className="text-[13px] font-semibold text-text-primary truncate">{title}</h2>
          {actions && <div className="flex items-center gap-1.5 shrink-0">{actions}</div>}
        </header>
      )}
      <div className={bodyClassName}>{children}</div>
    </section>
  );
}

// Label / value pair for summary rows (cap space, picks owned, …).
export function Stat({ label, value, sub, tone, className = '' }) {
  const toneClass =
    tone === 'positive' ? 'text-[color:var(--success-text)]'
    : tone === 'negative' ? 'text-[color:var(--error-text)]'
    : 'text-text-primary';
  return (
    <div className={className}>
      <div className="caption">{label}</div>
      <div className={`font-mono text-lg font-medium mt-0.5 ${toneClass}`}>{value}</div>
      {sub && <div className="text-xs text-text-muted mt-0.5">{sub}</div>}
    </div>
  );
}
