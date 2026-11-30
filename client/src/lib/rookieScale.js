// Rookie contracts (GM Desk Phase 3).
//
// Every drafted player signs a four-year deal whose value is set by draft
// slot. The league publishes the exact scale each spring; until then these
// are estimates: slot values from the 2025 class (total value and signing
// bonus by overall pick), grown with the salary cap, over the CBA minimum
// salaries for a player's first four seasons. Base salary money above the
// minimums rises through years two to four, as real rookie deals do.
// First-round contracts are fully guaranteed; later rounds guarantee only
// the signing bonus.

export const ROOKIE_YEARS = 4;
const CAP_2025 = 279_200_000;
const M = 1e6;

// [overall pick, total value, signing bonus], 2025 dollars.
const ANCHORS = [
  [1, 48.8, 32.0], [2, 46.6, 30.6], [3, 44.2, 28.6], [5, 38.5, 24.6], [8, 31.0, 19.0],
  [10, 25.0, 14.9], [16, 19.4, 10.9], [24, 16.0, 8.4], [32, 13.6, 6.5],
  [33, 10.4, 4.3], [48, 8.4, 2.9], [64, 6.9, 1.7],
  [65, 6.6, 1.5], [100, 5.9, 1.0], [101, 5.6, 0.95], [140, 4.95, 0.45],
  [141, 4.85, 0.42], [180, 4.6, 0.22], [181, 4.55, 0.2], [220, 4.42, 0.12],
  [221, 4.4, 0.11], [262, 4.3, 0.08],
].map(([pick, total, bonus]) => [pick, total * M, bonus * M]);

// Minimum salary for a player with k credited seasons in a given year: the
// CBA's rookie minimum rises $45K a year, and each credited season adds a
// step on top.
const CREDIT_STEP = [0, 120_000, 190_000, 260_000];
export function minimumSalary(year, credited) {
  return 795_000 + 45_000 * (year - 2024) + CREDIT_STEP[Math.min(credited, 3)];
}

function interpolate(pick) {
  const p = Math.max(1, Math.min(pick, ANCHORS[ANCHORS.length - 1][0]));
  for (let i = 1; i < ANCHORS.length; i++) {
    const [p1, t1, b1] = ANCHORS[i];
    if (p <= p1) {
      const [p0, t0, b0] = ANCHORS[i - 1];
      const f = p1 === p0 ? 0 : (p - p0) / (p1 - p0);
      return { total: t0 + (t1 - t0) * f, bonus: b0 + (b1 - b0) * f };
    }
  }
  const [, t, b] = ANCHORS[ANCHORS.length - 1];
  return { total: t, bonus: b };
}

// The four-year contract for an overall pick, as cap rows keyed by year in
// the same shape as the contracts data.
export function rookieContract(pick, round, season, capLimit) {
  const growth = capLimit ? capLimit / CAP_2025 : 1;
  const slot = interpolate(pick);
  const bonus = Math.round(slot.bonus * growth);
  const mins = Array.from({ length: ROOKIE_YEARS }, (_, k) => minimumSalary(season + k, k));
  const minSum = mins.reduce((a, b) => a + b, 0);
  const extra = Math.max(0, Math.round(slot.total * growth) - bonus - minSum);
  // Years two to four take the money above the minimums, rising 1:2:3.
  const weights = [0, 1, 2, 3];
  const wSum = 6;
  const per = Math.floor(bonus / ROOKIE_YEARS);
  const guaranteed = round === 1;
  const cap = {};
  let allocated = 0;
  mins.forEach((min, k) => {
    const add = k === ROOKIE_YEARS - 1 ? extra - allocated : Math.round((extra * weights[k]) / wSum);
    allocated += add;
    const base = min + add;
    const b = per + (k === 0 ? bonus - per * ROOKIE_YEARS : 0);
    cap[season + k] = { cap: base + b, base, bonus: b, roster: 0, option: 0, gtd: guaranteed ? base : 0 };
  });
  const total = Object.values(cap).reduce((a, y) => a + y.cap, 0);
  return { years: ROOKIE_YEARS, total, bonus, apy: Math.round(total / ROOKIE_YEARS), gtd: bonus + (guaranteed ? total - bonus : 0), cap };
}
