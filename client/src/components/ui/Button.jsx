// Compact, sentence-case buttons. One solid primary; everything else is
// outlined or text-only. No scale/glow effects.
const VARIANTS = {
  primary:
    'bg-accent text-on-accent border border-accent hover:bg-accent/90 disabled:bg-bg-elevated disabled:border-border-subtle disabled:text-text-muted',
  secondary:
    'bg-transparent text-text-primary border border-border-focus hover:bg-text-primary/[0.04] disabled:opacity-40',
  ghost:
    'bg-transparent text-text-secondary border border-transparent hover:text-text-primary hover:bg-text-primary/[0.05] disabled:opacity-40',
  outline:
    'bg-transparent text-text-secondary border border-border-subtle hover:text-text-primary hover:border-border-focus disabled:opacity-40',
  danger:
    'bg-transparent text-[color:var(--error-text)] border border-[color:var(--error-border)] hover:bg-[color:var(--error-bg)] disabled:opacity-40',
};

const SIZES = {
  xs: 'h-6 px-2 text-[11px]',
  sm: 'h-7 px-2.5 text-xs',
  md: 'h-8 px-3 text-[13px]',
  lg: 'h-9 px-4 text-sm',
  xl: 'h-10 px-5 text-sm',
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
      className={`inline-flex items-center justify-center gap-1.5 font-medium rounded-md whitespace-nowrap transition-colors duration-100 disabled:cursor-not-allowed ${VARIANTS[variant]} ${SIZES[size]} ${className}`}
      {...rest}
    >
      {children}
    </button>
  );
}
