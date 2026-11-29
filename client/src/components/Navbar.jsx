import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth.js';
import { prettyName } from '../lib/displayName.js';
import { BRAND_NAME } from '../lib/brand.js';
import { ThemeToggle } from './ThemeToggle.jsx';
import { Avatar } from './ui/Avatar.jsx';

// Information architecture. Tools first; the draft-night prediction contest
// lives under "Contests". Desktop and mobile both render from these lists.
// (GM Suite modules join PRIMARY as they ship — no placeholder entries.)
const PRIMARY = [
  { to: '/team-mock', label: 'Mock Draft', description: '7 rounds, any team, with trades' },
  { to: '/my-board', label: 'Big Board', description: 'Your prospect rankings' },
];
const CONTESTS = [
  { to: '/draft', label: 'Round 1 Predictions', description: 'Predict the first round' },
  { to: '/my-mock', label: 'My Entry', description: 'Your submitted prediction', authOnly: true },
  { to: '/leaderboard', label: 'Leaderboard', description: 'Contest standings' },
  { to: '/live', label: 'Draft Night', description: 'Live picks and scoring' },
];

export default function Navbar() {
  const { user, signOut } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [contestsOpen, setContestsOpen] = useState(false);
  const contestsRef = useRef(null);

  const contests = CONTESTS.filter((l) => !l.authOnly || user);
  const inContests = contests.some((l) => location.pathname.startsWith(l.to));

  useEffect(() => {
    setMobileOpen(false);
    setContestsOpen(false);
  }, [location.pathname]);

  // Lock body scroll while the mobile drawer is open (iOS).
  useEffect(() => {
    if (!mobileOpen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = prev; };
  }, [mobileOpen]);

  // Close the Contests menu on outside click / Escape.
  useEffect(() => {
    if (!contestsOpen) return;
    const onDown = (e) => { if (!contestsRef.current?.contains(e.target)) setContestsOpen(false); };
    const onKey = (e) => { if (e.key === 'Escape') setContestsOpen(false); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [contestsOpen]);

  // Tapping Mock Draft while already on it starts a fresh session (consumed
  // by the TeamMock page via location.state.reset).
  const handleTeamMockClick = (e) => {
    if (location.pathname === '/team-mock') {
      e.preventDefault();
      navigate('/team-mock', { state: { reset: Date.now() }, replace: true });
      setMobileOpen(false);
    }
  };

  const linkCls = (active) =>
    `relative inline-flex items-center h-[var(--nav-h)] px-3 text-[13px] font-medium transition-colors ${
      active ? 'text-text-primary' : 'text-text-secondary hover:text-text-primary'
    }`;
  const activeRule = <span className="absolute left-3 right-3 bottom-0 h-[2px] bg-accent" aria-hidden="true" />;

  return (
    <nav
      aria-label="Primary"
      className="sticky top-0 z-40 border-b border-border-subtle"
      style={{ background: 'var(--nav-bg)' }}
    >
      <div className="max-w-7xl mx-auto px-4 flex items-center justify-between gap-3 h-[var(--nav-h)]">
        <div className="flex items-center gap-6 min-w-0">
          <Link to="/" className="flex items-center gap-2 shrink-0" aria-label={`${BRAND_NAME} home`}>
            <span
              className="inline-flex items-center justify-center w-6 h-6 rounded-sm bg-accent text-on-accent text-[11px] font-bold"
              aria-hidden="true"
            >
              GM
            </span>
            <span className="text-[15px] font-semibold tracking-[-0.01em] text-text-primary">{BRAND_NAME}</span>
          </Link>

          <div className="hidden md:flex items-center">
            {PRIMARY.map((link) => (
              <NavLink
                key={link.to}
                to={link.to}
                className={({ isActive }) => linkCls(isActive)}
                onClick={link.to === '/team-mock' ? handleTeamMockClick : undefined}
              >
                {({ isActive }) => (<>{link.label}{isActive && activeRule}</>)}
              </NavLink>
            ))}
            <div className="relative" ref={contestsRef}>
              <button
                type="button"
                className={linkCls(inContests)}
                aria-haspopup="menu"
                aria-expanded={contestsOpen}
                onClick={() => setContestsOpen((v) => !v)}
              >
                Contests
                <svg viewBox="0 0 20 20" className="w-3.5 h-3.5 ml-1 opacity-70" fill="currentColor" aria-hidden="true">
                  <path d="M5.5 7.5 10 12l4.5-4.5" stroke="currentColor" strokeWidth="1.6" fill="none" />
                </svg>
                {inContests && activeRule}
              </button>
              {contestsOpen && (
                <div
                  role="menu"
                  className="absolute left-0 top-full mt-px w-64 bg-panel border border-border-focus rounded-md shadow-pop py-1"
                >
                  {contests.map((link) => (
                    <NavLink
                      key={link.to}
                      to={link.to}
                      role="menuitem"
                      className={({ isActive }) =>
                        `block px-3 py-2 ${isActive ? 'bg-text-primary/[0.05]' : 'hover:bg-text-primary/[0.04]'}`
                      }
                    >
                      <div className="text-[13px] font-medium text-text-primary">{link.label}</div>
                      <div className="text-xs text-text-muted">{link.description}</div>
                    </NavLink>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>

        <div className="hidden md:flex items-center gap-2">
          <ThemeToggle />
          {user ? (
            <div className="flex items-center gap-3 pl-3 border-l border-border-subtle">
              <Link to="/settings" className="flex items-center gap-2 group" title="Account settings">
                <Avatar url={user.avatar_url} name={user.display_name} size="xs" />
                <span className="text-[13px] text-text-secondary group-hover:text-text-primary">
                  {prettyName(user.display_name)}
                </span>
              </Link>
              <button onClick={signOut} className="text-[13px] text-text-muted hover:text-text-primary">
                Sign out
              </button>
            </div>
          ) : (
            <Link
              to="/join"
              className="inline-flex items-center h-7 px-3 rounded-md bg-accent text-on-accent text-xs font-medium hover:bg-accent/90"
            >
              Sign in
            </Link>
          )}
        </div>

        <div className="flex md:hidden items-center gap-1">
          <ThemeToggle />
          <button
            type="button"
            onClick={() => setMobileOpen((v) => !v)}
            aria-expanded={mobileOpen}
            aria-controls="mobile-nav-drawer"
            aria-label={mobileOpen ? 'Close menu' : 'Open menu'}
            className="inline-flex items-center justify-center w-10 h-10 rounded-md text-text-secondary hover:text-text-primary"
          >
            <svg viewBox="0 0 24 24" className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              {mobileOpen ? (
                <><line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" /></>
              ) : (
                <><line x1="4" y1="7" x2="20" y2="7" /><line x1="4" y1="12" x2="20" y2="12" /><line x1="4" y1="17" x2="20" y2="17" /></>
              )}
            </svg>
          </button>
        </div>
      </div>

      {mobileOpen && (
        <>
          <div
            className="md:hidden fixed inset-0 top-[var(--nav-h)] bg-black/50 z-10"
            onClick={() => setMobileOpen(false)}
            aria-hidden="true"
          />
          <div
            id="mobile-nav-drawer"
            className="md:hidden absolute top-full inset-x-0 z-20 border-b border-border-subtle bg-bg-deep"
          >
            {[{ heading: null, links: PRIMARY }, { heading: 'Contests', links: contests }].map((group) => (
              <div key={group.heading || 'primary'} className="px-2 py-2 border-b border-border-subtle">
                {group.heading && <div className="caption px-3 pt-1 pb-1">{group.heading}</div>}
                {group.links.map((link) => (
                  <NavLink
                    key={link.to}
                    to={link.to}
                    onClick={link.to === '/team-mock' ? handleTeamMockClick : undefined}
                    className={({ isActive }) =>
                      `block px-3 py-2.5 rounded-md ${isActive ? 'bg-text-primary/[0.06]' : ''}`
                    }
                  >
                    <div className="text-sm font-medium text-text-primary">{link.label}</div>
                    <div className="text-xs text-text-muted">{link.description}</div>
                  </NavLink>
                ))}
              </div>
            ))}
            <div className="px-4 py-3">
              {user ? (
                <div className="flex items-center justify-between gap-3">
                  <Link to="/settings" className="flex items-center gap-2.5 min-w-0">
                    <Avatar url={user.avatar_url} name={user.display_name} size="sm" />
                    <span className="text-sm text-text-primary truncate">{prettyName(user.display_name)}</span>
                  </Link>
                  <button
                    onClick={() => { signOut(); setMobileOpen(false); }}
                    className="text-[13px] text-text-secondary px-3 h-8 rounded-md border border-border-subtle"
                  >
                    Sign out
                  </button>
                </div>
              ) : (
                <Link
                  to="/join"
                  className="flex items-center justify-center h-9 rounded-md bg-accent text-on-accent text-sm font-medium"
                >
                  Sign in
                </Link>
              )}
            </div>
          </div>
        </>
      )}
    </nav>
  );
}
