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
// - Trades: a player traded away leaves his remaining bonus proration
//   behind as dead money; his salary (and its guarantees) goes with him. A
//   player traded for arrives carrying only his salary: his old team keeps
//   the bonus. Draft picks change hands until the class is signed.

import { rookieContract } from './rookieScale.js';
import { teamName } from './teams.js';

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
// Cash paid in a contract year: salary plus any bonus paid up front that
// year (`paid`, set by the moves that pay one: signings, restructures,
// extensions). Earlier bonuses were paid in past seasons.
export const cashOf = (y) => (y ? (y.base || 0) + (y.roster || 0) + (y.paid || 0) : 0);
const yearsOf = (p, season) => Object.keys(p.cap).map(Number).filter((y) => y >= season).sort((a, b) => a - b);

function clone(state) {
  return {
    ...state,
    players: state.players.map((p) => ({ ...p, cap: Object.fromEntries(Object.entries(p.cap).map(([y, v]) => [y, { ...v }])), moves: [...(p.moves || [])] })),
    pending: [...state.pending],
    dead: { ...state.dead },
    deadItems: [...state.deadItems],
    picksIn: [...state.picksIn],
    picksOut: [...state.picksOut],
    pickOwner: { ...(state.pickOwner || {}) },
    whereabouts: { ...(state.whereabouts || {}) },
    tradeLog: [...(state.tradeLog || [])],
  };
}

export function initialState(cap) {
  return {
    team: cap.team,
    season: cap.season,
    capLimit: cap.cap_limit,
    tagEstimates: cap.tag_estimates || {},
    valuationMeta: cap.valuation_meta || null,
    players: cap.players.map((p) => ({ ...p, moves: [] })),
    pending: [...cap.pending_free_agents],
    dead: {},
    deadItems: [],
    postJune1Used: 0,
    tagUsed: false,
    drafted: null,
    picksIn: [], // { pick, round, from }
    picksOut: [], // { pick, round, to }
    // Who holds each pick and player a trade has touched, so a pick or a
    // player can't change hands twice: { [pick]: { team, round } } and
    // { [playerKey]: team | 'FA' }. tradeLog keeps each trade so a partner's
    // roster and cap can be rebuilt (partnerState).
    pickOwner: {},
    whereabouts: {},
    tradeLog: [],
    trades: 0,
    faDay: 0, // 0 = free agency hasn't opened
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

// Dead money left behind when a player is traded: every remaining year of
// bonus proration, void years included. (No breakdown: none known.)
export function tradeDeadMoney(p, season) {
  if (p.est) return 0;
  return yearsOf(p, season).reduce((a, y) => a + proration(p.cap[y]), 0) + (p.void || 0);
}

// A player as he arrives by trade: salary only, the bonus stays behind.
export function asAcquired(p, season, from) {
  const cap = {};
  for (const y of yearsOf(p, season)) {
    const row = p.cap[y];
    cap[y] = p.est ? { ...row } : { ...row, cap: row.cap - proration(row), bonus: 0, option: 0 };
  }
  const { void: _void, ...rest } = p;
  return { ...rest, team: undefined, cap, acquired: from, moves: [`Acquired from ${from}`] };
}

// The team's picks after its trades: the draft order's picks, minus those
// traded away, plus those traded for.
export function effectivePicks(picks, state) {
  const out = new Set((state?.picksOut || []).map((p) => p.pick));
  const kept = (picks || []).filter((p) => !out.has(p.pick_number));
  const added = (state?.picksIn || []).map((p) => ({ pick_number: p.pick, round: p.round, via: p.from }));
  return [...kept, ...added].sort((a, b) => a.pick_number - b.pick_number);
}

export function restructureRoom(p, season) {
  if (p.est) return { max: 0, years: 0, reason: 'No yearly breakdown for this contract yet' };
  // One restructure per player per offseason; change that one instead.
  if (p.restructured) return { max: 0, years: 0, reason: `Already restructured this offseason (${fmt(p.restructured)} converted)` };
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

// Guaranteed money a contract still owes from `season` on: guaranteed
// salary plus bonus not yet paid.
export function guaranteedLeft(p, season) {
  if (!p?.cap) return 0;
  return yearsOf(p, season).reduce((a, y) => a + gtdSalary(p.cap[y]) + (p.cap[y].paid || 0), 0);
}

// Flat contract: equal base salary each year, bonus paid now and prorated
// up to 5 years. `gtd` is the total guaranteed (bonus included); the
// guaranteed salary goes to the earliest years. Without it, the first
// year's salary is guaranteed.
function buildYears(season, years, apy, bonus, gtd) {
  const n = Math.min(MAX_PRORATION_YEARS, years);
  const per = round(bonus / n);
  const base = Math.max(SALARY_FLOOR, round((apy * years - bonus) / years));
  let left = gtd == null ? base : Math.max(0, round(gtd) - bonus);
  const cap = {};
  for (let i = 0; i < years; i++) {
    const b = i < n ? per + (i === 0 ? bonus - per * n : 0) : 0;
    const g = Math.min(base, left);
    left -= g;
    cap[season + i] = { cap: base + b, base, bonus: b, roster: 0, option: 0, gtd: g, paid: i === 0 ? bonus : 0 };
  }
  return cap;
}
const gtdTotal = (cap) => Object.values(cap).reduce((a, y) => a + (y.gtd || 0) + (y.paid || 0), 0);
const badGtd = (move, apy, years) => move.gtd != null && (move.gtd < 0 || round(move.gtd) > apy * years);

// --- applying moves -------------------------------------------------------

const fail = (error) => ({ error });

// Every move that adds to this season's cap must leave the team under it.
// Moves that free room (releases, restructures, salary-shedding trades) are
// always allowed, even while over.
function capGate(before, s) {
  const after = capTotals(s).capSpace;
  if (after == null || after >= 0 || after >= before) return null;
  return `Not enough cap space: this would put you ${fmt(-after)} over. Clear room first`;
}
const findPlayer = (s, key) => s.players.findIndex((p) => playerKey(p) === String(key));
const findPending = (s, key) => s.pending.findIndex((p) => playerKey(p) === String(key));

export function applyMove(state, move) {
  const r = applyRaw(state, move);
  if (r.error || move.unchecked || !GATED.has(move.type)) return r;
  const blocked = capGate(capTotals(state).capSpace, r.state);
  return blocked ? fail(blocked) : r;
}

const GATED = new Set(['resign', 'tag', 'extend', 'sign', 'trade']);

function applyRaw(state, move) {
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
      if (s.whereabouts[playerKey(p)]) s.whereabouts[playerKey(p)] = 'FA';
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
        if (y === season) { row.base -= amount; row.cap -= amount; row.paid = (row.paid || 0) + amount; }
      });
      p.moves.push('Restructured');
      p.restructured = amount;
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
      if (badGtd(move, apy, years)) return fail('Guarantees can’t exceed the new money');
      const current = yearsOf(p, season);
      const last = current[current.length - 1];
      const convert = move.convert ? Math.max(0, (p.cap[season]?.base || 0) - SALARY_FLOOR) : 0;
      const newBase = Math.max(SALARY_FLOOR, round((apy * years - bonus) / years));
      let gLeft = move.gtd == null ? 0 : Math.max(0, round(move.gtd) - bonus);
      for (let k = 1; k <= years; k++) {
        const g = Math.min(newBase, gLeft);
        gLeft -= g;
        p.cap[last + k] = { cap: newBase, base: newBase, bonus: 0, roster: 0, option: 0, gtd: g };
      }
      if (convert) { p.cap[season].base -= convert; p.cap[season].cap -= convert; }
      const total = bonus + convert;
      p.cap[season].paid = (p.cap[season].paid || 0) + total;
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
      if (badGtd(move, apy, years)) return fail('Guarantees can’t exceed the contract’s value');
      const cap = buildYears(season, years, apy, bonus, move.gtd);
      s.pending.splice(i, 1);
      s.players.push({
        ...fa, est: false, signed: season, years, apy, value: apy * years,
        gtd: gtdTotal(cap), lastYear: season + years - 1, cap, moves: ['Re-signed'],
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
      // Future-year picks traded in the draft room ride along with the class.
      const future = {
        got: (move.future?.got || []).map(({ year, round, from }) => ({ year, round, from })),
        gave: (move.future?.gave || []).map(({ year, round, to }) => ({ year, round, to })),
      };
      s.drafted = { count: picks.length, firstYear, future };
      const fp = (p) => `'${String(p.year).slice(2)} R${p.round}`;
      const extra = [
        future.got.length ? `got ${future.got.map(fp).join(', ')}` : '',
        future.gave.length ? `sent ${future.gave.map(fp).join(', ')}` : '',
      ].filter(Boolean).join('; ');
      return { state: s, label: `Signed a ${picks.length}-player draft class, ${fmt(firstYear)} in ${season} cap numbers${extra ? ` (future picks: ${extra})` : ''}` };
    }
    // Left from the day-by-day market; old saves may still contain these.
    case 'fa_day': {
      const day = move.day | 0;
      if (day !== s.faDay + 1) return fail('Free agency days run in order');
      s.faDay = day;
      return { state: s, label: day === 1 ? 'Free agency opened' : `Free agency, day ${day}` };
    }
    case 'sign': {
      const fa = move.player || {};
      const key = playerKey(fa);
      if (findPlayer(s, key) >= 0) return fail(`${fa.name} is already on your roster`);
      const years = move.years | 0;
      const apy = round(move.apy);
      const bonus = round(move.bonus);
      if (years < 1 || years > 6) return fail('Sign for one to six years');
      if (apy < SALARY_FLOOR) return fail('Average per year is below the salary floor');
      if (bonus < 0 || bonus > apy * years) return fail('Signing bonus can’t exceed the contract’s value');
      if (badGtd(move, apy, years)) return fail('Guarantees can’t exceed the contract’s value');
      const own = findPending(s, key);
      if (own >= 0) s.pending.splice(own, 1);
      const cap = buildYears(season, years, apy, bonus, move.gtd);
      const { team: from, ...rest } = fa;
      s.players.push({
        ...rest, est: false, signed: season, years, apy, value: apy * years,
        gtd: gtdTotal(cap), lastYear: season + years - 1, cap,
        moves: [own >= 0 ? 'Re-signed in free agency' : `Signed${from ? ` from ${from}` : ''}`],
      });
      return { state: s, label: `Signed ${fa.name}, ${years} year${years === 1 ? '' : 's'} at ${fmt(apy)} a year`, player: fa };
    }
    case 'trade': {
      const partner = String(move.partner || '');
      if (!partner || partner === s.team) return fail('Choose a team to trade with');
      const send = { players: move.send?.players || [], picks: move.send?.picks || [] };
      const get = { players: move.receive?.players || [], picks: move.receive?.picks || [] };
      if (!send.players.length && !send.picks.length && !get.players.length && !get.picks.length) return fail('The trade is empty');
      if (s.drafted && (send.picks.length || get.picks.length)) return fail('The draft class is signed: this year’s picks can’t be traded now');
      const sentNames = [];
      const sentRecords = [];
      for (const key of send.players) {
        const i = findPlayer(s, key);
        if (i < 0) return fail('A player in this trade is no longer on your roster');
        const p = s.players[i];
        sentRecords.push(p);
        s.whereabouts[playerKey(p)] = partner;
        const dead = tradeDeadMoney(p, season);
        s.players.splice(i, 1);
        if (dead) {
          s.dead[season] = (s.dead[season] || 0) + dead;
          s.deadItems.push({ name: p.name, pos: p.pos, now: dead, next: 0, traded: true });
        }
        sentNames.push(p.name);
      }
      for (const pk of send.picks) {
        if (s.picksOut.some((x) => x.pick === pk.pick)) return fail(`Pick ${pk.pick} is already traded away`);
        const held = s.pickOwner[pk.pick];
        if (held && held.team !== s.team) return fail(`Pick ${pk.pick} belongs to the ${teamName(held.team)} now`);
        s.pickOwner[pk.pick] = { team: partner, round: pk.round };
        const back = s.picksIn.findIndex((x) => x.pick === pk.pick);
        if (back >= 0) s.picksIn.splice(back, 1);
        else s.picksOut.push({ pick: pk.pick, round: pk.round, to: partner });
        sentNames.push(`pick ${pk.pick}`);
      }
      const gotNames = [];
      for (const p of get.players) {
        if (findPlayer(s, playerKey(p)) >= 0) return fail(`${p.name} is already on your roster`);
        const at = s.whereabouts[playerKey(p)];
        if (at && at !== partner) return fail(at === 'FA' ? `${p.name} was released: he's a free agent now` : `${p.name} is with the ${teamName(at)} now`);
        s.whereabouts[playerKey(p)] = s.team;
        s.players.push(asAcquired(p, season, partner));
        gotNames.push(p.name);
      }
      for (const pk of get.picks) {
        if (s.picksIn.some((x) => x.pick === pk.pick)) return fail(`Pick ${pk.pick} is already yours`);
        const held = s.pickOwner[pk.pick];
        if (held && held.team !== partner) return fail(held.team === s.team ? `Pick ${pk.pick} is already yours` : `Pick ${pk.pick} belongs to the ${teamName(held.team)} now`);
        s.pickOwner[pk.pick] = { team: s.team, round: pk.round };
        const back = s.picksOut.findIndex((x) => x.pick === pk.pick);
        if (back >= 0) s.picksOut.splice(back, 1);
        else s.picksIn.push({ pick: pk.pick, round: pk.round, from: partner });
        gotNames.push(`pick ${pk.pick}`);
      }
      s.trades += 1;
      s.tradeLog.push({ partner, sent: sentRecords, received: get.players.map(playerKey) });
      const list = (xs) => (xs.length ? xs.join(', ') : 'nothing');
      return { state: s, label: `Trade with the ${teamName(partner)}: sent ${list(sentNames)}; got ${list(gotNames)}` };
    }
    default:
      return fail('Unknown move');
  }
}

// A CPU team's contracts after this offseason's trades with it: players it
// sent you leave, players you sent it arrive on salary only (as they would
// on your side). Pass the team's own /cap response.
export function partnerState(partnerCap, state) {
  const ready = cpuCapMoves(initialState(partnerCap));
  let s = ready.state;
  for (const t of state?.tradeLog || []) {
    if (t.partner !== s.team) continue;
    const mirror = { type: 'trade', partner: state.team, unchecked: true, send: { players: t.received, picks: [] }, receive: { players: t.sent, picks: [] } };
    const r = applyMove(s, mirror);
    if (!r.error) s = r.state;
  }
  return { ...s, capMoves: ready.moves };
}

// A CPU team gets under the cap, with room to work, before it deals, the
// way every team must by the start of the league year. In the order front
// offices reach for them: restructures (nobody leaves; only as much as
// needed, biggest contracts first), then releases of backups, most overpaid
// for how they've played first, then starters as a last resort. Releases
// only where they save more than they leave in dead money. Fixed for a
// given set of contracts, so every trade with a team sees the same roster.
export const CPU_CUSHION = 5_000_000;
export function cpuCapMoves(state, cushion = CPU_CUSHION) {
  const { season } = state;
  let s = state;
  const moves = [];
  const space = () => capTotals(s).capSpace;
  if (space() == null || space() >= cushion) return { state: s, moves };
  const tryMove = (move, minGain = 0) => {
    const before = space();
    const r = applyRaw(s, move);
    if (r.error) return false;
    const gain = capTotals(r.state).capSpace - before;
    if (gain < minGain) return false;
    s = r.state;
    moves.push({ ...move, label: r.label, gain: Math.round(gain) });
    return true;
  };
  const restructures = s.players
    .map((p) => ({ key: playerKey(p), room: restructureRoom(p, season) }))
    .filter((x) => x.room.max >= 1_000_000)
    .sort((a, b) => b.room.max - a.room.max);
  for (const x of restructures) {
    const need = cushion - space();
    if (need <= 0) break;
    const share = (x.room.years - 1) / x.room.years; // of the amount converted, what comes off this season
    const amount = Math.min(x.room.max, Math.ceil(need / share / 10_000) * 10_000);
    tryMove({ type: 'restructure', player: x.key, amount });
  }
  // Starters: first on the team's depth chart, or (with no chart listing)
  // on the field for half the snaps last season; not on a reserve list.
  const starter = (p) => p.status !== 'reserve' && (p.chart ? p.chart.rank === 1 : (p.valuation?.last_share ?? 0) >= 0.5);
  const overpaid = (p) => (p.cap[season]?.cap || 0) - (p.valuation?.apy ?? 0);
  for (const pass of [false, true]) {
    const cuts = s.players
      .filter((p) => !p.rookie && starter(p) === pass && (p.cap[season]?.cap || 0) >= 1_000_000)
      .filter((p) => releaseImpact(p, season, false).now <= (p.cap[season]?.cap || 0) / 2)
      .sort((a, b) => overpaid(b) - overpaid(a));
    for (const p of cuts) {
      if (space() >= cushion) break;
      tryMove({ type: 'release', player: playerKey(p), postJune1: false }, 500_000);
    }
  }
  return { state: s, moves };
}

// Who holds a pick in the draft order now: its trade owner, else the order's.
export const pickHolder = (row, state) => state?.pickOwner?.[row.pick_number]?.team ?? row.team;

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

// Later moves that work now but would be skipped if move `i` were removed
// (say, the signing a restructure paid for). [{ label, error }]
export function brokenBy(cap, moves, i) {
  const before = replay(cap, moves).ledger;
  const after = replay(cap, moves.filter((_, k) => k !== i)).ledger;
  const out = [];
  for (let k = i + 1; k < before.length; k++) {
    if (!before[k].error && after[k - 1].error) out.push({ label: before[k].label, error: after[k - 1].error });
  }
  return out;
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

// A trade's effect on your cap, line by line, adding up exactly to the
// change in cap space: each player you send (his cap number comes off, his
// remaining bonus stays on as dead money), each player you get (his salary
// only), and the Top-51 shift (offseason cap space counts the 51 largest
// contracts, so sending players out can pull smaller ones into the count).
// Also next season's commitments before and after.
export function tradeLedger(state, move) {
  const pv = previewMove(state, move);
  if (pv.error) return { error: pv.error };
  const { season } = state;
  const sent = (move.send?.players || []).map((key) => {
    const p = state.players.find((x) => playerKey(x) === String(key));
    if (!p) return null;
    const capNow = p.cap[season]?.cap || 0;
    const dead = tradeDeadMoney(p, season);
    return { key: playerKey(p), name: p.name, pos: p.pos, capNow, dead, net: capNow - dead };
  }).filter(Boolean);
  const got = (move.receive?.players || []).map((p) => {
    const a = asAcquired(p, season, move.partner);
    return { key: playerKey(p), name: p.name, pos: p.pos, salary: a.cap[season]?.cap || 0, capThere: p.cap?.[season]?.cap || 0 };
  });
  const itemized = sent.reduce((a, x) => a + x.net, 0) - got.reduce((a, x) => a + x.salary, 0);
  const next = season + 1;
  return {
    before: pv.before.capSpace, after: pv.after.capSpace, delta: pv.delta,
    sent, got, top51: pv.delta - itemized,
    deadAdded: pv.after.dead - pv.before.dead,
    nextSeason: next, nextBefore: pv.before.future[next], nextAfter: pv.after.future[next],
  };
}

// What sending or getting one player does to your cap space this season
// (before the Top-51 shift): + frees room, - uses it.
export const tradeEffect = {
  send: (p, season) => (p.cap[season]?.cap || 0) - tradeDeadMoney(p, season),
  get: (p, season) => -(asAcquired(p, season, '').cap[season]?.cap || 0),
};

function describe(move, state) {
  const k = String(move.player);
  const p = state.players.find((x) => playerKey(x) === k) || state.pending.find((x) => playerKey(x) === k);
  const who = p?.name || 'a player';
  return { release: `Release ${who}`, restructure: `Restructure ${who}`, extend: `Extend ${who}`, resign: `Re-sign ${who}`, tag: `Tag ${who}`, draft: 'Sign the draft class', trade: `Trade with the ${teamName(move.partner)}`, sign: `Sign ${move.player?.name || 'a free agent'}`, fa_day: `Free agency, day ${move.day}` }[move.type] || 'Move';
}

function fmt(v) {
  const a = Math.abs(v);
  return a >= 1e6 ? `$${(a / 1e6).toFixed(1)}M` : `$${Math.round(a / 1e3)}K`;
}
