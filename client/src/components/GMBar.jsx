import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { money } from '../lib/cap.js';
import { UndoButton } from './UndoButton.jsx';

// The GM bar: pinned under the masthead on every Front Office view, so the
// consequences of a move are always in sight wherever it was made. Cap space
// (and where it goes), the top needs (each opens the free-agent drawer at
// that position), the last move with its effect and Undo, and save status.

// Counts the cap figure from what's on screen to the new value. Each count
// starts from the number currently shown (not the last one that finished),
// so a change that lands mid-count can't jump back to a stale figure.
// Loading, a switch of team or save, or any jump bigger than the whole cap
// snaps straight to the new value instead of counting through it.
function useCountUp(value, { ms = 600, snapOver = Infinity } = {}) {
  const [shown, setShown] = useState(Number.isFinite(value) ? value : 0);
  const shownRef = useRef(Number.isFinite(value) ? value : null);
  useEffect(() => {
    // No figure yet (still loading): show nothing to count from, so the
    // first real figure appears as is.
    if (!Number.isFinite(value)) { shownRef.current = null; setShown(0); return undefined; }
    const target = value;
    const from = shownRef.current;
    const reduce = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (from == null || !Number.isFinite(from) || reduce || Math.abs(target - from) > snapOver) {
      shownRef.current = target;
      setShown(target);
      return undefined;
    }
    if (from === target) return undefined;
    const start = performance.now();
    let raf;
    const step = (t) => {
      const k = Math.min(1, (t - start) / ms);
      const v = k >= 1 ? target : from + (target - from) * (1 - (1 - k) ** 3);
      shownRef.current = v;
      setShown(v);
      if (k < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value, ms, snapOver]);
  return shown;
}

export function GMBar({ off, cap, classCost, needs = [], onNeed }) {
  const totals = off?.result?.totals;
  // Snap on any change larger than the cap itself: that's data loading or a
  // different save, not a move.
  const space = useCountUp(totals?.capSpace ?? null, { snapOver: cap?.cap_limit || Infinity });
  // Hooks stay above the early return so their order never changes.
  const [noted, setNoted] = useState(() => { try { return !!localStorage.getItem('gmdesk_guest_note'); } catch { return true; } });
  if (!totals || !cap) return null;
  const ledger = off.result?.ledger || [];
  const lastIndex = ledger.map((l, i) => (l.error ? -1 : i)).filter((i) => i >= 0).pop();
  const last = lastIndex != null ? ledger[lastIndex] : null;
  const limit = cap.cap_limit || 1;
  const w = (v) => `${Math.max(0, Math.min(100, (v / limit) * 100))}%`;
  const over = totals.capSpace < 0;
  const top = needs.filter((n) => !n.dismissed).slice(0, 3);
  const saved = off.status === 'saving' ? 'Saving' : off.status === 'error' ? 'Not saved' : off.active ? (off.signedIn ? 'Saved' : 'Saved on this device') : null;
  // Signed out: the first move gets a one-time note on where the work lives.
  const showNote = !off.signedIn && off.moves.length > 0 && !noted;
  const dismiss = () => { setNoted(true); try { localStorage.setItem('gmdesk_guest_note', '1'); } catch { /* ignore */ } };

  return (
    <>
    <div className="sticky top-[var(--nav-h)] z-30 max-w-[1680px] mx-auto px-4 sm:px-6 mt-3">
      <div className="bg-panel border border-border-subtle rounded-lg px-3 sm:px-4 py-2 flex flex-wrap items-center gap-x-5 gap-y-2 shadow-[0_8px_24px_-12px_rgb(0_0_0/0.45)]">
        <div className="flex items-baseline gap-2 shrink-0">
          {/* Label and color follow the figure on screen, so a count that
              crosses zero never reads as "over the cap" with a positive number. */}
          <span className="text-[12px] text-text-muted">{space < 0 ? 'Over the cap' : 'Cap space'}</span>
          <span className={`figure text-[22px] sm:text-[24px] leading-none tabular ${space < 0 ? 'text-bad' : 'text-good'}`}>{money(Math.abs(space))}</span>
        </div>
        <div className="flex-1 min-w-[120px] grid gap-1">
          <div className="h-2 rounded-full bg-bg-elevated overflow-hidden flex" role="img"
            aria-label={`${money(totals.top51)} in contracts, ${money(totals.dead)} dead money, ${over ? `${money(-totals.capSpace)} over` : `${money(totals.capSpace)} free`} of ${money(limit)}`}>
            <span className="h-full bg-text-muted transition-all duration-500" style={{ width: w(totals.top51) }} />
            <span className="h-full bg-bad transition-all duration-500" style={{ width: w(totals.dead) }} />
            {classCost && !over && <span className="h-full bg-text-secondary/40 transition-all duration-500" style={{ width: w(Math.min(-classCost.delta, totals.capSpace)) }} />}
          </div>
          <div className="hidden md:flex flex-wrap gap-x-3 text-[12px] text-text-muted">
            <span>Contracts {money(totals.top51)}</span>
            {totals.dead > 0 && <span className="text-bad">Dead money {money(totals.dead)}</span>}
            {classCost && <span>Draft class about {money(-classCost.delta)}</span>}
            <span>Cap {money(limit)}</span>
          </div>
        </div>
        {top.length > 0 && (
          <div className="flex items-center gap-1.5 shrink-0" role="group" aria-label="Top needs: open free agents at a position">
            <span className="text-[12px] text-text-muted hidden sm:inline">Needs</span>
            {top.map((n) => (
              <button key={n.pos} type="button" onClick={() => onNeed?.(n.pos)} title={`Free agents at ${n.pos}: ${n.note}`}
                className="h-7 px-2 rounded-md border border-border-subtle text-[12px] font-bold font-semi text-text-primary hover:border-border-focus hover:bg-text-primary/[0.05]">
                {n.pos}
              </button>
            ))}
          </div>
        )}
        {last && (
          <div className="flex items-center gap-2 min-w-0 basis-full lg:basis-auto">
            <span key={ledger.length} className="delta-pop flex items-center gap-2 text-[13px] min-w-0" role="status">
              <span className="truncate max-w-[280px] text-text-secondary">{last.label}</span>
              <span className={`tabular font-bold ${last.delta > 0 ? 'text-good' : last.delta < 0 ? 'text-bad' : 'text-text-muted'}`}>{money(last.delta, { sign: true })}</span>
            </span>
            <UndoButton off={off} index={lastIndex} label={last.label} />
          </div>
        )}
        {saved && (off.signedIn || off.status === 'error' ? (
          <span className={`text-[12px] shrink-0 ${off.status === 'error' ? 'text-bad' : 'text-text-muted'}`} aria-live="polite">{saved}</span>
        ) : (
          <Link to="/join" className="text-[12px] shrink-0 text-text-muted hover:text-text-primary underline underline-offset-2 decoration-dotted" title="Sign in to keep your offseasons on any device" aria-live="polite">{saved}</Link>
        ))}
      </div>
    </div>
    {showNote && (
      <div className="max-w-[1680px] mx-auto px-4 sm:px-6 mt-2">
        <div role="status" className="bg-panel border border-border-subtle rounded-lg px-4 py-3 flex flex-wrap items-center gap-x-4 gap-y-2 shadow-[0_8px_24px_-12px_rgb(0_0_0/0.45)]">
          <p className="flex-1 min-w-[240px] text-[14px] text-text-secondary">
            <b className="text-text-primary">You&apos;re not signed in.</b> This offseason is saved in this browser only, so clearing your browser data or switching devices loses it. Sign in and it moves to your account.
          </p>
          <span className="flex gap-2">
            <Link to="/join" onClick={dismiss} className="inline-flex items-center h-8 px-3 rounded-md bg-accent text-[13px] font-semibold text-[color:var(--on-accent)] hover:brightness-105">Sign in</Link>
            <button type="button" onClick={dismiss} className="h-8 px-3 rounded-md text-[13px] font-semibold text-text-secondary hover:text-text-primary hover:bg-text-primary/[0.06]">Got it</button>
          </span>
        </div>
      </div>
    )}
    </>
  );
}
