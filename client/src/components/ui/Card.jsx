// Panel surfaces. One border, one radius, no shadow: panels mark work areas,
// they are not decoration. `glass` kept for back-compat (renders the same).
export function Card({ className = '', glass: _glass = false, children, ...rest }) {
  return (
    <div className={`bg-panel border border-border-subtle rounded-lg ${className}`} {...rest}>
      {children}
    </div>
  );
}

// Panel with a title row: the default container for a data section.
export function Panel({ id, title, meta, actions, children, className = '', bodyClassName = '' }) {
  return (
    <section id={id} className={`bg-panel border border-border-subtle rounded-lg min-w-0 scroll-mt-[calc(var(--nav-h)+16px)] ${className}`}>
      {(title || actions || meta) && (
        <header className="flex items-center justify-between gap-3 px-4 min-h-[46px] py-2 border-b border-border-subtle">
          <div className="min-w-0 flex items-baseline gap-3 flex-wrap">
            {title && <h2 className="text-[17px] font-bold font-semi text-text-primary truncate">{title}</h2>}
            {meta && <span className="text-[13px] text-text-muted">{meta}</span>}
          </div>
          {actions && <div className="flex items-center gap-2 shrink-0">{actions}</div>}
        </header>
      )}
      <div className={bodyClassName}>{children}</div>
    </section>
  );
}

// Label above value, for summary rows.
export function Stat({ label, value, sub, tone, className = '' }) {
  const toneClass = tone === 'positive' ? 'text-good' : tone === 'negative' ? 'text-bad' : 'text-text-primary';
  return (
    <div className={className}>
      <div className="caption">{label}</div>
      <div className={`figure text-[28px] mt-1 ${toneClass}`}>{value}</div>
      {sub && <div className="text-[13px] text-text-muted mt-1">{sub}</div>}
    </div>
  );
}
