import { useEffect, useRef } from 'react';
import { TEAMS, teamTheme } from '../lib/teams.js';
import { TeamLogo } from './ui/TeamLogo.jsx';

// The Franchise Masthead: the user's team owns the top of its workspace in
// its own colors (like a club media guide's cover), with the live figures of
// the offseason at the right and the team's secondary color as a sleeve
// stripe along the bottom edge. `figures` re-key on value so a change plays
// the one authored motion (figure-in).
export function TeamMasthead({ team, subtitle, figures = [], compact = false, children }) {
  const t = TEAMS[team];
  if (!t) return null;
  // Compact: one slim row (logo, name, the first figures) above the tabs, so
  // a full-height workspace like the draft room keeps the screen.
  if (compact) {
    return (
      <section className="relative shrink-0" style={{ ...teamTheme(team), background: 'var(--team)', color: 'var(--team-ink)' }}>
        <div className="max-w-[1680px] mx-auto px-3 sm:px-6 pt-2.5">
          <div className="flex items-center gap-3 min-w-0">
            <span className="logo-plate w-8 h-8 shrink-0"><TeamLogo abbr={team} size="sm" /></span>
            <h1 className="font-cond font-extrabold uppercase leading-none text-[20px] sm:text-[24px] truncate flex-1 min-w-0">{t.city} {t.name}</h1>
            {figures.slice(0, 2).map((f, i) => (
              <div key={f.label} className={`shrink-0 text-right ${i > 0 ? 'hidden sm:block' : ''}`}>
                <div className="figure text-[18px] sm:text-[20px] leading-none whitespace-nowrap">{f.value}</div>
                <div className="text-[11px] opacity-85 font-semi mt-0.5 whitespace-nowrap">{f.label}</div>
              </div>
            ))}
          </div>
          <div className="mt-2">{children}</div>
        </div>
        <div aria-hidden="true" className="h-[3px]" style={{ background: 'var(--team-stripe)' }} />
      </section>
    );
  }
  return (
    <section
      className="relative"
      style={{ ...teamTheme(team), background: 'var(--team)', color: 'var(--team-ink)' }}
    >
      <div className="max-w-[1680px] mx-auto px-4 sm:px-6 pt-5 sm:pt-7">
        <div className="flex flex-col lg:flex-row lg:items-end lg:justify-between gap-5">
          <div className="flex items-center gap-4 min-w-0">
            <span className="logo-plate w-14 h-14 sm:w-16 sm:h-16 shrink-0">
              <TeamLogo abbr={team} size="lg" />
            </span>
            <div className="min-w-0">
              <h1 className="font-cond font-extrabold uppercase leading-[0.9] text-[34px] sm:text-[44px] tracking-[-0.005em] truncate">
                {t.city} {t.name}
              </h1>
              {subtitle && <p className="text-[14px] mt-1.5 opacity-85">{subtitle}</p>}
            </div>
          </div>
          {figures.length > 0 && (
            <dl className="grid grid-cols-2 sm:grid-cols-4 gap-x-6 sm:gap-x-10 gap-y-4 shrink-0">
              {figures.map((f) => (
                <div key={f.label} className="min-w-0 flex flex-col-reverse">
                  <dt className="text-[12.5px] mt-1.5 opacity-85 font-semi leading-snug">{f.label}</dt>
                  <dd key={String(f.value)} className="figure text-[28px] sm:text-[38px] animate-figure-in whitespace-nowrap">
                    {f.value}
                  </dd>
                </div>
              ))}
            </dl>
          )}
        </div>
        <div className="mt-5">{children}</div>
      </div>
      <div aria-hidden="true" className="h-[5px]" style={{ background: 'var(--team-stripe)' }} />
    </section>
  );
}

// Tabs that sit on the masthead's bottom edge. The active tab takes the page
// ground so it reads as the open folder.
export function MastheadTabs({ tabs }) {
  const ref = useRef(null);
  const active = tabs.findIndex((t) => t.active);
  useEffect(() => {
    const nav = ref.current;
    const el = nav?.querySelector('[aria-current="page"]');
    if (!nav || !el) return;
    const left = el.offsetLeft - nav.offsetLeft;
    if (left < nav.scrollLeft || left + el.offsetWidth > nav.scrollLeft + nav.clientWidth) nav.scrollTo({ left: left - 12 });
  }, [active]);
  return (
    <nav ref={ref} className="flex gap-1 -mb-px overflow-x-auto" aria-label="Front office sections">
      {tabs.map((tab) => (
        <button
          key={tab.label}
          type="button"
          onClick={tab.onClick}
          aria-current={tab.active ? 'page' : undefined}
          className={`px-4 h-10 text-[14px] font-semibold font-semi rounded-t-md whitespace-nowrap transition-colors ${
            tab.active ? 'bg-bg-deep text-text-primary' : 'hover:bg-white/10'
          }`}
          style={tab.active ? undefined : { color: 'var(--team-ink)' }}
        >
          {tab.label}
        </button>
      ))}
    </nav>
  );
}
