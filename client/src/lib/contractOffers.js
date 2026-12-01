// Ready-made contract offers, so a move is one click instead of typed terms.
//
// There's no performance data, so a player's market price starts from what
// he earns now and moves with age: young veterans get a raise, players past
// 30 take less, and a player coming off his rookie deal gets the big second
// contract (more for early-round picks). Offers are starting points; every
// term can still be edited.
import { SALARY_FLOOR, restructureRoom } from './offseason.js';

const roundTo = (v, step = 100_000) => Math.round(v / step) * step;

// Age in the cap season: his real age when the valuation has his birth
// date, else from the draft year (players enter at about 22).
export function playerAge(p, season) {
  if (p?.valuation?.age != null) return p.valuation.age;
  const y = p?.draft?.year;
  return y ? 22 + (season - y) : null;
}

export const onRookieDeal = (p) => !!p?.draft?.year && p.signed === p.draft.year;

// His market price per year. From comparable contracts (server valuation)
// when he has one; otherwise a rough estimate from his pay and age.
export function marketApy(p, season) {
  if (p?.valuation?.apy) return Math.max(SALARY_FLOOR, p.valuation.apy);
  const age = playerAge(p, season);
  const apy = p.apy || 0;
  let factor;
  if (onRookieDeal(p)) {
    const r = p.draft.round || 7;
    factor = r === 1 ? 2.2 : r === 2 ? 1.7 : 1.35;
  } else if (age == null) factor = 1;
  else if (age <= 28) factor = 1.1;
  else if (age <= 30) factor = 1;
  else if (age <= 32) factor = 0.85;
  else factor = 0.7;
  return Math.max(SALARY_FLOOR, roundTo(apy * factor));
}

// Longest deal a team would sensibly offer at this age.
export function maxYears(p, season) {
  const age = playerAge(p, season);
  if (age == null) return 4;
  if (age <= 28) return 5;
  if (age <= 30) return 4;
  if (age <= 32) return 3;
  return 2;
}

const bonusFor = (apy, years, share) => (years > 1 ? roundTo(apy * years * share) : 0);

// Offers to re-sign a pending free agent. Each carries the move fields.
export function resignOffers(fa, season) {
  const market = marketApy(fa, season);
  const top = maxYears(fa, season);
  const mid = Math.min(3, top);
  const out = [
    { id: 'short', title: 'One year', note: 'Costs the most per year, no long-term risk', years: 1, apy: roundTo(market * 1.1), bonus: 0 },
    { id: 'mid', title: `${mid} years`, note: 'Market deal, about a third paid as a signing bonus', years: mid, apy: market, bonus: bonusFor(market, mid, 0.3) },
  ];
  if (top > mid) {
    const apy = roundTo(market * 0.95);
    out.push({ id: 'long', title: `${top} years`, note: 'Lower average for security; the bonus spreads further', years: top, apy, bonus: bonusFor(apy, top, 0.4) });
  }
  return { offers: out, recommended: 'mid', market };
}

// Offers to extend a player under contract: new years at the market price,
// with this season's salary converted so the cap number drops now.
export function extendOffers(p, season) {
  const market = Math.max(marketApy(p, season), p.apy || 0);
  const top = Math.min(maxYears(p, season), 4);
  const lengths = top >= 3 ? [2, 3] : [1, 2].filter((n) => n <= Math.max(1, top));
  const out = lengths.map((n, i) => ({
    id: `ext${n}`,
    title: `Add ${n} year${n === 1 ? '' : 's'}`,
    note: i === 0 ? 'Shorter commitment' : 'More years to spread the bonus, so a lower cap number now',
    years: n, apy: market, bonus: bonusFor(market, n, 0.35), convert: true,
  }));
  return { offers: out, recommended: out[out.length - 1]?.id, market };
}

// Restructure amounts: all of the salary above the floor, or half.
export function restructureOffers(p, season) {
  const room = restructureRoom(p, season);
  if (!room.max) return { offers: [], recommended: null, reason: room.reason };
  const out = [{ id: 'max', title: 'Convert the maximum', note: `All salary above the floor, spread over ${room.years} years`, amount: room.max }];
  const half = roundTo(room.max / 2);
  if (half >= 1_000_000) out.push({ id: 'half', title: 'Convert half', note: 'Saves less now, pushes less into later years', amount: half });
  return { offers: out, recommended: 'max', reason: null };
}
