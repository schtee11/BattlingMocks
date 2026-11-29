// Page header: condensed title, one line of description, actions on the
// right. `eyebrow` is accepted for back-compat but not rendered: labels
// above headings are out of the system (the heading carries its own weight).
export function PageHeader({
  eyebrow: _eyebrow,
  title,
  description,
  actions,
  className = '',
}) {
  return (
    <header
      className={`flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4 flex-wrap pb-4 border-b border-border-subtle ${className}`}
    >
      <div className="min-w-0">
        <h1 className="display-xl text-display text-text-primary break-words">{title}</h1>
        {description && (
          <p className="text-text-secondary text-[15px] leading-relaxed mt-2 max-w-[68ch]">{description}</p>
        )}
      </div>
      {actions && <div className="shrink-0 flex items-center gap-2 flex-wrap">{actions}</div>}
    </header>
  );
}
