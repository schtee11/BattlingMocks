import { DIVISIONS, TEAMS, teamTheme } from '../lib/teams.js';
import { TeamLogo } from './ui/TeamLogo.jsx';

// The war-room wall: all 32 franchises as color cards, one column per
// division (broadcast order). This is the only place every team color shows
// at once, because it is where the user chooses which colors to wear. The
// rest of the app follows the masthead rule (team color only on the masthead
// and the clock).
export function FranchiseWall({ value, onSelect }) {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-8 gap-x-3 gap-y-5 xl:gap-y-0">
      {DIVISIONS.map((d) => (
        <div key={d.label} className="min-w-0">
          <h3 className="caption mb-2">{d.label}</h3>
          <ul className="grid grid-cols-4 xl:grid-cols-1 gap-1.5">
            {d.teams.map((id) => (
              <li key={id}>
                <WallCard id={id} active={value === id} onSelect={onSelect} />
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

function WallCard({ id, active, onSelect }) {
  const t = TEAMS[id];
  return (
    <button
      type="button"
      onClick={() => onSelect(id)}
      aria-pressed={active}
      aria-label={`${t.city} ${t.name}${active ? ' (your franchise)' : ''}`}
      className={`wall-card group relative w-full overflow-hidden rounded-[5px] text-left ${active ? 'is-active' : ''}`}
      style={{ ...teamTheme(id), background: 'var(--team)', color: 'var(--team-ink)' }}
    >
      <span className="flex flex-col xl:flex-row xl:items-center gap-1.5 xl:gap-2 px-2 pt-2 pb-3 xl:px-2.5 xl:py-2.5 min-h-[72px] xl:min-h-0">
        <span className="logo-plate w-8 h-8 shrink-0"><TeamLogo abbr={id} size="xs" /></span>
        <span className="min-w-0">
          <span className="block font-cond font-extrabold uppercase text-[15px] xl:text-[16px] leading-none truncate">{t.name}</span>
          <span className="hidden xl:block text-xs opacity-80 leading-tight mt-0.5 truncate">{active ? 'Your franchise' : t.city}</span>
        </span>
      </span>
      <span aria-hidden="true" className="wall-stripe absolute inset-x-0 bottom-0" style={{ background: 'var(--team-stripe)' }} />
    </button>
  );
}
