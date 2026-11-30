import { useMemo } from 'react';
import { Button } from './ui/Button.jsx';
import { money } from '../lib/cap.js';
import { fundPlan } from '../lib/capIdeas.js';

// Shown when the cap blocks an offer: how far short you are and the moves
// that would make room (restructures first), applied in one click. The
// offer stays open, so you can make it once there's room.
export function FundPanel({ state, move, starters, onFund }) {
  const plan = useMemo(() => fundPlan(state, move, { starters }), [state, move, starters]);
  if (!plan) return null;
  return (
    <div className="rounded-md border border-accent bg-accent/10 p-3 grid gap-2 text-[14px]" role="region" aria-label="Make room for this deal">
      <span><b>You&apos;re {money(plan.short)} short.</b> {plan.covered ? 'These moves would make room:' : 'Even these moves don’t cover it:'}</span>
      {plan.steps.length > 0 && (
        <ul className="grid gap-1 text-[13px]">
          {plan.steps.map((s) => (
            <li key={s.id} className="flex flex-wrap items-baseline justify-between gap-x-3">
              <span><b>{s.kind === 'restructure' ? 'Restructure' : 'Release'} {s.player.name}</b>{s.starter && s.kind === 'release' ? <span className="text-text-muted"> · starter</span> : null}</span>
              <span className="tabular"><span className="text-good font-semibold">{money(s.gain, { sign: true })}</span> <span className="text-text-muted">· {s.cost}</span></span>
            </li>
          ))}
        </ul>
      )}
      {plan.covered ? (
        <span><Button size="sm" onClick={() => onFund(plan.steps.map((s) => s.move))}>Make room ({plan.steps.length} move{plan.steps.length === 1 ? '' : 's'})</Button></span>
      ) : (
        <span className="text-[13px] text-text-secondary">You&apos;d still be {money(plan.left)} short. Try a cheaper offer, or clear room on the Cap space tab first.</span>
      )}
    </div>
  );
}
