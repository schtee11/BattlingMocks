// A finished (or in-progress) offseason as a fixed summary: what a shared
// link shows. It's computed here, where the engine runs, and stored as-is,
// so a shared page reads the same after later contract-data updates.
import { capTotals, initialState, replay } from './offseason.js';
import { teamName } from './teams.js';

export const SUMMARY_VERSION = 1;
const SECTION = { resign: 'kept', tag: 'kept', sign: 'signed', release: 'cap', restructure: 'cap', extend: 'cap', trade: 'trades' };

export function summarize(cap, save, at = new Date().toISOString()) {
  const start = initialState(cap);
  const before = capTotals(start);
  const { state, ledger, totals } = replay(cap, save.moves || []);
  const season = state.season;
  const items = ledger
    .filter((l) => !l.error && SECTION[l.move.type])
    .map((l) => ({ type: l.move.type, text: l.label, delta: Math.round(l.delta) }));
  const draftMove = ledger.find((l) => !l.error && l.move.type === 'draft')?.move;
  const draft = state.drafted && draftMove ? {
    count: state.drafted.count,
    firstYear: Math.round(state.drafted.firstYear),
    picks: draftMove.picks.map((p) => ({ pick: p.pick, round: p.round, name: p.name, pos: p.pos || '' })),
    future: state.drafted.future || { got: [], gave: [] },
  } : null;
  const top = state.players
    .map((p) => ({ name: p.name, pos: p.pos || '', cap: Math.round(p.cap[season]?.cap || 0) }))
    .filter((p) => p.cap > 0)
    .sort((a, b) => b.cap - a.cap)
    .slice(0, 5);
  return {
    v: SUMMARY_VERSION,
    team: state.team || cap.team,
    season,
    name: save.name,
    at,
    capLimit: state.capLimit ?? null,
    before: { space: before.capSpace, roster: before.underContract },
    after: {
      space: totals.capSpace,
      roster: totals.underContract,
      dead: Math.round(totals.dead || 0),
      nextYear: season + 1,
      nextCommitted: Math.round(totals.future?.[season + 1] || 0),
    },
    items,
    draft,
    top,
  };
}

// Sections in reading order, for the page and the text recap.
export const SECTIONS = [
  { key: 'kept', title: 'Kept' },
  { key: 'signed', title: 'Signed in free agency' },
  { key: 'trades', title: 'Trades' },
  { key: 'cap', title: 'Contract moves' },
];
export const sectionOf = (item) => SECTION[item.type];

const m = (v) => {
  const a = Math.abs(v || 0);
  return a >= 1e6 ? `$${(a / 1e6).toFixed(1)}M` : `$${Math.round(a / 1e3)}K`;
};
const space = (v) => (v == null ? '—' : v < 0 ? `${m(v)} over` : m(v));

// One line of counts: "3 kept · 2 signed · 1 trade · 10 rookies".
export function headline(s) {
  const n = (k) => s.items.filter((i) => sectionOf(i) === k).length;
  const parts = [];
  if (n('kept')) parts.push(`${n('kept')} kept`);
  if (n('signed')) parts.push(`${n('signed')} signed`);
  if (n('trades')) parts.push(`${n('trades')} trade${n('trades') === 1 ? '' : 's'}`);
  if (n('cap')) parts.push(`${n('cap')} contract move${n('cap') === 1 ? '' : 's'}`);
  if (s.draft) parts.push(`${s.draft.count} rookie${s.draft.count === 1 ? '' : 's'}`);
  return parts.join(' · ');
}

// Plain-text recap for pasting into a chat or a forum post.
export function summaryText(s, url = null) {
  const lines = [`${teamName(s.team)} ${s.season} offseason: ${s.name}`];
  lines.push(`Cap space: ${space(s.before.space)} → ${space(s.after.space)}`);
  const h = headline(s);
  if (h) lines.push(h);
  for (const sec of SECTIONS) {
    const list = s.items.filter((i) => sectionOf(i) === sec.key);
    if (!list.length) continue;
    lines.push('', `${sec.title}:`);
    for (const i of list) lines.push(`- ${i.text}`);
  }
  if (s.draft) {
    lines.push('', `Draft class (${m(s.draft.firstYear)} on the ${s.season} cap):`);
    for (const p of s.draft.picks) lines.push(`- #${p.pick} ${p.name}${p.pos ? `, ${p.pos}` : ''}`);
  }
  if (url) lines.push('', url);
  return lines.join('\n');
}
