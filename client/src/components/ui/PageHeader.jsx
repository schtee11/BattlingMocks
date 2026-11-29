// Consistent page header: small eyebrow, 24px sentence-case title, one line
// of description, actions on the right.
//
//   <PageHeader eyebrow="Standings" title="Leaderboard"
//     description="Live rankings during the draft." actions={<Button>Find me</Button>} />
export function PageHeader({
  eyebrow,
  title,
  description,
  actions,
  className = '',
}) {
  return (
    <header
      className={`flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3 flex-wrap pb-3 border-b border-border-subtle ${className}`}
    >
      <div className="min-w-0">
        {eyebrow && <div className="caption">{eyebrow}</div>}
        <h1 className="display-xl text-display text-text-primary mt-0.5 break-words">{title}</h1>
        {description && (
          <p className="text-text-secondary text-[13px] leading-relaxed mt-1 max-w-2xl">{description}</p>
        )}
      </div>
      {actions && <div className="shrink-0 flex items-center gap-2 flex-wrap">{actions}</div>}
    </header>
  );
}
