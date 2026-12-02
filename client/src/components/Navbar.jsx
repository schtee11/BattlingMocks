import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth.js';
import { useMyTeam } from '../hooks/useMyTeam.js';
import { prettyName } from '../lib/displayName.js';
import { BRAND_NAME } from '../lib/brand.js';
import { TEAMS } from '../lib/teams.js';
import { ThemeToggle } from './ThemeToggle.jsx';
import { Avatar } from './ui/Avatar.jsx';
import { TeamLogo } from './ui/TeamLogo.jsx';
import { TeamPicker } from './TeamPicker.jsx';

// Information architecture (PRODUCT.md): team-first. Front Office is the
// user's franchise; Draft Room, Big Board and League are the shared tools.
// GM Suite modules (roster, cap, free agency, trades) join Front Office as
// they ship, never as placeholder entries.
export const NAV = [
  { to: '/office', label: 'Front Office', short: 'Office', icon: 'office' },
  { to: '/team-mock', label: 'Draft Room', short: 'Draft', icon: 'draft' },
  { to: '/my-board', label: 'Big Board', short: 'Board', icon: 'board' },
  { to: '/league', label: 'League', short: 'League', icon: 'league' },
];

// Routes that own the bottom of the screen on phones (their own action bars).
export const HIDE_TABBAR = ['/team-mock'];
// The draft has its own bottom bar on phones, inside the Front Office too.
export const hidesTabbar = (location) =>
  HIDE_TABBAR.includes(location.pathname) || (location.pathname === '/office' && new URLSearchParams(location.search).get('room') === '1');

function Icon({ name, className = 'w-5 h-5' }) {
  const p = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round' };
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      {name === 'office' && <g {...p}><path d="M4 20V9l8-5 8 5v11" /><path d="M9 20v-6h6v6" /></g>}
      {name === 'draft' && <g {...p}><rect x="4" y="4" width="16" height="16" rx="2" /><path d="M4 9h16M9 9v11" /></g>}
      {name === 'board' && <g {...p}><path d="M5 6h14M5 12h14M5 18h9" /></g>}
      {name === 'league' && <g {...p}><circle cx="12" cy="12" r="8" /><path d="M4 12h16M12 4c2.5 2.4 2.5 13.6 0 16M12 4c-2.5 2.4-2.5 13.6 0 16" /></g>}
      {name === 'chevron' && <path {...p} d="M7 10l5 5 5-5" />}
    </svg>
  );
}

export function Mark({ size = 24, className = '' }) {
  // The GM Desk mark: goalpost uprights on a goalpost-yellow tile.
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 64 64" className={`shrink-0 ${className}`}>
      <rect width="64" height="64" rx="12" fill="#f2b705" />
      <path fill="#0b111a" d="M14 10h6v20h24V10h6v26H35v18h-6V36H14Z" />
    </svg>
  );
}

function TeamSwitcher() {
  const [team, setTeam] = useMyTeam();
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  const navigate = useNavigate();
  const location = useLocation();

  useEffect(() => { setOpen(false); }, [location.pathname]);
  const inOffice = location.pathname === '/office' && !!team;
  useEffect(() => {
    if (!open) return;
    const onDown = (e) => { if (!ref.current?.contains(e.target)) setOpen(false); };
    const onKey = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey); };
  }, [open]);

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="dialog"
        aria-expanded={open}
        className="flex items-center gap-2 h-9 pl-1.5 pr-2 rounded-md text-white/90 hover:bg-white/10"
      >
        {inOffice ? (
          // The Front Office masthead already shows the team: no second logo or name.
          <span className="text-[14px] font-semibold font-semi pl-1">Change team</span>
        ) : (
          <>
            {team ? <span className="logo-plate w-7 h-7"><TeamLogo abbr={team} size="xs" /></span> : (
              <span className="w-7 h-7 rounded-full border border-dashed border-white/40" aria-hidden="true" />
            )}
            <span className="text-[14px] font-semibold font-semi hidden sm:inline">{team ? TEAMS[team].name : 'Choose team'}</span>
            <span className="text-[14px] font-semibold font-semi sm:hidden">{team || 'Team'}</span>
          </>
        )}
        <Icon name="chevron" className="w-4 h-4 opacity-70" />
      </button>
      {open && (
        <div
          role="dialog"
          aria-label="Choose your franchise"
          className="fixed inset-x-2 top-[calc(var(--nav-h)+6px)] sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mt-2 sm:w-[min(92vw,760px)] max-h-[75vh] overflow-y-auto bg-panel text-text-primary border border-border-focus rounded-lg shadow-pop p-4 z-50"
        >
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-[17px] font-bold font-semi">Your franchise</h2>
            {team && <button type="button" className="text-[13px] text-text-muted hover:text-text-primary" onClick={() => { setTeam(null); setOpen(false); }}>Clear</button>}
          </div>
          <TeamPicker compact value={team} onSelect={(id) => { setTeam(id); setOpen(false); navigate('/office'); }} />
        </div>
      )}
    </div>
  );
}

export default function Navbar() {
  const { user, signOut } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();

  // Draft Room clicked while already in it: start a fresh session.
  const onDraftRoom = (e) => {
    if (location.pathname === '/team-mock') {
      e.preventDefault();
      navigate('/team-mock', { state: { reset: Date.now() }, replace: true });
    }
  };
  const showTabbar = !hidesTabbar(location);
  // With a franchise chosen, the draft room is the Front Office's Draft tab;
  // /team-mock stays as the standalone mock draft for everyone else.
  const [myTeam] = useMyTeam();
  const officeTab = location.pathname === '/office' ? new URLSearchParams(location.search).get('tab') : null;
  const inRoom = officeTab === 'draft' && new URLSearchParams(location.search).get('room') === '1';
  const destOf = (item) => (item.to === '/team-mock' && myTeam ? '/office?tab=draft&room=1' : item.to);
  const isOn = (item, routerActive) => {
    if (item.to === '/team-mock') return location.pathname === '/team-mock' || inRoom;
    if (item.to === '/office') return location.pathname === '/office' && !inRoom;
    return routerActive;
  };

  return (
    <>
      <nav aria-label="Primary" className="sticky top-0 z-40 bg-bar text-white border-b border-white/10">
        <div className="max-w-[1680px] mx-auto px-3 sm:px-6 flex items-center gap-4 h-[var(--nav-h)]">
          <Link to="/" className="flex items-center gap-2 shrink-0 h-full" aria-label={`${BRAND_NAME} home`}>
            <Mark />
            <span className="text-[16px] font-extrabold uppercase tracking-[0.08em]" style={{ fontStretch: '110%' }}>{BRAND_NAME}</span>
          </Link>
          <div className="hidden md:flex items-center h-full ml-4">
            {NAV.map((item) => (
              <NavLink
                key={item.to}
                to={destOf(item)}
                onClick={item.to === '/team-mock' ? onDraftRoom : undefined}
                className={({ isActive }) =>
                  `relative h-full flex items-center px-3.5 text-[14.5px] font-semibold font-semi transition-colors ${
                    isOn(item, isActive) ? 'text-white' : 'text-white/65 hover:text-white'
                  }`
                }
              >
                {({ isActive }) => (
                  <>
                    {item.label}
                    {isOn(item, isActive) && <span className="absolute left-3.5 right-3.5 bottom-0 h-[3px] bg-brand" aria-hidden="true" />}
                  </>
                )}
              </NavLink>
            ))}
          </div>
          <div className="flex-1" />
          <TeamSwitcher />
          <div className="[&_button]:text-white/75 [&_button:hover]:text-white [&_button:hover]:bg-white/10">
            <ThemeToggle />
          </div>
          {user ? (
            <Link to="/settings" className="flex items-center gap-2 h-9 px-1.5 rounded-md hover:bg-white/10" title="Account settings">
              <Avatar url={user.avatar_url} name={user.display_name} size="xs" />
              <span className="hidden lg:inline text-[14px] text-white/80">{prettyName(user.display_name)}</span>
            </Link>
          ) : (
            <Link to="/join" className="hidden sm:inline-flex items-center h-8 px-3 rounded-md border border-white/25 text-[13px] font-semibold font-semi text-white hover:bg-white/10">
              Sign in
            </Link>
          )}
          {user && (
            <button type="button" onClick={signOut} className="hidden lg:inline text-[13px] text-white/55 hover:text-white">Sign out</button>
          )}
        </div>
      </nav>

      {showTabbar && (
        <nav
          aria-label="Sections"
          className="md:hidden fixed bottom-0 inset-x-0 z-40 bg-bar text-white border-t border-white/10 grid grid-cols-4"
          style={{ paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}
        >
          {NAV.map((item) => (
            <NavLink
              key={item.to}
              to={destOf(item)}
              className={({ isActive }) =>
                `flex flex-col items-center justify-center gap-0.5 h-[58px] text-[11.5px] font-semibold font-semi ${
                  isOn(item, isActive) ? 'text-brand' : 'text-white/65'
                }`
              }
            >
              <Icon name={item.icon} />
              {item.short}
            </NavLink>
          ))}
        </nav>
      )}
    </>
  );
}
