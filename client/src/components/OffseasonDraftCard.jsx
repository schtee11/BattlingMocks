import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth.js';
import { signDraftClass } from '../lib/offseasonSaves.js';
import { rookieContract } from '../lib/rookieScale.js';
import { CURRENT_DRAFT_YEAR } from '../lib/draftYear.js';
import { money } from '../lib/cap.js';
import { Button } from './ui/Button.jsx';

// Shown when a draft finishes that was started from an offseason: signs the
// class into that save and goes back to the front office.
export function OffseasonDraftCard({ team, offseason, myPicks, byId, futureMoves = null, onSign = null }) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [status, setStatus] = useState('idle'); // idle | saving | error
  const [error, setError] = useState(null);

  const picks = myPicks
    .filter((p) => p.player_id != null)
    .map((p) => {
      const pl = byId.get(p.player_id) || {};
      return { pick: p.pick_number, round: p.round || 1, name: pl.name || `Pick ${p.pick_number}`, pos: String(pl.position || '').slice(0, 8), prospect: p.player_id };
    });
  // Before the cap is known here, size the class at the projection the
  // front office uses; the exact numbers appear there after signing.
  const firstYear = picks.reduce((a, p) => a + rookieContract(p.pick, p.round, CURRENT_DRAFT_YEAR, offseason.capLimit).cap[CURRENT_DRAFT_YEAR].cap, 0);

  const sign = async () => {
    setStatus('saving');
    setError(null);
    try {
      const future = futureMoves && (futureMoves.got.length || futureMoves.gave.length)
        ? { got: futureMoves.got.map(({ year, round, from }) => ({ year, round, from })), gave: futureMoves.gave.map(({ year, round, to }) => ({ year, round, to })) }
        : undefined;
      const move = { type: 'draft', picks, ...(future ? { future } : {}) };
      // In the Front Office's Draft tab, sign into the open plan in place.
      if (onSign) { await onSign(move); return; }
      await signDraftClass(team, offseason.id, move, !!user);
      navigate('/office?tab=offseason', { state: { signedClass: picks.length } });
    } catch (e) {
      setStatus('error');
      setError(e.message || 'Couldn’t sign the class');
    }
  };

  if (!picks.length) return null;
  return (
    <section className="mt-4 p-4 rounded-lg border border-accent/50 bg-accent/[0.06]" aria-labelledby="sign-class-h">
      <h3 id="sign-class-h" className="text-[16px] font-bold font-semi text-text-primary">Sign this class to {offseason.name}</h3>
      <p className="text-[14px] text-text-secondary mt-1 max-w-[62ch]">
        Each of your {picks.length} picks signs a four-year rookie-scale contract. Together they add about {money(firstYear)} in {CURRENT_DRAFT_YEAR} cap numbers.{offseason.capSpace != null && <> That leaves about <b className={offseason.capSpace - firstYear < 0 ? 'text-bad' : 'text-text-primary'}>{offseason.capSpace - firstYear < 0 ? `${money(firstYear - offseason.capSpace)} over the cap` : `${money(offseason.capSpace - firstYear)} of cap space`}</b>.</>}{futureMoves && (futureMoves.got.length + futureMoves.gave.length) > 0 && ' The future picks you traded are saved with it.'} Signing again after a redraft replaces this class.
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <Button onClick={sign} disabled={status === 'saving'}>{status === 'saving' ? 'Signing' : onSign ? 'Sign the class' : 'Sign the class and return to the offseason'}</Button>
        {error && <span className="text-[13px] text-bad" role="alert">{error}</span>}
      </div>
    </section>
  );
}
