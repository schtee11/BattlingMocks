/** @type {import('tailwindcss').Config} */
//
// Design system (2027 redesign): front-office / analytics look.
// One UI typeface, mono for figures, graphite surfaces, a single muted
// accent, tight radii, no glows / gradients / decorative motion.
// Legacy token names (font-display, shadow-glow, bg-gradient-accent,
// animate-pulse-glow, …) are kept but neutralised so older markup inherits
// the new look without a page-by-page rewrite.
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  darkMode: ['class', '[data-theme="dark"]'],
  theme: {
    extend: {
      fontFamily: {
        // "display" is an alias of the UI face (Oswald retired).
        display: ['"DM Sans"', 'ui-sans-serif', 'system-ui', 'sans-serif'],
        sans: ['"DM Sans"', 'ui-sans-serif', 'system-ui', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'SFMono-Regular', 'monospace'],
      },
      fontSize: {
        hero: ['clamp(1.75rem, 3.2vw, 2.25rem)', { lineHeight: '1.15', letterSpacing: '-0.015em' }],
        display: ['1.5rem', { lineHeight: '1.2', letterSpacing: '-0.01em' }],
      },
      colors: {
        // Theme-aware: consumed from CSS custom properties so both dark/light work
        // and Tailwind's <alpha-value> modifier still functions (e.g. `bg-accent/20`).
        'bg-deep': 'rgb(var(--bg-deep-rgb) / <alpha-value>)',
        'bg-surface': 'rgb(var(--bg-surface-rgb) / <alpha-value>)',
        'bg-elevated': 'rgb(var(--bg-elevated-rgb) / <alpha-value>)',
        ink: 'rgb(var(--bg-deep-rgb) / <alpha-value>)',
        panel: 'rgb(var(--bg-surface-rgb) / <alpha-value>)',
        surface: 'rgb(var(--bg-surface-rgb) / <alpha-value>)',
        'border-subtle': 'var(--border-subtle)',
        'border-focus': 'var(--border-focus)',
        'text-primary': 'rgb(var(--text-primary-rgb) / <alpha-value>)',
        'text-secondary': 'var(--text-secondary)',
        'text-muted': 'var(--text-muted)',
        'on-accent': 'var(--on-accent)',
        accent: {
          DEFAULT: 'rgb(var(--accent-rgb) / <alpha-value>)',
          hover: 'rgb(var(--accent-rgb) / 0.85)',
          dim: 'rgb(var(--accent-rgb) / 0.25)',
        },
        gold: {
          DEFAULT: 'rgb(var(--gold-rgb) / <alpha-value>)',
          dim: 'rgb(var(--gold-rgb) / 0.25)',
        },
        // Position colors are static — same contrast works in both themes.
        // Used as small markers only, never as fills for large areas.
        pos: {
          qb: '#ef4444',
          rb: '#22d3ee',
          wr: '#3b82f6',
          te: '#f472b6',
          ot: '#eab308',
          iol: '#ca8a04',
          edge: '#f97316',
          dt: '#a78bfa',
          cb: '#a3e635',
          s: '#34d399',
          lb: '#2dd4bf',
        },
      },
      borderRadius: {
        DEFAULT: '3px',
        md: '4px',
        lg: '5px',
        xl: '6px',
        '2xl': '6px',
        '3xl': '8px',
      },
      boxShadow: {
        card: 'none',
        glass: 'none',
        // No bloom: "glow" survives as a plain 1px ring.
        glow: '0 0 0 1px rgb(var(--accent-rgb) / 0.55)',
        'glow-gold': '0 0 0 1px rgb(var(--gold-rgb) / 0.55)',
        pop: 'var(--pop-shadow)', // menus / modals only
      },
      backgroundImage: {
        'gradient-accent': 'var(--gradient-accent)',
        'gradient-gold': 'var(--gradient-gold)',
        'gradient-card': 'none',
      },
      keyframes: {
        shimmer: {
          '0%': { transform: 'translateX(-100%)' },
          '100%': { transform: 'translateX(100%)' },
        },
      },
      animation: {
        // Decorative motion retired; names kept so existing classes are no-ops.
        'fade-in': 'none',
        'slide-in-r': 'none',
        'slide-in-l': 'none',
        flash: 'none',
        'pulse-glow': 'none',
        'pop-in': 'none',
        shimmer: 'shimmer 1600ms ease-in-out infinite', // skeleton loaders only
      },
    },
  },
  plugins: [],
};
