// Free agency (GM Desk Phase 5, simplified).
//
// No simulated league: every free agent stays available until you sign him.
// Each player has an asking price (his market value) and a contract length
// he wants. You negotiate: an offer that meets what he'll take signs him on
// the spot, one that's close gets a counteroffer, and a lowball is turned
// down and makes him a little firmer. What he'll take (his floor) is drawn
// from a seed (the save), so the same offseason always negotiates the same way.
import { marketApy, playerAge } from './contractOffers.js';
import { SALARY_FLOOR, playerKey } from './offseason.js';

const BONUS_SHARE = 0.3;
const COUNTER_BAND = 0.15; // how far under his floor still gets a counter
const FIRMER = 0.03; // how much each turned-down lowball raises his floor

// Deterministic 0..1 from a string.
export function hash01(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  h ^= h >>> 13; h = Math.imul(h, 0x5bd1e995); h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}

const roundTo = (v, step = 100_000) => Math.round(v / step) * step;
const roundUp = (v, step = 100_000) => Math.ceil(v / step) * step;

export function idealYears(age) {
  if (age == null) return 3;
  if (age <= 28) return 4;
  if (age <= 30) return 3;
  if (age <= 32) return 2;
  return 1;
}

// How a player rates an offer: money per year, more for guaranteed money
// (the bonus, or the offer's full guarantee when it names one), less the
// further the length is from what he wants.
export function offerScore(offer, ideal) {
  const total = offer.apy * offer.years;
  const g = total ? Math.min(1, impliedGtd(offer) / total) : 0;
  return offer.apy * (1 + 0.25 * g) * Math.max(0.7, 1 - 0.04 * Math.abs(offer.years - ideal));
}

// Guaranteed money in an offer: what it names, else what a contract
// guarantees by default (the bonus and the first year's salary).
export function impliedGtd(offer) {
  if (offer.gtd != null) return Math.max(offer.gtd, offer.bonus || 0);
  const total = offer.apy * offer.years;
  return (offer.bonus || 0) + (offer.years ? (total - (offer.bonus || 0)) / offer.years : 0);
}

// His asking contract: market price, the length he wants, a normal bonus.
export function askOf(e) {
  const apy = Math.max(SALARY_FLOOR, roundTo(e.market));
  return { years: e.ideal, apy, bonus: e.ideal > 1 ? roundTo(apy * e.ideal * BONUS_SHARE) : 0 };
}

// Builds the board from every team's pending free agents.
export function buildMarket(pool, { season, team, seed }) {
  return pool.map((p) => {
    const key = playerKey(p);
    const age = playerAge(p, season);
    const market = marketApy(p, season);
    const own = p.team === team;
    const h = hash01(`${seed}|${key}|floor`);
    // Stars hold out for full price; others may take a little less, and
    // your own players give you a hometown discount.
    const floor = market >= 20_000_000 ? 0.97 + 0.03 * h : own ? 0.88 + 0.08 * h : 0.91 + 0.09 * h;
    // Length: what comparable deals ran, else by age.
    const ideal = p.valuation?.years ? Math.min(5, Math.max(1, p.valuation.years)) : idealYears(age);
    return { p, key, age, market, ideal, floor, own };
  });
}

// offer vs his ask, 1 = exactly his ask.
const ratio = (offer, e) => offerScore(offer, e.ideal) / offerScore(askOf(e), e.ideal);
const floorOf = (e, firmness = 0) => e.floor + FIRMER * firmness;

// His answer. firmness: how many lowballs he has already turned down.
export function negotiate(offer, e, firmness = 0) {
  const x = ratio(offer, e);
  const f = floorOf(e, firmness);
  if (x >= f) return { kind: 'accept' };
  if (x >= f - COUNTER_BAND) {
    // At his length and a normal bonus, the ratio is just apy / ask.apy.
    const apy = Math.max(SALARY_FLOOR, roundUp(askOf(e).apy * f));
    const years = e.ideal;
    return { kind: 'counter', offer: { years, apy, bonus: years > 1 ? roundTo(apy * years * BONUS_SHARE) : 0 } };
  }
  return { kind: 'reject' };
}

// 0..1, how warm he is to an offer, for a meter. Doesn't reveal the floor
// exactly: 1 means "he'll sign", anything near it is close.
export function interest(offer, e, firmness = 0) {
  const x = ratio(offer, e);
  const f = floorOf(e, firmness);
  if (x >= f) return 1;
  return Math.max(0, Math.min(0.95, 1 - (f - x) / (COUNTER_BAND * 2)));
}

export function interestLabel(v) {
  if (v >= 1) return 'Ready to sign';
  if (v >= 0.5) return 'Close';
  if (v >= 0.2) return 'Lukewarm';
  return 'Not interested';
}

// One-click offers around his ask.
export function offerPresets(e) {
  const ask = askOf(e);
  const y = e.ideal;
  const mk = (id, title, note, years, mult, share) => {
    const apy = Math.max(SALARY_FLOOR, roundTo(e.market * mult));
    return { id, title, note, years, apy, bonus: years > 1 ? roundTo(apy * years * share) : 0 };
  };
  const out = [
    { id: 'ask', title: 'Meet his ask', note: 'Signs today', ...ask },
    mk('discount', 'Team-friendly', e.own ? 'Ask for a hometown discount' : 'Try for a discount', y, 0.9, BONUS_SHARE),
  ];
  if (y > 1) out.push(mk('short', 'Shorter deal', 'Fewer years, more per year, small bonus', Math.max(1, y - 2), 1.06, 0.15));
  else out.push(mk('long', 'Two years', 'Locks in a second year', 2, 0.97, BONUS_SHARE));
  return out;
}
