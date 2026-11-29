// GM Desk buttons. Primary is goalpost yellow (the brand's one loud color,
// reserved for the main action on a screen); secondary is an outlined ink
// button; ghost is text-only. Labels are sentence case, semi-condensed.
const VARIANTS = {
  primary:
    'bg-brand text-brand-ink border border-brand hover:brightness-95 active:brightness-90 disabled:bg-bg-elevated disabled:border-border-subtle disabled:text-text-muted',
  secondary:
    'bg-panel text-text-primary border border-border-focus hover:border-text-primary/40 hover:bg-bg-elevated disabled:opacity-40',
  ghost:
    'bg-transparent text-text-secondary border border-transparent hover:text-text-primary hover:bg-text-primary/[0.06] disabled:opacity-40',
  outline:
    'bg-transparent text-text-secondary border border-border-subtle hover:text-text-primary hover:border-border-focus disabled:opacity-40',
  danger:
    'bg-transparent text-bad border border-[color:var(--error-border)] hover:bg-[color:var(--error-bg)] disabled:opacity-40',
};

const SIZES = {
  xs: 'h-7 px-2.5 text-[13px]',
  sm: 'h-8 px-3 text-[13px]',
  md: 'h-9 px-3.5 text-sm',
  lg: 'h-10 px-4 text-[15px]',
  xl: 'h-11 px-5 text-[15px]',
};

export function Button({
  variant = 'primary',
  size = 'md',
  className = '',
  children,
  ...rest
}) {
  return (
    <button
      className={`inline-flex items-center justify-center gap-2 font-semibold font-semi rounded-md whitespace-nowrap transition-[background-color,border-color,filter] duration-150 disabled:cursor-not-allowed ${VARIANTS[variant]} ${SIZES[size]} ${className}`}
      {...rest}
    >
      {children}
    </button>
  );
}
