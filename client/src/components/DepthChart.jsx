import { useMemo } from 'react';
import { Panel } from './ui/Card.jsx';
import { depthChart } from '../lib/teamNeeds.js';

// The roster as a depth chart: every starting spot with its starter and
// the next men up, graded on how they play (the same grades as team needs),
// and flagged where depth is missing. Reads the live offseason state, so it
// moves with every signing, release, trade and draft pick.

const pctl = (g) => { const v = Math.round((g ?? 0) * 100); return `${v}${v % 100 >= 11 && v % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][v % 10] || 'th'}`; };
const tone = (grade, bench) => (grade == null ? 'text-text-muted' : grade >= bench - 0.05 ? 'text-good' : grade >= bench * 0.6 ? 'text-accent' : 'text-bad');
const STATUS = {
  set: { ring: 'border-border-subtle', tag: null },
  empty: { ring: 'border-dashed border-[color:var(--error-text)]', tag: { text: 'Empty', cls: 'text-bad border-[color:var(--error-text)]' } },
};
const GROUP_TONE = { empty: 'text-bad border-[color:var(--error-text)]', thin: 'text-accent border-accent', light: 'text-text-secondary border-border-focus', set: 'text-good border-[color:var(--success-text)]' };
const GROUP_WORD = { empty: 'Empty spot', thin: 'No capable backup', light: 'Light', set: 'Deep enough' };
const UNIT_GROUPS = { offense: ['QB', 'RB', 'WR', 'TE', 'OT', 'IOL'], defense: ['EDGE', 'DT', 'LB', 'CB', 'S'] };

function Spot({ s }) {
  const st = STATUS[s.status];
  const [starter, ...backups] = s.players;
  return (
    <div className={`rounded-md border bg-panel px-2.5 py-2 min-w-0 ${st.ring}`} aria-label={`${s.label}: ${starter ? starter.name : 'no one'}${s.status !== 'set' ? `, ${s.status}` : ''}`}>
      <div className="flex items-center justify-between gap-1.5">
        <span className="text-[11px] font-bold font-semi text-text-muted tracking-wide">{s.label}</span>
        {st.tag && <span className={`text-[10.5px] font-semibold border rounded px-1 leading-4 ${st.tag.cls}`}>{st.tag.text}</span>}
      </div>
      {starter ? (
        <div className="mt-0.5">
          <div className="flex items-baseline gap-1.5 min-w-0">
            <span className="flex-1 min-w-0 truncate text-[13px] font-semibold text-text-primary">{starter.name}</span>
            <span className={`text-[11.5px] font-semibold tabular shrink-0 ${tone(starter.grade, s.bench)}`}>{starter.basis === 'rookie' ? 'R' : pctl(starter.grade)}</span>
          </div>
          <div className="text-[11px] text-text-muted truncate">
            {starter.rookie ? `Rookie, pick ${starter.pick}` : starter.lastYear ? `Signed through ${starter.lastYear}` : ''}
          </div>
        </div>
      ) : (
        <div className="mt-0.5 text-[12.5px] text-bad">No one under contract</div>
      )}
      {backups.length > 0 && (
        <ul className="mt-1 pt-1 border-t border-border-subtle grid gap-0.5">
          {backups.map((b) => (
            <li key={b.name} className="flex items-baseline gap-1.5 min-w-0 text-[11.5px]">
              <span className="flex-1 min-w-0 truncate text-text-secondary">{b.name}</span>
              <span className={`tabular shrink-0 ${tone(b.grade, s.bench)}`}>{b.basis === 'rookie' ? 'R' : pctl(b.grade)}</span>
            </li>
          ))}
        </ul>
      )}
      {starter && !backups.length && <div className="mt-1 pt-1 border-t border-border-subtle text-[11px] text-accent">No backup</div>}
      {s.leaving.length > 0 && <div className="mt-1 text-[11px] text-text-muted truncate" title={s.leaving.join(', ')}>Free agent: {s.leaving.join(', ')}</div>}
    </div>
  );
}

// Formation positions on an 8-column grid: [column, row].
const FORMATION = {
  WR1: [1, 1], LT: [2, 1], LG: [3, 1], C: [4, 1], RG: [5, 1], RT: [6, 1], TE: [7, 1], WR2: [8, 1],
  WR3: [2, 2], QB: [4, 2], RB: [4, 3],
  EDGE1: [2, 1], DT1: [3, 1], DT2: [5, 1], EDGE2: [6, 1],
  LB1: [3, 2], LB2: [5, 2], NCB: [7, 2],
  CB1: [1, 3], S1: [3, 3], S2: [5, 3], CB2: [8, 3],
};
// Phones: units in order.
const UNITS = {
  offense: [['Quarterback and backfield', ['QB', 'RB']], ['Receivers', ['WR1', 'WR2', 'WR3', 'TE']], ['Offensive line', ['LT', 'LG', 'C', 'RG', 'RT']]],
  defense: [['Defensive line', ['EDGE1', 'DT1', 'DT2', 'EDGE2']], ['Linebackers', ['LB1', 'LB2']], ['Secondary', ['CB1', 'CB2', 'NCB', 'S1', 'S2']]],
};

function Unit({ title, spots, unit, groups }) {
  const by = Object.fromEntries(spots.map((s) => [s.key, s]));
  const gs = UNIT_GROUPS[unit].map((g) => groups.find((x) => x.group === g)).filter(Boolean);
  return (
    <Panel title={title}>
      <div className="flex flex-wrap gap-1.5 px-3 pt-3" aria-label={`${title} depth by position`}>
        {gs.map((g) => (
          <span key={g.group} className={`text-[11.5px] border rounded px-1.5 py-0.5 ${GROUP_TONE[g.status]}`}
            title={`${GROUP_WORD[g.status]}. ${g.next ? `Next up: ${g.next.name} (${pctl(g.next.grade)})` : 'No one behind the starters'}`}>
            <b className="font-semibold">{g.label}</b>: {g.status === 'empty' ? `${g.starters} of ${g.spots} starters` : `${g.capable} of ${g.need} capable backup${g.need === 1 ? '' : 's'}`}
          </span>
        ))}
      </div>
      <div className="hidden lg:grid grid-cols-8 gap-2 p-3" style={{ gridTemplateRows: 'auto auto auto' }}>
        {spots.map((s) => {
          const [c, r] = FORMATION[s.key];
          return <div key={s.key} style={{ gridColumn: c, gridRow: r }}><Spot s={s} /></div>;
        })}
      </div>
      <div className="lg:hidden grid gap-3 p-3">
        {UNITS[unit].map(([name, keys]) => (
          <section key={name}>
            <h3 className="text-[12px] font-semibold text-text-muted mb-1.5">{name}</h3>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">{keys.map((k) => by[k] && <Spot key={k} s={by[k]} />)}</div>
          </section>
        ))}
      </div>
    </Panel>
  );
}

export function DepthChart({ state }) {
  const dc = useMemo(() => depthChart(state), [state]);
  if (!dc) return null;
  // Worst first: empty spots, then no capable backup, weighted by how much
  // the position matters (the needs model's weights).
  const rank = { empty: 0, thin: 1, light: 2 };
  const holes = dc.groups.filter((g) => g.status !== 'set').sort((a, b) => rank[a.status] - rank[b.status] || b.weight - a.weight);
  const empty = holes.filter((g) => g.status === 'empty');
  const thin = holes.filter((g) => g.status === 'thin');
  const light = holes.filter((g) => g.status === 'light');
  return (
    <div className="max-w-[1680px] mx-auto px-4 sm:px-6 mt-6 grid gap-5">
      <section aria-label="Depth summary" className="bg-panel border border-border-subtle rounded-lg px-4 py-3 grid gap-1">
        <h2 className="text-[15px] font-bold font-semi text-text-primary">Where depth is short</h2>
        <p className="text-[14px] text-text-primary">
          {!holes.length && 'Every position has the backups teams usually carry.'}
          {empty.length > 0 && <><b className="text-bad">Starting spots empty:</b> {empty.map((g) => g.label).join(', ')}. </>}
          {thin.length > 0 && <><b className="text-accent">No capable backup:</b> {thin.map((g) => g.label).join(', ')}. </>}
          {light.length > 0 && <><span className="text-text-secondary">Light:</span> {light.map((g) => g.label).join(', ')}.</>}
        </p>
        <p className="text-[12px] text-text-muted">
          Players under contract for {state.season}, best first in each spot, graded on how they&apos;ve played (percentile at their position; R = rookie). Green is at or above a typical starter in that spot, amber below, red well below. A capable backup is at least as good as the league&apos;s weaker backups this season; most rosters are short on depth until free agency and the draft fill it.
        </p>
      </section>
      <Unit title="Offense" spots={dc.offense} unit="offense" groups={dc.groups} />
      <Unit title="Defense" spots={dc.defense} unit="defense" groups={dc.groups} />
    </div>
  );
}
