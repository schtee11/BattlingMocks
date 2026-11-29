import { DIVISIONS, TEAMS } from '../lib/teams.js';
import { TeamLogo } from './ui/TeamLogo.jsx';

// All 32 franchises grouped by division (broadcast order). Each team is a
// button: picking one makes it the user's franchise. `compact` tightens the
// grid for menus.
export function TeamPicker({ value, onSelect, compact = false }) {
  return (
    <div className={`grid gap-x-6 gap-y-5 ${compact ? 'grid-cols-2 sm:grid-cols-4' : 'grid-cols-2 md:grid-cols-4'}`}>
      {DIVISIONS.map((d) => (
        <div key={d.label} className="min-w-0">
          <h3 className="caption mb-1.5 pb-1 border-b border-border-subtle">{d.label}</h3>
          <ul className="grid gap-0.5">
            {d.teams.map((id) => {
              const t = TEAMS[id];
              const active = value === id;
              return (
                <li key={id}>
                  <button
                    type="button"
                    onClick={() => onSelect(id)}
                    aria-pressed={active}
                    className={`group w-full flex items-center gap-2.5 rounded-md px-2 ${compact ? 'h-9' : 'h-10'} text-left transition-colors ${
                      active ? 'bg-text-primary/[0.07]' : 'hover:bg-text-primary/[0.05]'
                    }`}
                  >
                    <TeamLogo abbr={id} size="sm" />
                    <span className="min-w-0 flex-1">
                      <span className="block text-[14px] font-semibold leading-tight truncate">{t.name}</span>
                      {!compact && <span className="block text-xs text-text-muted leading-tight truncate">{t.city}</span>}
                    </span>
                    {active && <span className="text-xs font-semibold text-accent">Yours</span>}
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </div>
  );
}
