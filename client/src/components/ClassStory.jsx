import { PlayerHeadshot } from './ui/PlayerHeadshot.jsx';
import { PositionBadge } from './ui/Badge.jsx';
import { money } from '../lib/cap.js';

// The class, told pick by pick: the read on each pick when it was made,
// who he joins at the position and (in an offseason) what he costs. A
// short summary on top: best value, biggest reach, needs filled and open.
const TONE = { good: 'text-good border-[color:var(--success-text)]', bad: 'text-bad border-[color:var(--error-text)]', muted: 'text-text-secondary border-border-subtle', accent: 'text-accent border-accent' };
const yr = (p) => `'${String(p.year).slice(2)} R${p.round}`;

function Chip({ tone = 'muted', children }) {
  return <span className={`text-[11px] font-semibold border rounded px-1.5 py-px whitespace-nowrap ${TONE[tone]}`}>{children}</span>;
}

function roomLine(room, pos) {
  if (!room) return null;
  if (!room.top) return `First ${pos} under contract`;
  const others = room.count - 1;
  return `Joins ${room.top.name} (${money(room.top.cap)})${others > 0 ? ` and ${others} other${others === 1 ? '' : 's'}` : ''}${room.expiring ? `, ${room.expiring} expiring` : ''}`;
}

export function ClassStory({ story, season, futureMoves, roundLabels = {} }) {
  if (!story?.rows.length) return null;
  const { rows, best, reach, filled, open, firstYear, capLeft } = story;
  const future = futureMoves && (futureMoves.got.length || futureMoves.gave.length) ? futureMoves : null;
  let lastRound = null;

  return (
    <section aria-labelledby="class-story-h" className="grid gap-3">
      <h3 id="class-story-h" className="sr-only">Your class, pick by pick</h3>
      <dl className="grid gap-x-6 gap-y-2 sm:grid-cols-2 rounded-lg border border-border-subtle bg-panel p-3 text-[13px]">
        {best && (
          <div><dt className="text-text-muted text-[12px]">Best value</dt>
            <dd className="text-text-primary"><b>{best.player.name}</b>, ranked #{best.player.rank} at pick {best.pick}</dd></div>
        )}
        {reach && (
          <div><dt className="text-text-muted text-[12px]">Biggest reach</dt>
            <dd className="text-text-primary"><b>{reach.player.name}</b>, ranked #{reach.player.rank} at pick {reach.pick}</dd></div>
        )}
        {(filled.length > 0 || open.length > 0) && (
          <div><dt className="text-text-muted text-[12px]">Top needs</dt>
            <dd className="text-text-primary">
              {filled.length > 0 && <>Filled {filled.join(', ')}</>}
              {filled.length > 0 && open.length > 0 && ' · '}
              {open.length > 0 && <span className="text-bad">still open: {open.join(', ')}</span>}
            </dd></div>
        )}
        {firstYear != null && (
          <div><dt className="text-text-muted text-[12px]">On the {season} cap</dt>
            <dd className="text-text-primary tabular">{money(firstYear)} for the class
              {capLeft != null && <> · <b className={capLeft < 0 ? 'text-bad' : ''}>{capLeft < 0 ? `${money(-capLeft)} over` : `${money(capLeft)} left`}</b></>}
            </dd></div>
        )}
        {future && (
          <div className="sm:col-span-2"><dt className="text-text-muted text-[12px]">Future picks</dt>
            <dd className="text-text-primary">
              {futureMoves.got.length > 0 && <>Got {futureMoves.got.map((p) => `${yr(p)} from ${p.from}`).join(', ')}</>}
              {futureMoves.got.length > 0 && futureMoves.gave.length > 0 && ' · '}
              {futureMoves.gave.length > 0 && <>Sent {futureMoves.gave.map((p) => `${yr(p)} to ${p.to}`).join(', ')}</>}
            </dd></div>
        )}
      </dl>

      <ol className="grid gap-2">
        {rows.map((r) => {
          const header = r.round !== lastRound;
          lastRound = r.round;
          const room = roomLine(r.room, r.player.position);
          return (
            <li key={r.pick} className="grid gap-2">
              {header && (
                <div className="flex items-center gap-3 mt-1">
                  <span className="font-display text-xs font-semibold text-text-muted">{roundLabels[r.round] || `Round ${r.round}`} Round</span>
                  <span className="flex-1 h-px bg-border-subtle" />
                </div>
              )}
              <article className="flex items-start gap-3 p-2.5 rounded-lg border border-border-subtle bg-panel" aria-label={`Pick ${r.pick}, ${r.player.name}`}>
                <span className="shrink-0 w-10 text-right pt-0.5">
                  <span className="block font-mono text-[11px] text-text-muted">Pick</span>
                  <span className="block font-mono text-[14px] font-bold text-text-primary tabular">{r.pick}</span>
                </span>
                <PlayerHeadshot url={r.player.headshot_url} name={r.player.name} position={r.player.position} size="sm" />
                <div className="flex-1 min-w-0 grid gap-1">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="text-[14px] font-semibold text-text-primary truncate">{r.player.name}</span>
                    <PositionBadge position={r.player.position} />
                    {r.player.school && <span className="text-[12px] text-text-muted truncate hidden sm:inline">{r.player.school}</span>}
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {r.reaction && <Chip tone={r.reaction.tone}>{r.reaction.value}{Number.isFinite(r.player.rank) ? `: ranked #${r.player.rank}` : ''}</Chip>}
                    {r.reaction?.need && <Chip tone="accent">Fills {r.reaction.need}</Chip>}
                  </div>
                  {(room || r.cost) && (
                    <p className="text-[12px] text-text-secondary">
                      {room}
                      {room && r.cost && ' · '}
                      {r.cost && <span className="tabular">{money(r.cost.firstYear)} on the {season} cap{r.capAfter != null && <>, {r.capAfter < 0 ? `${money(-r.capAfter)} over after` : `${money(r.capAfter)} left after`}</>}</span>}
                    </p>
                  )}
                </div>
              </article>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
