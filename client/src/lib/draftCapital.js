// Draft-capital math for the Front Office and League views. Pure functions
// over the draft order (/api/draft-order?round=all) and the consensus board
// (/api/players). Pick values come from the same trade chart the simulator
// uses for trades, so these numbers agree with the draft room.
import VALUES from './tradeValues2026.json';
import { normalizePos } from './botPicker.js';
import { teamName } from './teams.js';

const VALUE_BY_PICK = new Map(VALUES.map((v) => [v.pick, v.value]));
export const pickValue = (pickNumber) => VALUE_BY_PICK.get(pickNumber) ?? 1;

// "New York Jets (via IND)" → "IND"
export const viaOf = (teamName) => teamName?.match(/\(via ([A-Z]{2,3})\)/)?.[1] || null;

export function teamPicks(order, team) {
  return (order || [])
    .filter((r) => r.team === team)
    .map((r) => ({ ...r, round: r.round ?? 1, via: viaOf(r.team_name), value: pickValue(r.pick_number) }));
}

// The draft order after an offseason's pick trades: picks traded in become
// the team's, picks traded away belong to the partner (with its needs).
export function applyPickTrades(order, team, picksIn = [], picksOut = [], pickOwner = {}) {
  if (!order || (!picksIn.length && !picksOut.length && !Object.keys(pickOwner).length)) return order;
  const needs = new Map();
  for (const r of order) if (!needs.has(r.team) && Array.isArray(r.team_needs) && r.team_needs.length) needs.set(r.team, r.team_needs);
  const ins = new Set(picksIn.map((p) => p.pick));
  const outs = new Map(picksOut.map((p) => [p.pick, p.to]));
  return order.map((r) => {
    // A pick that changed hands between other teams after you traded it.
    const held = pickOwner[r.pick_number]?.team;
    if (held && held !== team && held !== r.team && !ins.has(r.pick_number)) {
      return { ...r, team: held, team_name: `${teamName(held)} (via ${r.team})`, team_needs: needs.get(held) ?? r.team_needs };
    }
    if (ins.has(r.pick_number) && r.team !== team) {
      return { ...r, team, team_name: `${teamName(team)} (via ${r.team})`, team_needs: needs.get(team) ?? r.team_needs };
    }
    const to = outs.get(r.pick_number);
    if (to && r.team === team) {
      return { ...r, team: to, team_name: `${teamName(to)} (via ${team})`, team_needs: needs.get(to) ?? r.team_needs };
    }
    return r;
  });
}

// Total chart value per team, ranked (1 = most capital).
export function capitalTable(order) {
  const totals = new Map();
  for (const r of order || []) totals.set(r.team, (totals.get(r.team) || 0) + pickValue(r.pick_number));
  const rows = [...totals.entries()].map(([team, value]) => ({ team, value })).sort((a, b) => b.value - a.value);
  rows.forEach((r, i) => { r.rank = i + 1; });
  return rows;
}

export function teamNeeds(order, team) {
  const row = (order || []).find((r) => r.team === team && Array.isArray(r.team_needs) && r.team_needs.length);
  return row ? row.team_needs.map((n) => String(n).toUpperCase()) : [];
}

// Highest-ranked consensus prospect at one of the team's top-3 needs who is
// ranked at or after (pick − 3), i.e. a realistic fit around that pick.
export function needFit(players, needs, pickNumber, taken = new Set()) {
  const top = new Set(needs.slice(0, 3).map(normalizePos));
  if (!top.size) return null;
  const floor = Math.max(1, pickNumber - 3);
  return (players || []).find((p) =>
    p.consensus_rank != null && p.consensus_rank >= floor && !taken.has(p.id) && top.has(normalizePos(p.position))
  ) || null;
}

// How many consensus top-100 prospects play each position.
export function supplyByPosition(players, limit = 100) {
  const out = new Map();
  for (const p of players || []) {
    if (p.consensus_rank == null || p.consensus_rank > limit) continue;
    const k = normalizePos(p.position);
    out.set(k, (out.get(k) || 0) + 1);
  }
  return out;
}

export const ordinal = (n) => {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
};
