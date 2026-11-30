// Team needs from the live offseason roster.
//
// Each position has a number of starting spots. The players under contract
// for the season fill them best first, and each spot is rated 0..1: pay
// against a solid starter's pay at the position (about 45% of the franchise
// tag figure), rookie-deal players by where they were drafted, everyone
// discounted past 30. A position's need is how far its spots fall short,
// plus a little for starters whose deals end after this season, plus the
// scouting needs list as a tiebreaker. Because it reads the offseason
// state, needs move with every signing, release, trade and draft pick.
import { capPos } from './cap.js';

export const STARTERS = { QB: 1, RB: 1, WR: 3, TE: 1, OT: 2, IOL: 3, EDGE: 2, DT: 2, LB: 2, CB: 3, S: 2 };
const TAG_KEY = { QB: 'QB', RB: 'RB', WR: 'WR', TE: 'TE', OT: 'OL', IOL: 'OL', EDGE: 'DE', DT: 'DT', LB: 'LB', CB: 'CB', S: 'S' };
const ROOKIE_Q = [0, 0.8, 0.6, 0.45, 0.3, 0.2, 0.15, 0.1];

function quality(p, group, season, tags) {
  const tag = tags?.[TAG_KEY[group]];
  let q = tag ? Math.min(1, (p.apy || 0) / (0.45 * tag)) ** 0.7 : 0.5;
  const round = p.rookie ? p.round : p.draft?.year && p.signed === p.draft.year ? p.draft.round : null;
  if (round) q = Math.max(q, ROOKIE_Q[round] ?? 0.1);
  const age = p.rookie ? 22 : p.draft?.year ? 22 + (season - p.draft.year) : null;
  const peak = group === 'QB' ? 34 : 30;
  if (age != null && age > peak) q *= Math.max(0.5, 1 - 0.1 * (age - peak));
  return q;
}

// state: offseason state. scouting: the server's needs list, best first.
export function rosterNeeds(state, scouting = []) {
  if (!state) return [];
  const { season, tagEstimates: tags } = state;
  const byGroup = new Map(Object.keys(STARTERS).map((g) => [g, []]));
  for (const p of state.players) {
    if (!p.cap?.[season]) continue;
    const g = capPos(p.pos);
    if (byGroup.has(g)) byGroup.get(g).push({ p, q: quality(p, g, season, tags) });
  }
  const scout = scouting.map((n) => capPos(n));
  const out = [];
  for (const [g, list] of byGroup) {
    const n = STARTERS[g];
    const top = list.sort((a, b) => b.q - a.q).slice(0, n);
    const filled = top.reduce((a, x) => a + x.q, 0) / n;
    const expiring = top.filter((x) => x.p.lastYear === season).length / n;
    const idx = scout.indexOf(g);
    const score = (1 - filled) + 0.1 * expiring + (idx >= 0 && idx < 5 ? 0.12 * (1 - idx / 5) : 0);
    const weak = top.filter((x) => x.q < 0.45).length + (n - top.length);
    let note;
    if (top.length < n) note = `${top.length} of ${n} starting spots filled`;
    else if (weak) note = n === 1 ? 'Starter is low-cost or aging' : `${weak} of ${n} starters are low-cost or aging`;
    else if (expiring) note = `Starter${expiring * n > 1 ? 's' : ''} out of contract after ${season}`;
    else note = 'Set';
    out.push({ pos: g, score: Math.round(score * 100) / 100, filled, have: top.length, of: n, note, starters: top.map((x) => x.p.name) });
  }
  return out.sort((a, b) => b.score - a.score);
}

export const needNames = (needs, n = 5) => needs.slice(0, n).map((x) => x.pos);
