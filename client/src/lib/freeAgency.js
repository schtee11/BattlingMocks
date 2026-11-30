// The free-agency market (GM Desk Phase 5).
//
// The market runs over days. Before it opens, every team's pending free
// agents are on the board (some re-sign with their own teams first). Each
// day, players decide: the best on day 1, depth players later. You place
// offers at any time; when a player's day comes, he takes the best offer.
// CPU teams bid around his market price, with some teams keener than
// others, so your odds come from how your offer compares with that range.
//
// Everything is drawn from a seed (the save), so the same offseason always
// unfolds the same way, and only your offers change who signs where.
import { marketApy, playerAge } from './contractOffers.js';
import { SALARY_FLOOR, playerKey } from './offseason.js';
import { TEAM_IDS, teamName } from './teams.js';
import { capPos } from './cap.js';

export const FA_DAYS = 5;
const CPU_BONUS_SHARE = 0.3;
const SPREAD = [0.9, 1.2]; // range of CPU bids, as a share of the market price

// Deterministic 0..1 from a string.
export function hash01(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  h ^= h >>> 13; h = Math.imul(h, 0x5bd1e995); h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}

const roundTo = (v, step = 100_000) => Math.round(v / step) * step;

export function idealYears(age) {
  if (age == null) return 3;
  if (age <= 28) return 4;
  if (age <= 30) return 3;
  if (age <= 32) return 2;
  return 1;
}

// How a player rates an offer: money per year, more for guaranteed bonus,
// less the further the length is from what he wants.
export function offerScore(offer, ideal) {
  const total = offer.apy * offer.years;
  const g = total ? Math.min(1, offer.bonus / total) : 0;
  return offer.apy * (1 + 0.25 * g) * Math.max(0.7, 1 - 0.04 * Math.abs(offer.years - ideal));
}

// Builds the board. pool: every team's pending free agents.
// The board never depends on your moves, so decision days stay fixed; your
// own re-signed players simply show as yours.
export function buildMarket(pool, { season, team, seed }) {
  const entries = [];
  for (const p of pool) {
    const key = playerKey(p);
    const age = playerAge(p, season);
    const h = (tag) => hash01(`${seed}|${key}|${tag}`);
    const market = marketApy(p, season);
    const ideal = idealYears(age);
    // Other teams keep some of their own before the market opens.
    const resigned = p.team !== team && h('re') < (age != null && age <= 27 ? 0.35 : 0.2);
    let dest = p.team;
    if (!resigned) {
      const others = TEAM_IDS.filter((t) => t !== team);
      dest = others[Math.floor(h('dest') * others.length)];
    }
    entries.push({
      p, key, age, market, ideal,
      cpuMult: SPREAD[0] + (SPREAD[1] - SPREAD[0]) * h('bid'),
      dest, resigned,
      leftover: market < 3_000_000 && h('left') < 0.45,
      late: h('late'),
    });
  }
  // Better players decide sooner.
  const open = entries.filter((e) => !e.resigned).sort((a, b) => b.market - a.market);
  open.forEach((e, i) => {
    e.day = i < 25 ? 1 : i < 80 ? 2 : i < 180 ? 3 : e.late < 0.5 ? 4 : 5;
  });
  for (const e of entries) if (e.resigned) e.day = 0;
  return entries;
}

// What the winning CPU team pays.
export function cpuContract(e) {
  const apy = Math.max(SALARY_FLOOR, roundTo(e.market * e.cpuMult));
  return { years: e.ideal, apy, bonus: e.ideal > 1 ? roundTo(apy * e.ideal * CPU_BONUS_SHARE) : 0 };
}

const cpuScore = (e) => offerScore(cpuContract(e), e.ideal);
const marketScore = (e) => offerScore({ years: e.ideal, apy: e.market, bonus: e.ideal > 1 ? e.market * e.ideal * CPU_BONUS_SHARE : 0 }, e.ideal);

// Chance an offer beats the field, given the range CPU teams bid in.
export function offerOdds(offer, e, day) {
  if (isLeftover(e, day)) return offer.apy >= roundTo(e.market * 0.8) ? 1 : 0;
  const x = offerScore(offer, e.ideal) / marketScore(e);
  return Math.max(0, Math.min(1, (x - SPREAD[0]) / (SPREAD[1] - SPREAD[0])));
}

export const wins = (offer, e, day) => (isLeftover(e, day) ? offerOdds(offer, e, day) >= 1 : offerScore(offer, e.ideal) >= cpuScore(e));

// After the last day, unsigned depth players sign with whoever asks.
export const isLeftover = (e, day) => e.leftover && day >= FA_DAYS;

// Where each player stands after `day`, given who you signed.
export function statusOf(e, day, mine) {
  if (mine.has(e.key)) return { kind: 'yours' };
  if (e.resigned) return { kind: 'gone', team: e.p.team, resigned: true, day: 0 };
  if (isLeftover(e, day)) return { kind: 'open', leftover: true };
  if (e.day <= day) return { kind: 'gone', team: e.dest, day: e.day };
  return { kind: 'open', day: e.day };
}

// The league wire: every signing through `day`, newest first.
export function wire(entries, day, mine, team) {
  const items = [];
  for (const e of entries) {
    if (mine.has(e.key)) continue;
    const s = statusOf(e, day, mine);
    if (s.kind !== 'gone') continue;
    const c = cpuContract(e);
    items.push({
      day: s.day, key: e.key, team: s.team, market: e.market,
      text: s.resigned
        ? `${teamName(s.team)} re-sign ${capPos(e.p.pos)} ${e.p.name}`
        : `${teamName(s.team)} sign ${capPos(e.p.pos)} ${e.p.name}${e.p.team === s.team ? ' (back with his team)' : e.p.team === team ? ` (from your roster)` : ''}`,
      terms: s.resigned ? null : `${c.years} year${c.years === 1 ? '' : 's'}, ${money(c.apy)} a year`,
    });
  }
  return items.sort((a, b) => b.day - a.day || b.market - a.market);
}

// Offer presets around the market price, for one-click offers.
export function offerPresets(e, day) {
  if (isLeftover(e, day)) {
    const apy = Math.max(SALARY_FLOOR, roundTo(e.market * 0.8));
    return [{ id: 'now', title: 'Sign him now', note: 'Unsigned after the market dried up', years: 1, apy, bonus: 0 }];
  }
  const y = e.ideal;
  const mk = (id, title, note, mult, share) => {
    const apy = Math.max(SALARY_FLOOR, roundTo(e.market * mult));
    return { id, title, note, years: y, apy, bonus: y > 1 ? roundTo(apy * y * share) : 0 };
  };
  return [
    mk('low', 'Bargain', 'Below his market: a long shot', 0.95, 0.3),
    mk('fair', 'Market offer', 'What teams are expected to pay', 1, 0.3),
    mk('strong', 'Strong offer', 'Above market with more guaranteed', 1.1, 0.4),
    mk('max', 'Make sure', 'Beats every bid', 1.2, 0.45),
  ];
}

function money(v) {
  const a = Math.abs(v);
  return a >= 1e6 ? `$${(a / 1e6).toFixed(1)}M` : `$${Math.round(a / 1e3)}K`;
}
