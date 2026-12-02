import { useEffect, useMemo, useState } from 'react';
import { Panel } from './ui/Card.jsx';
import { PositionBadge } from './ui/Badge.jsx';
import { Button } from './ui/Button.jsx';
import { money } from '../lib/cap.js';
import { depthChart } from '../lib/teamNeeds.js';

// The roster as a depth chart, read three ways:
//   the field   both units lined up against each other, every starting spot
//               at its true alignment, holes outlined
//   the spot    the full depth at whatever spot is selected, with grades,
//               snaps, cap hits and contracts, and a way to go fix it
//   the ledger  every position's room plotted on one 0-100 grade line
// Grades are performance percentiles at the position (the same as team
// needs). Reads the live offseason state, so it moves with every move.

const pctl = (g) => { const v = Math.round((g ?? 0) * 100); return `${v}${v % 100 >= 11 && v % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][v % 10] || 'th'}`; };
const num = (g) => (g == null ? '—' : String(Math.round(g * 100)));
// Grade against the typical player in the spot: at or above, below, well below.
const level = (grade, bench) => (grade == null ? 'none' : grade >= bench - 0.05 ? 'good' : grade >= bench * 0.6 ? 'mid' : 'low');
// Mid-range stays neutral: goalpost yellow is the one loud color on a screen.
const TEXT = { good: 'text-good', mid: 'text-text-primary', low: 'text-bad', none: 'text-text-muted' };
const FILL = { good: 'bg-good', mid: 'bg-text-secondary', low: 'bg-bad', none: 'bg-text-muted' };
const SPOT_NAME = {
  QB: 'Quarterback', RB: 'Running back', WR1: 'Wide receiver (X)', WR2: 'Wide receiver (Z)', WR3: 'Slot receiver', TE: 'Tight end',
  LT: 'Left tackle', LG: 'Left guard', C: 'Center', RG: 'Right guard', RT: 'Right tackle',
  EDGE1: 'Edge rusher (left)', EDGE2: 'Edge rusher (right)', DT1: 'Defensive tackle', DT2: 'Defensive tackle',
  LB1: 'Linebacker', LB2: 'Linebacker', CB1: 'Cornerback', CB2: 'Cornerback', NCB: 'Nickel corner', S1: 'Safety', S2: 'Safety',
};
const BASIS = { performance: 'Play', 'snaps-worth': 'Snaps and contract', snaps: 'Snaps', market: 'Market value', rookie: 'Draft slot (rookie)', 'second-year': 'Draft slot (year two)', developing: 'Draft slot (developing)', none: 'No recent snaps' };
const lastName = (n) => { const parts = String(n).split(' '); const tail = parts.slice(1).join(' '); return /^(Jr\.?|Sr\.?|II|III|IV|V)$/.test(parts[parts.length - 1]) && parts.length > 2 ? parts.slice(1).join(' ') : tail || n; };

// Alignment on the field, as percent of width and height. Defense above the
// line of scrimmage, offense below, receivers split wide, the slot off the
// line, safeties deep.
const LOS = 55;
const SPOT_XY = {
  S1: [36, 9], S2: [64, 9],
  CB1: [6, 29], LB1: [41, 29], LB2: [59, 29], CB2: [94, 29],
  NCB: [16, 34],
  EDGE1: [27, 46.5], DT1: [42, 46.5], DT2: [58, 46.5], EDGE2: [73, 46.5],
  WR1: [6, 64], LT: [30, 64], LG: [40, 64], C: [50, 64], RG: [60, 64], RT: [70, 64], TE: [80, 64], WR2: [94, 64],
  WR3: [19, 73],
  QB: [50, 81],
  RB: [50, 94],
};

function GradeBar({ grade, bench, className = '' }) {
  const lv = level(grade, bench);
  return (
    <span className={`relative block h-1.5 rounded-full bg-text-primary/[0.08] ${className}`} aria-hidden="true">
      {grade != null && <span className={`absolute inset-y-0 left-0 rounded-full ${FILL[lv]}`} style={{ width: `${Math.max(3, Math.round(grade * 100))}%` }} />}
      <span className="absolute -top-[3px] -bottom-[3px] w-[2px] rounded-full bg-text-primary/70" style={{ left: `calc(${Math.round(bench * 100)}% - 1px)` }} />
    </span>
  );
}

// One starting spot on the field.
function Node({ s, group, selected, onSelect }) {
  const [starter, ...allBackups] = s.players;
  // Players on a reserve list aren't depth: no pip, and 'No backup' if that's all there is.
  const backups = allBackups.filter((b) => !b.out);
  const lv = starter ? level(starter.grade, s.bench) : 'none';
  const ring = s.status === 'empty' ? 'border-dashed border-[color:var(--error-text)]' : 'border-border-subtle';
  return (
    <button
      type="button"
      onClick={() => onSelect(s.key)}
      aria-pressed={selected}
      aria-label={`${s.label}: ${starter ? `${starter.name}, ${pctl(starter.grade)} percentile` : 'empty'}${backups.length ? `, ${backups.length} behind him` : ', no backup'}`}
      className={`w-full text-left rounded-md border bg-panel px-2 py-1.5 transition-[box-shadow,transform] duration-200 hover:-translate-y-px focus-visible:outline-none ${ring} ${
        selected ? 'shadow-[0_0_0_2px_var(--text-primary),0_6px_18px_-6px_rgb(0_0_0/0.45)]' : 'shadow-[0_2px_8px_-4px_rgb(0_0_0/0.35)]'
      }`}
    >
      <span className="flex items-center justify-between gap-1">
        <span className="text-[12px] font-bold font-semi text-text-secondary leading-none">{s.label}</span>
        {starter && <span className={`figure text-[15px] leading-none ${TEXT[lv]}`}>{starter.basis === 'rookie' ? 'R' : num(starter.grade)}</span>}
      </span>
      {starter ? (
        <>
          <span className="block mt-1 text-[13px] font-semibold text-text-primary truncate leading-tight">{lastName(starter.name)}{starter.out && <span className="ml-1 text-[11px] font-semibold text-bad">Out</span>}</span>
          <GradeBar grade={starter.grade} bench={s.bench} className="mt-1.5" />
          <span className="mt-1.5 flex items-center gap-1 h-3" aria-hidden="true">
            {backups.length ? backups.map((b) => (
              <span key={b.name} className={`h-1.5 flex-1 max-w-[18px] rounded-sm ${b.developing && (b.grade ?? 0) < (group?.capableLine ?? 0.3) ? 'border border-dashed border-text-primary/50' : (b.grade ?? 0) >= (group?.capableLine ?? 0.3) ? 'bg-text-primary/45' : 'bg-text-primary/[0.12]'}`} />
            )) : <span className="text-[12px] leading-none text-bad">No backup</span>}
          </span>
        </>
      ) : (
        <span className="block mt-1 text-[13px] font-semibold text-bad leading-tight">Open spot</span>
      )}
    </button>
  );
}

function Field({ dc, selected, onSelect }) {
  const groups = Object.fromEntries(dc.groups.map((g) => [g.group, g]));
  const spots = [...dc.defense, ...dc.offense];
  return (
    <div className="relative rounded-lg border border-border-subtle overflow-hidden" style={{ background: 'var(--turf)', aspectRatio: '10 / 8.2' }}>
      {/* Yard lines every five yards, hash marks, the line of scrimmage. */}
      <svg className="absolute inset-0 w-full h-full" viewBox="0 0 1000 820" preserveAspectRatio="none" aria-hidden="true">
        {Array.from({ length: 11 }, (_, i) => 30 + i * 76).map((y, i) => (
          <line key={y} x1="0" x2="1000" y1={y} y2={y} stroke="var(--turf-line)" strokeWidth={i % 2 ? 1 : 2} />
        ))}
        {Array.from({ length: 54 }, (_, i) => 15 + i * 15.2).map((y) => (
          <g key={y} stroke="var(--turf-line)" strokeWidth="1.5">
            <line x1="380" x2="394" y1={y} y2={y} /><line x1="606" x2="620" y1={y} y2={y} />
            <line x1="0" x2="12" y1={y} y2={y} /><line x1="988" x2="1000" y1={y} y2={y} />
          </g>
        ))}
        <line x1="0" x2="1000" y1={LOS * 8.2} y2={LOS * 8.2} stroke="var(--turf-mark)" strokeWidth="2" strokeDasharray="10 8" />
      </svg>
      <span className="absolute left-3 top-2.5 text-[12px] font-semibold text-text-secondary">Defense</span>
      <span className="absolute left-3 text-[12px] text-text-muted" style={{ top: `calc(${LOS}% - 22px)` }}>Line of scrimmage</span>
      <span className="absolute left-3 bottom-2.5 text-[12px] font-semibold text-text-secondary">Offense</span>
      {spots.map((s) => {
        const [x, y] = SPOT_XY[s.key];
        return (
          <div key={s.key} className="absolute" style={{ left: `${x}%`, top: `${y}%`, width: 'clamp(84px, 9.4%, 136px)', transform: 'translate(-50%, -50%)' }}>
            <Node s={s} group={groups[s.group]} selected={selected === s.key} onSelect={onSelect} />
          </div>
        );
      })}
    </div>
  );
}

// One sentence per player: what the grade rests on, snaps, money, term.
const CHART_NAME = { LCB: 'left corner', RCB: 'right corner', NB: 'nickel', FS: 'free safety', SS: 'strong safety', LT: 'left tackle', LG: 'left guard', C: 'center', RG: 'right guard', RT: 'right tackle', QB: 'quarterback', RB: 'running back', FB: 'fullback', WR: 'wide receiver', TE: 'tight end', LDE: 'left end', RDE: 'right end', LDT: 'left tackle', RDT: 'right tackle', NT: 'nose tackle', WLB: 'weak-side linebacker', MLB: 'middle linebacker', SLB: 'strong-side linebacker', LILB: 'inside linebacker', RILB: 'inside linebacker' };

const ROUNDS = ['', 'first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh'];
function developingText(p) {
  const pick = p.round ? `${p.draftYear} ${ROUNDS[p.round]}-round pick${p.pick ? ` (No. ${p.pick})` : ''}` : `${p.draftYear} undrafted signing`;
  const snaps = p.snaps ? `${Math.round(p.snaps * 100)}% of snaps${p.games ? ` in ${p.games} game${p.games === 1 ? '' : 's'}` : ''} last season` : 'barely played last season';
  return `Developing: a ${pick}, ${snaps}. Too little playing time to judge yet, so he's graded on where he was drafted`;
}

function playerLine(p, i, season, capableLine) {
  const parts = [p.basis === 'rookie' ? `Rookie, pick ${p.pick}, graded on his draft slot` : p.developing ? developingText(p) : `${pctl(p.grade)} percentile on ${BASIS[p.basis]?.toLowerCase() || 'play'}`];
  if (p.snaps != null && p.basis !== 'rookie' && !p.developing) parts.push(`${Math.round(p.snaps * 100)}% of snaps last season`);
  let line = `${parts.join(', ')}.`;
  const deal = [p.capHit ? `${money(p.capHit)} on the ${season} cap` : null, p.lastYear ? `signed through ${p.lastYear}` : null].filter(Boolean).join(', ');
  if (deal) line += ` ${deal.charAt(0).toUpperCase()}${deal.slice(1)}.`;
  if (p.spot && CHART_NAME[p.spot]) line += ` Listed ${p.spotRank ? `#${p.spotRank} ` : ''}at ${CHART_NAME[p.spot]} on his team's depth chart.`;
  if (p.out) line += ' On a reserve list (injured reserve, PUP, non-football injury or suspension), so not counted as depth.';
  else if (i > 0 && (p.grade ?? 0) < capableLine && !p.developing) line += ' Below a capable backup.';
  return line;
}

// The full depth at the selected spot.
function SpotDetail({ s, group, season, onShop }) {
  if (!s) return null;
  const capableLine = group?.capableLine ?? 0.3;
  const g = group?.label || s.group;
  const statusText = s.status === 'empty' ? 'No one under contract here'
    : group?.status === 'thin' ? `${g}: no capable backup`
      : group?.status === 'light' ? `${g}: ${group.capable} of ${group.need} capable backups`
        : `${g}: enough depth`;
  return (
    <Panel title={<span className="flex items-center gap-2"><PositionBadge position={s.group} />{SPOT_NAME[s.key] || s.label}</span>} meta={statusText}>
      <ol className="divide-y divide-[color:var(--border-subtle)]">
        {s.players.map((p, i) => {
          const lv = level(p.grade, s.bench);
          return (
            <li key={p.name} className="px-4 py-3 grid gap-1.5">
              <div className="flex items-baseline gap-2.5">
                <span className="figure text-[15px] text-text-muted w-4 text-right">{i + 1}</span>
                <span className="flex-1 min-w-0 truncate text-[14px] font-semibold text-text-primary">{p.name}{p.out && <span className="ml-2 align-middle text-[11px] font-semibold text-bad border border-[color:var(--error-text)] rounded px-1 py-px">On reserve</span>}</span>
                <span className={`figure text-[17px] ${TEXT[lv]}`}>{p.basis === 'rookie' ? 'R' : num(p.grade)}</span>
              </div>
              <div className="pl-[26px] grid gap-1.5">
                <GradeBar grade={p.grade} bench={s.bench} />
                <p className="text-[12.5px] text-text-secondary">{playerLine(p, i, season, capableLine)}</p>
              </div>
            </li>
          );
        })}
        {!s.players.length && <li className="px-4 py-4 text-[14px] text-bad">No one under contract for this spot in {season}.</li>}
        {s.leaving.length > 0 && (
          <li className="px-4 py-3 text-[13px] text-text-secondary">
            <b className="text-text-primary">Unsigned:</b> {s.leaving.join(', ')} played here last season and {s.leaving.length > 1 ? 'are free agents' : 'is a free agent'}.
          </li>
        )}
      </ol>
      <div className="px-4 py-3 border-t border-border-subtle flex flex-wrap items-center gap-2">
        <Button size="sm" variant="secondary" onClick={() => onShop(s.group)}>Find free agents at {s.group}</Button>
        <span className="text-[12px] text-text-muted">The line on each bar is a typical starter in this spot.</span>
      </div>
    </Panel>
  );
}

// One position's room on a 0-100 grade line.
function Strip({ g, onPick }) {
  const tone = (x) => level(x.grade, g.typical ?? 0.75);
  return (
    <svg viewBox="0 0 300 30" className="w-full h-[30px] block" role="img" aria-label={`${g.label}: ${g.players.map((p) => `${p.name} ${num(p.grade)}`).join(', ') || 'no one'}`}>
      <line x1="6" x2="294" y1="15" y2="15" stroke="var(--border-subtle)" strokeWidth="2" strokeLinecap="round" />
      {g.capableLine != null && <line x1={6 + g.capableLine * 288} x2={6 + g.capableLine * 288} y1="5" y2="25" stroke="var(--text-muted)" strokeWidth="1.5" strokeDasharray="3 2.5" />}
      {g.typical != null && <line x1={6 + g.typical * 288} x2={6 + g.typical * 288} y1="3" y2="27" stroke="var(--text-primary)" strokeWidth="2" />}
      {[...g.players].filter((p) => !p.out).reverse().map((p) => {
        const cx = 6 + (p.grade ?? 0) * 288;
        const t = tone(p);
        const color = t === 'good' ? 'var(--success-text)' : t === 'mid' ? 'var(--text-secondary)' : 'var(--error-text)';
        return p.starter
          ? <circle key={p.name} cx={cx} cy="15" r="5.5" fill={color} stroke="var(--bg-surface)" strokeWidth="1.5" onClick={onPick}><title>{`${p.name}: ${pctl(p.grade)} (starter)`}</title></circle>
          : <circle key={p.name} cx={cx} cy="15" r="4.5" fill="var(--bg-surface)" stroke={color} strokeWidth="2" onClick={onPick}><title>{`${p.name}: ${pctl(p.grade)} (backup)`}</title></circle>;
      })}
    </svg>
  );
}

// "0 of 2", or "2 (teams carry 1)" when there are more than teams carry.
const backupsText = (g) => (g.capable > g.need ? `${g.capable} (teams carry ${g.need})` : `${g.capable} of ${g.need}`);

const LEDGER_ORDER = ['QB', 'RB', 'WR', 'TE', 'OT', 'IOL', 'EDGE', 'DT', 'LB', 'CB', 'S'];
const STATUS_WORD = { empty: 'Starting spot open', thin: 'No capable backup', light: 'Light', set: 'Deep enough' };
const STATUS_TONE = { empty: 'text-bad', thin: 'text-bad', light: 'text-text-secondary', set: 'text-good' };

function Ledger({ dc, selectedGroup, onPickGroup }) {
  const by = Object.fromEntries(dc.groups.map((g) => [g.group, g]));
  return (
    <Panel title="Depth by position" meta="Every player at the position on one grade line">
      {/* Phones: one stacked row per position, the strip at full width. */}
      <ul className="md:hidden divide-y divide-[color:var(--border-subtle)]">
        {LEDGER_ORDER.map((k) => by[k]).filter(Boolean).map((g) => (
          <li key={g.group}>
            <button type="button" onClick={() => onPickGroup(g.group)} className={`w-full text-left px-4 py-2.5 grid gap-1 ${selectedGroup === g.group ? 'bg-text-primary/[0.04]' : ''}`}>
              <span className="flex items-center gap-2">
                <PositionBadge position={g.group} />
                <span className="flex-1 text-[14px] text-text-primary">{g.label}</span>
                <span className={`text-[13px] ${STATUS_TONE[g.status]}`}>{STATUS_WORD[g.status]}</span>
              </span>
              <Strip g={g} onPick={() => onPickGroup(g.group)} />
              <span className="text-[12px] text-text-muted">{g.starters} of {g.spots} starters, {backupsText(g)} capable backup{(g.capable > g.need ? g.capable : g.need) === 1 ? '' : 's'}</span>
            </button>
          </li>
        ))}
      </ul>
      <div className="hidden md:block overflow-x-auto">
        <table className="data-table">
          <thead>
            <tr><th>Position</th><th className="num">Starters</th><th className="num">Capable backups</th><th className="w-[40%] min-w-[220px]">Room</th><th>Depth</th></tr>
          </thead>
          <tbody>
            {LEDGER_ORDER.map((k) => by[k]).filter(Boolean).map((g) => (
              <tr key={g.group} onClick={() => onPickGroup(g.group)} className={`cursor-pointer ${selectedGroup === g.group ? 'bg-text-primary/[0.04]' : ''}`}>
                <td><button type="button" onClick={() => onPickGroup(g.group)} className="flex items-center gap-2 text-left"><PositionBadge position={g.group} /><span className="text-text-primary">{g.label}</span></button></td>
                <td className="num">{g.starters} of {g.spots}</td>
                <td className="num">{backupsText(g)}</td>
                <td><Strip g={g} onPick={() => onPickGroup(g.group)} /></td>
                <td className={`whitespace-nowrap ${STATUS_TONE[g.status]}`}>{STATUS_WORD[g.status]}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="px-4 py-2.5 text-[12px] text-text-muted border-t border-border-subtle flex flex-wrap gap-x-5 gap-y-1">
        <span className="inline-flex items-center gap-1.5"><svg width="12" height="12" aria-hidden="true"><circle cx="6" cy="6" r="5" fill="var(--text-secondary)" /></svg>Starter</span>
        <span className="inline-flex items-center gap-1.5"><svg width="12" height="12" aria-hidden="true"><circle cx="6" cy="6" r="4" fill="none" stroke="var(--text-secondary)" strokeWidth="2" /></svg>Backup</span>
        <span className="inline-flex items-center gap-1.5"><svg width="10" height="14" aria-hidden="true"><line x1="5" x2="5" y1="0" y2="14" stroke="var(--text-primary)" strokeWidth="2" /></svg>Typical starter</span>
        <span className="inline-flex items-center gap-1.5"><svg width="10" height="14" aria-hidden="true"><line x1="5" x2="5" y1="0" y2="14" stroke="var(--text-muted)" strokeWidth="1.5" strokeDasharray="3 2.5" /></svg>Capable backup</span>
        <span>Grades are percentiles at the position on how players have played (snaps and contract for the offensive line).</span>
      </p>
    </Panel>
  );
}

// Phones: one unit at a time, spots as a tappable grid.
function PhoneSpots({ dc, unit, selected, onSelect }) {
  const groups = Object.fromEntries(dc.groups.map((g) => [g.group, g]));
  const order = unit === 'offense' ? ['QB', 'RB', 'WR1', 'WR2', 'WR3', 'TE', 'LT', 'LG', 'C', 'RG', 'RT'] : ['EDGE1', 'DT1', 'DT2', 'EDGE2', 'LB1', 'LB2', 'CB1', 'CB2', 'NCB', 'S1', 'S2'];
  const by = Object.fromEntries(dc[unit].map((s) => [s.key, s]));
  return (
    <div className="grid grid-cols-2 gap-2">
      {order.map((k) => by[k] && <Node key={k} s={by[k]} group={groups[by[k].group]} selected={selected === k} onSelect={onSelect} />)}
    </div>
  );
}

// The 53-man roster: how many the team keeps at each position against
// what teams carry, and who doesn't make it.
const ROSTER_LABEL = { OT: 'OT', IOL: 'IOL', EDGE: 'EDGE', DT: 'DT', LS: 'LS' };
const STATUS_TEXT = { short: 'Short', light: 'Light', deep: 'Deep', set: '' };
function RosterPanel({ roster, groups, season, onPick }) {
  const [open, setOpen] = useState(false);
  if (!roster) return null;
  const depth = Object.fromEntries((groups || []).map((g) => [g.group, g]));
  return (
    <section aria-labelledby="roster-h" className="bg-panel border border-border-subtle rounded-lg">
      <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 px-4 pt-3">
        <h2 id="roster-h" className="text-[17px] font-bold font-semi text-text-primary">
          53-man roster <span className="figure text-[20px] tabular ml-1">{roster.size}</span><span className="text-text-muted text-[15px]"> / 53</span>
        </h2>
        <p className="text-[13px] text-text-secondary">
          {roster.open ? `${roster.open} open spot${roster.open === 1 ? '' : 's'} to fill in free agency and the draft.` : 'Full.'}
          {roster.outside.length > 0 && ` ${roster.outside.length} under contract wouldn’t make it.`}
          {roster.reserve.length > 0 && ` ${roster.reserve.length} on a reserve list, not counted.`}
        </p>
      </div>
      <ul className="grid grid-cols-4 sm:grid-cols-7 xl:grid-cols-[repeat(14,minmax(0,1fr))] gap-px mt-3 border-t border-border-subtle bg-[color:var(--border-subtle)]" aria-label={`Players kept at each position, ${season}`}>
        {roster.groups.map((g) => {
          const d = depth[g.group];
          const dots = Math.max(g.high, g.count);
          const click = d ? () => onPick(g.group) : undefined;
          const Tag = click ? 'button' : 'div';
          return (
            <li key={g.group} className="bg-panel">
              <Tag type={click ? 'button' : undefined} onClick={click} className={`w-full h-full text-left px-2.5 py-2 grid gap-1 ${click ? 'hover:bg-text-primary/[0.04]' : ''}`}
                aria-label={`${g.group}: ${g.count} kept; teams carry ${g.low} to ${g.high}, usually ${g.typical}${STATUS_TEXT[g.status] ? `. ${STATUS_TEXT[g.status]}` : ''}`}>
                <span className="flex items-baseline justify-between gap-1">
                  <span className="text-[12px] font-bold text-text-secondary">{ROSTER_LABEL[g.group] || g.group}</span>
                  <span className={`figure text-[17px] tabular leading-none ${g.status === 'short' ? 'text-bad' : 'text-text-primary'}`}>{g.count}</span>
                </span>
                <span className="flex gap-[3px]" aria-hidden="true">
                  {Array.from({ length: dots }, (_, i) => (
                    <span key={i} className={`h-1.5 flex-1 max-w-[9px] rounded-[1px] ${i < g.count ? (i >= g.typical ? 'bg-text-primary/35' : 'bg-text-primary/75') : i < g.typical ? 'border border-text-primary/50' : 'border border-dashed border-text-primary/20'}`} />
                  ))}
                </span>
                <span className={`text-[11px] leading-tight ${g.status === 'short' ? 'text-bad font-semibold' : 'text-text-muted'}`}>
                  {STATUS_TEXT[g.status] ? `${STATUS_TEXT[g.status]} · ` : ''}usually {g.typical}
                </span>
              </Tag>
            </li>
          );
        })}
      </ul>
      <div className="px-4 py-2 border-t border-border-subtle flex flex-wrap items-center gap-x-4 gap-y-1">
        <p className="flex-1 min-w-[260px] text-[12px] text-text-muted">
          Teams&apos; Week 1 rosters, 2023&ndash;2026: solid marks are what teams usually keep, dashed the most they carry. Kept here: this year&apos;s first three rounds, anyone too costly to cut, the fewest each position needs, then the best players left.
        </p>
        {roster.outside.length > 0 && (
          <button type="button" className="text-[13px] text-accent underline" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
            {open ? 'Hide' : 'Show'} who misses the cut
          </button>
        )}
      </div>
      {open && roster.outside.length > 0 && (
        <ul className="px-4 pb-3 grid gap-1 sm:grid-cols-2 xl:grid-cols-3 text-[13px]">
          {roster.outside.map((o) => (
            <li key={o.name} className="flex items-baseline gap-2">
              <span className="text-[11px] font-bold text-text-muted w-9">{o.group}</span>
              <span className="text-text-primary">{o.name}</span>
              <span className="text-text-muted">{o.reason === 'position' ? `· more ${o.group}s than teams carry` : '· beaten out for the last spots'}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function DepthChart({ state, onShop }) {
  const dc = useMemo(() => depthChart(state), [state]);
  const all = useMemo(() => (dc ? [...dc.offense, ...dc.defense] : []), [dc]);
  // Open on the worst hole: an empty spot, else the first spot of the most
  // important group with no capable backup.
  const worst = useMemo(() => {
    if (!dc) return null;
    const empty = all.find((s) => s.status === 'empty');
    if (empty) return empty.key;
    const thin = [...dc.groups].filter((g) => g.status === 'thin').sort((a, b) => b.weight - a.weight)[0];
    return (thin && all.find((s) => s.group === thin.group)?.key) || 'QB';
  }, [dc, all]);
  const [selected, setSelected] = useState(null);
  const [unit, setUnit] = useState('offense');
  useEffect(() => { if (!selected || !all.some((s) => s.key === selected)) setSelected(worst); }, [worst, all, selected]);
  if (!dc) return null;
  const spot = all.find((s) => s.key === selected) || all[0];
  const group = dc.groups.find((g) => g.group === spot?.group);
  const pickGroup = (g) => { const s = all.find((x) => x.group === g); if (s) { setSelected(s.key); setUnit(dc.offense.includes(s) ? 'offense' : 'defense'); } };

  const rank = { empty: 0, thin: 1, light: 2 };
  const holes = dc.groups.filter((g) => g.status !== 'set').sort((a, b) => rank[a.status] - rank[b.status] || b.weight - a.weight);

  return (
    <div className="max-w-[1680px] mx-auto px-4 sm:px-6 mt-6 grid gap-5">
      <RosterPanel roster={dc.roster} groups={dc.groups} season={state.season} onPick={pickGroup} />

      <section aria-labelledby="depth-h" className="flex flex-wrap items-baseline gap-x-4 gap-y-2">
        <h2 id="depth-h" className="text-[17px] font-bold font-semi text-text-primary">Where depth is short</h2>
        {holes.length ? (
          <ul className="flex flex-wrap gap-1.5" aria-label="Positions short on depth, worst first">
            {holes.map((g) => (
              <li key={g.group}>
                <button type="button" onClick={() => pickGroup(g.group)}
                  className={`text-[13px] rounded border px-2 h-7 inline-flex items-center gap-1.5 hover:bg-text-primary/[0.05] ${g.status === 'empty' ? 'border-[color:var(--error-text)] text-bad' : g.status === 'thin' ? 'border-text-primary/40 text-text-primary' : 'border-border-subtle text-text-secondary'}`}>
                  <b className="font-semibold">{g.label}</b>
                  <span>{g.status === 'empty' ? 'open spot' : g.status === 'thin' ? 'no capable backup' : 'light'}</span>
                </button>
              </li>
            ))}
          </ul>
        ) : <span className="text-[14px] text-good">Every position has the backups teams usually carry.</span>}
        <p className="basis-full text-[12.5px] text-text-muted max-w-[90ch]">
          The 53 below, with anyone on a reserve list shown out. Most rosters are short on depth until free agency and the draft fill it; a capable backup is at least as good as the league&apos;s weaker backups this season.
        </p>
      </section>

      {/* Desktop: the field with the selected spot beside it. */}
      <div className="hidden lg:grid gap-5 xl:grid-cols-[minmax(0,1fr)_380px] items-start">
        <Field dc={dc} selected={spot?.key} onSelect={setSelected} />
        <SpotDetail s={spot} group={group} season={state.season} onShop={onShop} />
      </div>

      {/* Phones and tablets: one unit at a time. */}
      <div className="lg:hidden grid gap-4">
        <div className="seg self-start" role="group" aria-label="Unit">
          <button type="button" aria-pressed={unit === 'offense'} onClick={() => setUnit('offense')}>Offense</button>
          <button type="button" aria-pressed={unit === 'defense'} onClick={() => setUnit('defense')}>Defense</button>
        </div>
        <PhoneSpots dc={dc} unit={unit} selected={spot?.key} onSelect={setSelected} />
        <SpotDetail s={spot} group={group} season={state.season} onShop={onShop} />
      </div>

      <Ledger dc={dc} selectedGroup={spot?.group} onPickGroup={pickGroup} />
    </div>
  );
}
