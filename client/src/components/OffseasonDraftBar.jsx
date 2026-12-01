import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { TEAMS, teamTheme } from '../lib/teams.js';
import { TeamLogo } from './ui/TeamLogo.jsx';
import { money } from '../lib/cap.js';

// The draft room, run from an offseason, stays part of the front office: a
// slim bar in the team's colors with the plan, cap space that drops as the
// class fills, and a way back at any point. Leaving mid-draft asks once,
// since picks made so far aren't kept.
export function OffseasonDraftBar({ team, offseason, picksMade, signed, inProgress }) {
  const navigate = useNavigate();
  const [confirming, setConfirming] = useState(false);
  useEffect(() => {
    if (!confirming) return;
    const t = setTimeout(() => setConfirming(false), 5000);
    return () => clearTimeout(t);
  }, [confirming]);
  const t = TEAMS[team];
  if (!t || !offseason) return null;
  const space = offseason.capSpace != null ? offseason.capSpace - signed : null;
  const back = () => {
    if (inProgress && picksMade > 0 && !confirming) { setConfirming(true); return; }
    navigate('/office');
  };

  return (
    <div className="shrink-0 relative" style={{ ...teamTheme(team), background: 'var(--team)', color: 'var(--team-ink)' }} role="region" aria-label="Your offseason">
      <div className="flex items-center gap-3 px-3 sm:px-4 h-11">
        <span className="logo-plate w-7 h-7 shrink-0 hidden sm:grid"><TeamLogo abbr={team} size="xs" /></span>
        <span className="min-w-0 flex-1 truncate text-[13.5px] font-semibold font-semi">
          <span className="hidden sm:inline">{t.city} {t.name} · </span>{offseason.name}
        </span>
        {space != null && (
          <span className="shrink-0 text-[13px] tabular" aria-live="polite">
            <span className="opacity-85 hidden sm:inline">Cap space{picksMade ? ` after ${picksMade} pick${picksMade === 1 ? '' : 's'}` : ''}: </span>
            <span className="opacity-85 sm:hidden">Cap </span>
            <b className="figure text-[16px]">{space < 0 ? `${money(-space)} over` : money(space)}</b>
          </span>
        )}
        <button
          type="button"
          onClick={back}
          aria-label={confirming ? 'Leave the draft? Picks so far won’t be kept' : 'Back to the offseason'}
          className="shrink-0 h-8 px-3 rounded-md text-[13px] font-semibold font-semi border border-current/40 hover:bg-white/10 whitespace-nowrap"
          style={{ borderColor: 'color-mix(in srgb, currentColor 45%, transparent)' }}
        >
          {confirming
            ? <><span className="sm:hidden">Leave? Picks are lost</span><span className="hidden sm:inline">Leave? Picks so far won’t be kept</span></>
            : <><span aria-hidden="true">← </span><span className="sm:hidden">Offseason</span><span className="hidden sm:inline">Back to the offseason</span></>}
        </button>
      </div>
      <div aria-hidden="true" className="h-[3px]" style={{ background: 'var(--team-stripe)' }} />
    </div>
  );
}
