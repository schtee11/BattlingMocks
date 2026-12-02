// The contract desk: every way to handle one contract, side by side.
//
// For a player it lays out the scenarios (keep, restructure, extend,
// release now or after June 1; for a pending free agent: let him go,
// re-sign, tag), each with a year-by-year cap timeline from replaying the
// move on the offseason state. It also spots each contract's situation
// (extension window, cap casualty, restructure room) for the contracts
// table, and builds the negotiation for re-signs and extensions.
import { POST_JUNE1_LIMIT, applyMove, capTotals, cashOf, guaranteedLeft, payCutAnswer, payCutFloor, playerKey, releaseImpact, restructureRoom, tagCost } from './offseason.js';
import { extendOffers, marketApy, onRookieDeal, playerAge, resignOffers, restructureOffers } from './contractOffers.js';
import { buildMarket } from './freeAgency.js';

export const TIMELINE_YEARS = 5;

// Void-year money a contract carries onto year y: all of it, the year after
// its last real season.
export function voidHit(p, y) {
  if (!p?.void || p.est) return 0;
  const last = Math.max(...Object.keys(p.cap || {}).map(Number));
  return y === last + 1 ? p.void : 0;
}

// Cap effect of a move (or none) on one player, year by year.
// rows: { y, was, now, dead }, with dead the dead money the move adds.
export function capTimeline(state, move, key, n = TIMELINE_YEARS) {
  const season = state.season;
  const k = String(key);
  const was = state.players.find((p) => playerKey(p) === k);
  let after = state;
  let error = null;
  if (move) {
    const r = applyMove(state, move);
    if (r.error) error = r.error; else after = r.state;
  }
  const now = after.players.find((p) => playerKey(p) === k);
  const rows = Array.from({ length: n }, (_, i) => {
    const y = season + i;
    return { y, was: (was?.cap[y]?.cap || 0) + voidHit(was, y), now: (now?.cap[y]?.cap || 0) + voidHit(now, y), dead: (after.dead[y] || 0) - (state.dead[y] || 0) };
  });
  const thisYear = capTotals(after).capSpace - capTotals(state).capSpace;
  // Cap space change in later years (positive = more room).
  const later = rows.slice(1).reduce((a, r) => a + r.was - r.now - r.dead, 0);
  return { rows, error, thisYear, later };
}

// One side of a comparison: what a contract costs year by year after a
// move (or none). Per year: cap hit (dead money included), cash paid, and
// the dead money if he were cut before that season. Plus the guaranteed
// money still owed and the cash over the window.
export function dealLedger(state, move, key, n = TIMELINE_YEARS) {
  const { season } = state;
  const k = String(key);
  let after = state;
  let error = null;
  if (move) {
    const r = applyMove(state, move);
    if (r.error) error = r.error; else after = r.state;
  }
  const before = state.players.find((p) => playerKey(p) === k);
  const p = after.players.find((x) => playerKey(x) === k);
  const released = !p && before && move?.type === 'release';
  const rows = Array.from({ length: n }, (_, i) => {
    const y = season + i;
    const dead = (after.dead[y] || 0) - (state.dead[y] || 0);
    const row = p?.cap[y];
    if (row) return { y, cap: row.cap + dead, cash: cashOf(row), cut: releaseImpact(p, y, false).now };
    if (voidHit(p, y)) return { y, cap: dead + voidHit(p, y), cash: 0, cut: null, voided: true };
    // Released: his guaranteed salary is still paid, on schedule.
    const old = released ? before.cap[y] : null;
    return { y, cap: dead, cash: old ? Math.min(old.gtd || 0, (old.base || 0) + (old.roster || 0)) : 0, cut: null };
  });
  const gtd = p ? guaranteedLeft(p, season) : released ? rows.reduce((a, r) => a + r.cash, 0) : 0;
  return { rows, error, gtd, cash: rows.reduce((a, r) => a + r.cash, 0), cap: rows.reduce((a, r) => a + r.cap, 0) };
}

// The scenarios for a player under contract or a pending free agent.
// restructureEdit: { amount, base } when he was already restructured this
// offseason: the restructure scenario changes that one, measured on `base`
// (the plan without it).
export function scenarios(state, p, { pending = false, restructureEdit = null } = {}) {
  const { season } = state;
  const key = playerKey(p);
  const out = [];
  const add = (id, title, kind, move, note) => {
    const t = capTimeline(state, move, key);
    out.push({ id, title, kind, move, note, ...t });
  };
  if (pending) {
    add('walk', 'Let him go', 'walk', null, 'He hits free agency; no cap cost');
    const { offers, recommended } = resignOffers(p, season);
    const o = offers.find((x) => x.id === recommended) || offers[0];
    if (o) add('resign', 'Re-sign', 'resign', { type: 'resign', player: key, years: o.years, apy: o.apy, bonus: o.bonus }, `${o.years} years at about his market price`);
    if (!state.tagUsed && tagCost(p, state.tagEstimates)) add('tag', 'Franchise tag', 'tag', { type: 'tag', player: key }, 'One year, fully guaranteed');
    return out;
  }
  add('keep', 'Keep as is', 'keep', null, 'No change');
  if (restructureEdit) {
    const move = { type: 'restructure', player: key, amount: restructureEdit.amount };
    out.push({ id: 'restructure', title: 'Change restructure', kind: 'restructure', move, edit: true,
      note: `Now converting ${short(restructureEdit.amount)}; change the amount`, ...capTimeline(restructureEdit.base, move, key) });
  } else {
    const room = restructureRoom(p, season);
    const viaVoid = !room.max && restructureRoom(p, season, 1).max ? restructureRoom(p, season, 1) : null;
    if (room.max) add('restructure', 'Restructure', 'restructure', { type: 'restructure', player: key, amount: room.max }, `Convert up to ${short(room.max)} into a bonus`);
    else if (viaVoid) add('restructure', 'Restructure', 'restructure', { type: 'restructure', player: key, amount: viaVoid.max, voids: 1 }, `Final year: a void year spreads the bonus`);
  }
  const ext = extendOffers(p, season);
  const eo = ext.offers.find((x) => x.id === ext.recommended);
  if (eo) add('extend', 'Extend', 'extend', { type: 'extend', player: key, years: eo.years, apy: eo.apy, bonus: eo.bonus, convert: true }, `Add years at about ${short(eo.apy)} a year`);
  // Pay cut: offered at the least he'd take, when that's a real cut.
  const base = p.cap?.[season]?.base || 0;
  const floor = payCutFloor(p);
  if (floor != null && floor < base && !payCutAnswer(p, season, floor)) {
    add('paycut', 'Pay cut', 'paycut', { type: 'paycut', player: key, amount: floor, guarantee: false }, `He’d take about ${short(floor)} this season`);
  } else if (floor != null && payCutFloor(p, true) < base && !payCutAnswer(p, season, payCutFloor(p, true), true)) {
    const g = payCutFloor(p, true);
    add('paycut', 'Pay cut', 'paycut', { type: 'paycut', player: key, amount: g, guarantee: true }, `He’d take ${short(g)} if it’s guaranteed`);
  }
  add('release', 'Release', 'release', { type: 'release', player: key, postJune1: false }, 'All dead money this season');
  const multi = Object.keys(p.cap || {}).filter((y) => Number(y) >= season).length > 1;
  if (multi && state.postJune1Used < POST_JUNE1_LIMIT) add('june', 'June 1 release', 'release', { type: 'release', player: key, postJune1: true }, 'Splits dead money over two seasons');
  return out;
}

// What stands out about a contract, best first, for chips on the table.
export function situations(p, state, starters = new Set()) {
  const { season } = state;
  const out = [];
  if (p.rookie) return out;
  const capNow = p.cap?.[season]?.cap || 0;
  const left = Object.keys(p.cap || {}).filter((y) => Number(y) >= season).length;
  const age = playerAge(p, season);
  const starter = starters.has(p.name);
  if (onRookieDeal(p) && left <= 2 && (p.draft?.round || 7) <= 2 && starter) {
    out.push({ id: 'second', label: 'Due a second contract', action: 'extend', tone: 'accent' });
  } else if (left === 1 && starter && (age == null || age <= 30)) {
    out.push({ id: 'window', label: 'Extension window', action: 'extend', tone: 'accent' });
  }
  if (capNow && !p.est) {
    const dead = releaseImpact(p, season, false).now;
    const saves = capNow - dead;
    if (saves >= 2_000_000 && dead <= 0.25 * capNow && (!starter || (age != null && age >= 31))) {
      out.push({ id: 'cut', label: 'Cap casualty?', action: 'release', tone: 'bad' });
    }
  }
  const room = restructureRoom(p, season);
  if (room.max && room.max - room.max / room.years >= 8_000_000) out.push({ id: 'room', label: 'Restructure room', action: 'restructure', tone: 'good' });
  return out;
}

// The negotiation side of a re-sign or extension: his ask and what he'll take.
export function negotiationEntry(p, { season, team, seed, extend = false }) {
  const [e] = buildMarket([{ ...p, team }], { season, team, seed: `${seed}|${extend ? 'ext' : 're'}` });
  if (extend) e.market = Math.max(marketApy(p, season), p.apy || 0);
  return e;
}

export { restructureOffers };

function short(v) {
  const a = Math.abs(v);
  return a >= 1e6 ? `$${(a / 1e6).toFixed(1)}M` : `$${Math.round(a / 1e3)}K`;
}
