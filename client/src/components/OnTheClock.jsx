import { PositionBadge } from './ui/Badge.jsx';
import { money } from '../lib/cap.js';

// The decision on the clock: what this slot costs (in an offseason: on the
// cap, and the room left after), and three suggestions, each with why:
// value against the board, need, and who's already at the position.
const TONE = { good: 'text-good border-[color:var(--success-text)]', bad: 'text-bad border-[color:var(--error-text)]', accent: 'text-accent border-accent' };

export function OnTheClock({ slot, advice, cost, capAfter, season, onDraft, compact = false }) {
  if (!slot || !advice.length) return null;
  return (
    <section className={`grid gap-2 ${compact ? 'px-3 pb-3' : 'px-4 py-3 border-b border-border-subtle'}`} aria-label="Your pick">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
        <span className="text-[13px] font-semibold text-text-primary">Suggested for pick {slot.pick_number}</span>
        {cost && (
          <span className="text-[12px] text-text-secondary tabular">
            Rookie deal: {cost.years} yr, about {money(cost.apy)} a year
            {season ? ` · ${money(cost.firstYear)} on the ${season} cap` : ''}
            {capAfter != null && (
              <> · room after: <b className={capAfter < 0 ? 'text-bad' : 'text-text-primary'}>{capAfter < 0 ? `${money(-capAfter)} over` : money(capAfter)}</b></>
            )}
          </span>
        )}
      </div>
      {compact ? (
        <ul className="grid gap-1.5">
          {advice.map((a) => (
            <li key={a.player.id}>
              <button type="button" onClick={() => onDraft(a.player)} aria-label={`Draft ${a.player.name}, ${a.player.position}`}
                className="w-full flex items-center gap-2 rounded-md border border-border-subtle active:bg-accent/10 px-2.5 min-h-[44px] text-left">
                <span className="figure text-[14px] text-text-muted w-6 text-right shrink-0">{a.rank}</span>
                <span className="flex-1 min-w-0 truncate text-[14px] font-semibold text-text-primary">{a.player.name}</span>
                {a.tags[0] && <span className={`text-[11px] font-semibold border rounded px-1.5 py-px whitespace-nowrap ${TONE[a.tags[0].tone]}`}>{a.tags[0].text}</span>}
                <PositionBadge position={a.player.position} />
              </button>
            </li>
          ))}
        </ul>
      ) : (
      <div className="grid gap-2 sm:grid-cols-3">
        {advice.map((a) => (
          <button key={a.player.id} type="button" onClick={() => onDraft(a.player)} aria-label={`Draft ${a.player.name}, ${a.player.position}`}
            className="text-left rounded-md border border-border-subtle hover:border-accent hover:bg-accent/[0.06] px-3 py-2 grid gap-1 content-start transition-colors">
            <span className="flex items-center gap-2 min-w-0">
              <span className="figure text-[15px] text-text-muted w-6 text-right shrink-0">{a.rank}</span>
              <span className="flex-1 min-w-0 truncate text-[14px] font-semibold text-text-primary">{a.player.name}</span>
              <PositionBadge position={a.player.position} />
            </span>
            <span className="flex flex-wrap gap-1">
              {a.tags.map((t) => <span key={t.text} className={`text-[11px] font-semibold border rounded px-1.5 py-px whitespace-nowrap ${TONE[t.tone]}`}>{t.text}</span>)}
            </span>
            {a.room && !compact && (
              <span className="text-[12px] text-text-muted truncate">
                {a.room.top
                  ? `Your ${a.player.position}s: ${a.room.top.name} (${money(a.room.top.cap)})${a.room.count > 1 ? ` +${a.room.count - 1}` : ''}${a.room.expiring ? `, ${a.room.expiring} expiring` : ''}`
                  : `No ${a.player.position} under contract`}
              </span>
            )}
          </button>
        ))}
      </div>
      )}
    </section>
  );
}
