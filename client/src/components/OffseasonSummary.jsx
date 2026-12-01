import { Panel } from './ui/Card.jsx';
import { PositionBadge } from './ui/Badge.jsx';
import { money } from '../lib/cap.js';
import { SECTIONS, headline, sectionOf } from '../lib/offseasonSummary.js';

// An offseason summary (lib/offseasonSummary.js), read-only: the same view
// in the front office and on a shared link.

const spaceText = (v) => (v == null ? '—' : v < 0 ? `${money(-v)} over` : money(v));

// Masthead figures for a summary.
export function summaryFigures(s) {
  const change = s.after.space != null && s.before.space != null ? s.after.space - s.before.space : null;
  return [
    { label: 'Cap space at the start', value: spaceText(s.before.space) },
    { label: change != null ? `Cap space now (${money(change, { sign: true })})` : 'Cap space now', value: spaceText(s.after.space) },
    { label: 'Under contract', value: s.after.roster },
    { label: `Committed for ${s.after.nextYear}`, value: money(s.after.nextCommitted) },
  ];
}

const yr = (p) => `'${String(p.year).slice(2)} R${p.round}`;

export function OffseasonSummary({ summary: s }) {
  const h = headline(s);
  const sections = SECTIONS.map((sec) => ({ ...sec, list: s.items.filter((i) => sectionOf(i) === sec.key) })).filter((sec) => sec.list.length);
  const future = s.draft?.future && (s.draft.future.got.length || s.draft.future.gave.length) ? s.draft.future : null;
  const empty = !sections.length && !s.draft;

  return (
    <div className="grid gap-5 xl:grid-cols-[minmax(0,1.5fr)_minmax(320px,1fr)] items-start">
      <div className="grid gap-5 min-w-0">
        {h && <p className="text-[15px] font-semibold text-text-primary">{h}</p>}
        {empty && (
          <Panel><p className="p-4 text-[14px] text-text-secondary">No moves yet. Re-sign, trade, sign free agents or draft a class, and they’ll show here.</p></Panel>
        )}
        {sections.map((sec) => (
          <Panel key={sec.key} title={sec.title} meta={`${sec.list.length}`}>
            <ul className="divide-y divide-[color:var(--border-subtle)]">
              {sec.list.map((i, k) => (
                <li key={k} className="flex items-baseline gap-3 px-4 py-2.5">
                  <span className="flex-1 min-w-0 text-[14px] text-text-primary">{i.text}</span>
                  {i.delta !== 0 && (
                    <span className={`text-[13px] tabular whitespace-nowrap ${i.delta > 0 ? 'text-good' : 'text-text-secondary'}`} title="Change in cap space">
                      {money(i.delta, { sign: true })}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </Panel>
        ))}
      </div>

      <div className="grid gap-5 min-w-0">
        {s.draft && (
          <Panel title="Draft class" meta={`${money(s.draft.firstYear)} on the ${s.season} cap`}>
            <ol className="divide-y divide-[color:var(--border-subtle)]">
              {s.draft.picks.map((p) => (
                <li key={p.pick} className="flex items-center gap-3 px-4 h-11">
                  <span className="figure text-[16px] w-9 text-right text-text-muted tabular">{p.pick}</span>
                  <span className="flex-1 min-w-0 truncate text-[14px] font-semibold text-text-primary">{p.name}</span>
                  {p.pos && <PositionBadge position={p.pos} />}
                </li>
              ))}
            </ol>
            {future && (
              <p className="px-4 py-2.5 text-[13px] text-text-secondary border-t border-border-subtle">
                Future picks:{' '}
                {future.got.length > 0 && <>got {future.got.map((p) => `${yr(p)} from ${p.from}`).join(', ')}</>}
                {future.got.length > 0 && future.gave.length > 0 && '; '}
                {future.gave.length > 0 && <>sent {future.gave.map((p) => `${yr(p)} to ${p.to}`).join(', ')}</>}
              </p>
            )}
          </Panel>
        )}
        {s.top.length > 0 && (
          <Panel title="Biggest cap hits" meta={String(s.season)}>
            <ol className="divide-y divide-[color:var(--border-subtle)]">
              {s.top.map((p, k) => (
                <li key={k} className="flex items-center gap-3 px-4 h-11">
                  <span className="flex-1 min-w-0 truncate text-[14px] text-text-primary">{p.name}</span>
                  {p.pos && <span className="text-[12px] text-text-muted">{p.pos}</span>}
                  <span className="text-[14px] tabular text-text-primary w-16 text-right">{money(p.cap)}</span>
                </li>
              ))}
            </ol>
          </Panel>
        )}
        {s.after.dead > 0 && (
          <p className="text-[13px] text-text-secondary">{money(s.after.dead)} in dead money on the {s.season} cap from moves made this offseason.</p>
        )}
      </div>
    </div>
  );
}
