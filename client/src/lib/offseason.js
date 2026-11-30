// Offseason move engine (GM Desk Phase 2).
//
// A save is an ordered log of moves. The cap state is never stored: it is
// rebuilt by replaying the log over the season's contracts (the
// /api/teams/:id/cap response). Undo is a shorter log; a move that no longer
// fits after an earlier one is removed (say, restructuring a player you then
// cut first) is kept in the log but flagged and skipped.
//
// Cap rules modelled, simplified from the CBA:
// - Only the 51 largest cap numbers count in the offseason; dead money
//   counts in full on top.
// - Releasing a player accelerates all remaining bonus proration (including
//   void years) and the guaranteed part of remaining salary into this
//   season. A post-June 1 release (two per team) leaves only this season's
//   share now and pushes the rest to next season.
// - A restructure turns base salary above the floor into a signing bonus,
//   prorated over up to five remaining contract years.
// - An extension adds years at a new average, with a signing bonus prorated
//   over up to five years; it can also convert this season's salary.
// - Re-signing a pending free agent builds a flat contract: base salary each
//   year plus the bonus prorated over up to five years.
// - One franchise tag: a one-year, fully guaranteed deal at the larger of
//   the position's tag figure and 120% of the player's last cap number.
// - One draft class: each pick signs a four-year rookie-scale deal
//   (rookieScale.js).

import { rookieContract } from './rookieScale.js';

export const SALARY_FLOOR = 1_300_000; // lowest base a veteran can be cut to
export const MAX_PRORATION_YEARS = 5;
export const POST_JUNE1_LIMIT = 2;
export const TOP_51 = 51;

const TAG_GROUP = {
  QB: 'QB', RB: 'RB', FB: 'RB', WR: 'WR', TE: 'TE',
  LT: 'OL', LG: 'OL', C: 'OL', RG: 'OL', RT: 'OL', OL: 'OL', OT: 'OL', IOL: 'OL', G: 'OL',
  IDL: 'DT', DT: 'DT', ED: 'DE', EDGE: 'DE', DE: 'DE', LB: 'LB', ILB: 'LB', OLB: 'LB',
  CB: 'CB', S: 'S', FS: 'S', SS: 'S', K: 'KP', P: 'KP',
};
export const tagGroup = (pos) => TAG_GROUP[String(pos || '').toUpperCase()] || null;

export const playerKey = (p) => (p.id != null ? String(p.id) : p.name);
const round = (v) => Math.round(v);
const proration = (y) => (y?.bonus || 0) + (y?.option || 0);
// Guaranteed salary that isn't already proration: OTC's per-year guarantee
// can include bonus cash, so cap it at the salary items.
const gtdSalary = (y) => Math.min(y?.gtd || 0, (y?.base || 0) + (y?.roster || 0));
const yearsOf = (p, season) => Object.keys(p.cap).map(Number).filter((y) => y >= season).sort((a, b) => a - b);

function clone(state) {
  return {
    ...state,
    players: state.players.map((p) => ({ ...p, cap: Object.fromEntries(Object.entries(p.cap).map(([y, v]) => [y, { ...v }])), moves: [...(p.moves || [])] })),
    pending: [...state.pending],
    dead: { ...state.dead },
    deadItems: [...state.deadItems],
  };
}

export function initialState(cap) {
  return {
    team: cap.team,
    season: cap.season,
    capLimit: cap.cap_limit,
    tagEstimates: cap.tag_estimates || {},
    players: cap.players.map((p) => ({ ...p, moves: [] })),
    pending: [...cap.pending_free_agents],
    dead: {},
    deadItems: [],
    postJune1Used: 0,
    tagUsed: false,
    drafted: null,
  };
}

// Cap totals for a state.
export function capTotals(state) {
  const { season, capLimit } = state;
  const counts = state.players.map((p) => p.cap[season]?.cap || 0).filter(Boolean).sort((a, b) => b - a);
  const top51 = counts.slice(0, TOP_51).reduce((a, b) => a + b, 0);
  const deadNow = state.dead[season] || 0;
  const committed = top51 + deadNow;
  const future = {};
  for (const y of [season + 1, season + 2]) {
    future[y] = state.players.reduce((a, p) => a + (p.cap[y]?.cap || 0), 0) + (state.dead[y] || 0);
  }
  return {
    top51,
    dead: deadNow,
    committed,
    capSpace: capLimit != null ? capLimit - committed : null,
    underContract: state.players.filter((p) => p.cap[season]).length,
    future,
  };
}

// --- per-move math (also used by the move dialog previews) ----------------

export function releaseImpact(p, season, postJune1 = false) {
  const years = yearsOf(p, season);
  const remaining = years.length;
  if (p.est) {
    // No yearly breakdown: assume guarantees are spread evenly over the deal.
    const share = p.years ? Math.min(1, remaining / p.years) : 1;
    const dead = round((p.gtd || 0) * share);
    const nowPart = postJune1 && remaining > 1 ? round(dead / remaining) : dead;
    return { now: nowPart, next: dead - nowPart, estimate: true };
  }
  const allPror = years.reduce((a, y) => a + proration(p.cap[y]), 0) + (p.void || 0);
  const allGtd = years.reduce((a, y) => a + gtdSalary(p.cap[y]), 0);
  if (!postJune1) return { now: allPror + allGtd, next: 0, estimate: false };
  const cur = p.cap[season];
  const now = proration(cur) + gtdSalary(cur);
  return { now, next: allPror + allGtd - now, estimate: false };
}

export function restructureRoom(p, season) {
  if (p.est) return { max: 0, years: 0, reason: 'No yearly breakdown for this contract yet' };
  const years = yearsOf(p, season).length;
  if (years < 2) return { max: 0, years, reason: 'Final contract year: nothing to spread a bonus over' };
  const max = Math.max(0, (p.cap[season]?.base || 0) - SALARY_FLOOR);
  if (!max) return { max: 0, years, reason: 'Base salary is already at the floor' };
  return { max, years: Math.min(MAX_PRORATION_YEARS, years), reason: null };
}

export function tagCost(fa, tagEstimates) {
  const g = tagGroup(fa.pos);
  const base = g ? tagEstimates?.[g] || 0 : 0;
  return Math.max(base, round((fa.capLast || 0) * 1.2));
}

// Flat contract: equal base salary each year, bonus prorated up to 5 years.
function buildYears(season, years, apy, bonus) {
  const n = Math.min(MAX_PRORATION_YEARS, years);
  const per = round(bonus / n);
  const base = Math.max(SALARY_FLOOR, round((apy * years - bonus) / years));
  const cap = {};
  for (let i = 0; i < years; i++) {
    const b = i < n ? per + (i === 0 ? bonus - per * n : 0) : 0;
    cap[season + i] = { cap: base + b, base, bonus: b, roster: 0, option: 0, gtd: i === 0 ? base : 0 };
  }
  return cap;
}

// --- applying moves -------------------------------------------------------

const fail = (error) => ({ error });
const findPlayer = (s, key) => s.players.findIndex((p) => playerKey(p) === String(key));
const findPending = (s, key) => s.pending.findIndex((p) => playerKey(p) === String(key));

export function applyMove(state, move) {
  const s = clone(state);
  const { season } = s;
  switch (move.type) {
    case 'release': {
      const i = findPlayer(s, move.player);
      if (i < 0) return fail('Player is no longer under contract');
      const p = s.players[i];
      if (move.postJune1 && s.postJune1Used >= POST_JUNE1_LIMIT) return fail(`Only ${POST_JUNE1_LIMIT} post-June 1 releases are allowed`);
      const { now, next } = releaseImpact(p, season, !!move.postJune1);
      s.players.splice(i, 1);
      if (now) s.dead[season] = (s.dead[season] || 0) + now;
      if (next) s.dead[season + 1] = (s.dead[season + 1] || 0) + next;
      s.deadItems.push({ name: p.name, pos: p.pos, now, next });
      if (move.postJune1) s.postJune1Used += 1;
      return { state: s, label: `Released ${p.name}${move.postJune1 ? ', post-June 1' : ''}`, player: p };
    }
    case 'restructure': {
      const i = findPlayer(s, move.player);
      if (i < 0) return fail('Player is no longer under contract');
      const p = s.players[i];
      const room = restructureRoom(p, season);
      if (!room.max) return fail(room.reason);
      const amount = round(move.amount);
      if (!(amount > 0) || amount > room.max) return fail('Amount is outside what this contract allows');
      const years = yearsOf(p, season).slice(0, room.years);
      const per = round(amount / years.length);
      years.forEach((y, k) => {
        const add = per + (k === 0 ? amount - per * years.length : 0);
        const row = p.cap[y];
        row.bonus = (row.bonus || 0) + add;
        row.cap += add;
        if (y === season) { row.base -= amount; row.cap -= amount; }
      });
      p.moves.push('Restructured');
      return { state: s, label: `Restructured ${p.name}, converted ${fmt(amount)}`, player: p };
    }
    case 'extend': {
      const i = findPlayer(s, move.player);
      if (i < 0) return fail('Player is no longer under contract');
      const p = s.players[i];
      if (p.est) return fail('No yearly breakdown for this contract yet');
      if (p.rookie) return fail('A rookie contract can’t be extended until after its third season');
      if (p.moves.includes('Extended')) return fail('Already extended this offseason');
      const years = move.years | 0;
      const apy = round(move.apy);
      const bonus = round(move.bonus);
      if (years < 1 || years > 6) return fail('Add between one and six years');
      if (apy < SALARY_FLOOR) return fail('Average per year is below the salary floor');
      if (bonus < 0 || bonus > apy * years) return fail('Signing bonus can’t exceed the new money');
      const current = yearsOf(p, season);
      const last = current[current.length - 1];
      const convert = move.convert ? Math.max(0, (p.cap[season]?.base || 0) - SALARY_FLOOR) : 0;
      const newBase = Math.max(SALARY_FLOOR, round((apy * years - bonus) / years));
      for (let k = 1; k <= years; k++) p.cap[last + k] = { cap: newBase, base: newBase, bonus: 0, roster: 0, option: 0, gtd: 0 };
      if (convert) { p.cap[season].base -= convert; p.cap[season].cap -= convert; }
      const total = bonus + convert;
      const spread = yearsOf(p, season).slice(0, MAX_PRORATION_YEARS);
      const per = round(total / spread.length);
      spread.forEach((y, k) => {
        const add = per + (k === 0 ? total - per * spread.length : 0);
        p.cap[y].bonus = (p.cap[y].bonus || 0) + add;
        p.cap[y].cap += add;
      });
      p.lastYear = last + years;
      p.moves.push('Extended');
      return { state: s, label: `Extended ${p.name}, ${years} year${years === 1 ? '' : 's'} at ${fmt(apy)} a year`, player: p };
    }
    case 'resign': {
      const i = findPending(s, move.player);
      if (i < 0) return fail('Player is no longer a pending free agent');
      const fa = s.pending[i];
      const years = move.years | 0;
      const apy = round(move.apy);
      const bonus = round(move.bonus);
      if (years < 1 || years > 6) return fail('Sign for one to six years');
      if (apy < SALARY_FLOOR) return fail('Average per year is below the salary floor');
      if (bonus < 0 || bonus > apy * years) return fail('Signing bonus can’t exceed the contract’s value');
      const cap = buildYears(season, years, apy, bonus);
      s.pending.splice(i, 1);
      s.players.push({
        ...fa, est: false, signed: season, years, apy, value: apy * years,
        gtd: bonus + cap[season].base, lastYear: season + years - 1, cap, moves: ['Re-signed'],
      });
      return { state: s, label: `Re-signed ${fa.name}, ${years} year${years === 1 ? '' : 's'} at ${fmt(apy)} a year`, player: fa };
    }
    case 'tag': {
      if (s.tagUsed) return fail('Your franchise tag is already used');
      const i = findPending(s, move.player);
      if (i < 0) return fail('Player is no longer a pending free agent');
      const fa = s.pending[i];
      const amount = tagCost(fa, s.tagEstimates);
      if (!amount) return fail('No tag figure for this position');
      s.pending.splice(i, 1);
      s.players.push({
        ...fa, est: false, signed: season, years: 1, apy: amount, value: amount, gtd: amount, lastYear: season,
        cap: { [season]: { cap: amount, base: amount, bonus: 0, roster: 0, option: 0, gtd: amount } }, moves: ['Tagged'],
      });
      s.tagUsed = true;
      return { state: s, label: `Franchise-tagged ${fa.name} at ${fmt(amount)}`, player: fa };
    }
    case 'draft': {
      if (s.drafted) return fail('A draft class is already signed in this offseason');
      const picks = Array.isArray(move.picks) ? move.picks : [];
      if (!picks.length) return fail('No picks in this draft class');
      let firstYear = 0;
      for (const pk of picks) {
        const c = rookieContract(pk.pick, pk.round, season, s.capLimit);
        firstYear += c.cap[season].cap;
        s.players.push({
          id: `draft-${pk.pick}`, name: pk.name, pos: pk.pos, rookie: true, pick: pk.pick, round: pk.round,
          est: false, signed: season, years: c.years, apy: c.apy, value: c.total, gtd: c.gtd,
          lastYear: season + c.years - 1, cap: c.cap, moves: [`Drafted, pick ${pk.pick}`],
        });
      }
      s.drafted = { count: picks.length, firstYear };
      return { state: s, label: `Signed a ${picks.length}-player draft class, ${fmt(firstYear)} in ${season} cap numbers` };
    }
    default:
      return fail('Unknown move');
  }
}

// The draft move for a set of picks before any player is chosen, so the
// offseason can show what the class will cost.
export function placeholderDraft(picks) {
  return { type: 'draft', picks: picks.map((p) => ({ pick: p.pick_number, round: p.round, name: `Pick ${p.pick_number}`, pos: '' })) };
}

// Replays a move log. Each ledger entry carries the change in this season's
// cap space; failed moves are skipped and carry their reason.
export function replay(cap, moves = []) {
  let state = initialState(cap);
  let space = capTotals(state).capSpace;
  const ledger = [];
  for (const move of moves) {
    const r = applyMove(state, move);
    if (r.error) { ledger.push({ move, error: r.error, label: describe(move, state), delta: 0 }); continue; }
    state = r.state;
    const after = capTotals(state).capSpace;
    ledger.push({ move, label: r.label, delta: after - space });
    space = after;
  }
  return { state, ledger, totals: capTotals(state) };
}

// Before/after for a candidate move, for the dialog preview.
export function previewMove(state, move) {
  const before = capTotals(state);
  const r = applyMove(state, move);
  if (r.error) return { error: r.error, before };
  const after = capTotals(r.state);
  const p = r.state.players.find((x) => playerKey(x) === String(move.player));
  return { before, after, delta: after.capSpace - before.capSpace, player: p || null, label: r.label };
}

function describe(move, state) {
  const k = String(move.player);
  const p = state.players.find((x) => playerKey(x) === k) || state.pending.find((x) => playerKey(x) === k);
  const who = p?.name || 'a player';
  return { release: `Release ${who}`, restructure: `Restructure ${who}`, extend: `Extend ${who}`, resign: `Re-sign ${who}`, tag: `Tag ${who}`, draft: 'Sign the draft class' }[move.type] || 'Move';
}

function fmt(v) {
  const a = Math.abs(v);
  return a >= 1e6 ? `$${(a / 1e6).toFixed(1)}M` : `$${Math.round(a / 1e3)}K`;
}
