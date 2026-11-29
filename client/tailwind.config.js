/** @type {import('tailwindcss').Config} */
//
// GM Desk design system: "Franchise Masthead" (see DESIGN.md).
// Paper / night-ink grounds, an ink top bar, goalpost yellow for the brand
// mark and primary action, and the user's franchise colors on the masthead.
// One family, Archivo, across its width axis: condensed for mastheads and
// figures, normal for text and tables.
//
// Token names predate the redesign and are kept on purpose so every page
// inherits the system: bg-deep = page ground, bg-surface/panel = panels,
// bg-elevated = raised rows, accent = interactive text/state color.
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  darkMode: ['class', '[data-theme="dark"]'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Archivo', 'ui-sans-serif', 'system-ui', 'sans-serif'],
        // Labels and controls: Archivo at a semi-condensed width (index.css).
        display: ['Archivo', 'ui-sans-serif', 'system-ui', 'sans-serif'],
        // Figures, not code: tabular Archivo (index.css sets the numerals).
        mono: ['Archivo', 'ui-sans-serif', 'system-ui', 'sans-serif'],
      },
      fontSize: {
        hero: ['clamp(2rem, 3.6vw, 3rem)', { lineHeight: '1.02', letterSpacing: '-0.01em' }],
        display: ['clamp(1.75rem, 2.4vw, 2.25rem)', { lineHeight: '1.05', letterSpacing: '-0.01em' }],
      },
      colors: {
        'bg-deep': 'rgb(var(--bg-deep-rgb) / <alpha-value>)',
        'bg-surface': 'rgb(var(--bg-surface-rgb) / <alpha-value>)',
        'bg-elevated': 'rgb(var(--bg-elevated-rgb) / <alpha-value>)',
        ink: 'rgb(var(--bg-deep-rgb) / <alpha-value>)',
        panel: 'rgb(var(--bg-surface-rgb) / <alpha-value>)',
        surface: 'rgb(var(--bg-surface-rgb) / <alpha-value>)',
        bar: 'rgb(var(--bar-rgb) / <alpha-value>)',
        'border-subtle': 'var(--border-subtle)',
        'border-focus': 'var(--border-focus)',
        'text-primary': 'rgb(var(--text-primary-rgb) / <alpha-value>)',
        'text-secondary': 'var(--text-secondary)',
        'text-muted': 'var(--text-muted)',
        'on-accent': 'var(--on-accent)',
        accent: {
          DEFAULT: 'rgb(var(--accent-rgb) / <alpha-value>)',
          hover: 'rgb(var(--accent-rgb) / 0.85)',
          dim: 'rgb(var(--accent-rgb) / 0.2)',
        },
        // Goalpost yellow: brand mark + primary action, same in both themes.
        brand: {
          DEFAULT: '#f2b705',
          ink: '#1a1405',
        },
        gold: {
          DEFAULT: 'rgb(var(--gold-rgb) / <alpha-value>)',
          dim: 'rgb(var(--gold-rgb) / 0.2)',
        },
        good: 'var(--success-text)',
        bad: 'var(--error-text)',
        pos: {
          qb: '#ef4444', rb: '#22d3ee', wr: '#3b82f6', te: '#f472b6', ot: '#eab308',
          iol: '#ca8a04', edge: '#f97316', dt: '#a78bfa', cb: '#a3e635', s: '#34d399', lb: '#2dd4bf',
        },
      },
      borderRadius: {
        DEFAULT: '4px',
        md: '5px',
        lg: '6px',
        xl: '6px',
        '2xl': '8px',
        '3xl': '10px',
      },
      boxShadow: {
        card: 'none',
        glass: 'none',
        glow: '0 0 0 2px rgb(var(--accent-rgb) / 0.45)',
        'glow-gold': '0 0 0 2px rgb(var(--gold-rgb) / 0.45)',
        pop: 'var(--pop-shadow)',
      },
      backgroundImage: {
        'gradient-accent': 'var(--gradient-accent)',
        'gradient-gold': 'var(--gradient-gold)',
        'gradient-card': 'none',
      },
      keyframes: {
        shimmer: { '0%': { transform: 'translateX(-100%)' }, '100%': { transform: 'translateX(100%)' } },
        figureIn: { from: { opacity: '0.35', transform: 'translateY(3px)' }, to: { opacity: '1', transform: 'translateY(0)' } },
      },
      animation: {
        'fade-in': 'none',
        'slide-in-r': 'none',
        'slide-in-l': 'none',
        flash: 'none',
        'pulse-glow': 'none',
        'pop-in': 'none',
        shimmer: 'shimmer 1600ms ease-in-out infinite',
        // The one authored motion: a masthead figure settling after it changes.
        'figure-in': 'figureIn 420ms cubic-bezier(0.16, 1, 0.3, 1) both',
      },
    },
  },
  plugins: [],
};
