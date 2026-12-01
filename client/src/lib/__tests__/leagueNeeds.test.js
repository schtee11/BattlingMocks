import { describe, it, expect } from 'vitest';
import { replay } from '../offseason.js';
import { rosterNeeds, gradeFromPct } from '../teamNeeds.js';

const M = 1e6;
const yr = (cap) => ({ cap, base: cap, bonus: 0, roster: 0, option: 0, gtd: 0 });
// League: grades are percentiles of market value at the position.
const q = (top) => Array.from({ length: 21 }, (_, i) => Math.round((0.004 + (top - 0.004) * (i / 20)) * 10000) / 10000);
const league = {
  quantiles: Object.fromEntries(['QB', 'RB', 'WR', 'TE', 'OT', 'IOL', 'ED', 'IDL', 'LB', 'CB', 'S'].map((g) => [g, q(g === 'QB' ? 0.2 : 0.1)])),
  starters: Object.fromEntries(['QB', 'RB', 'WR', 'TE', 'OT', 'IOL', 'ED', 'IDL', 'LB', 'CB', 'S'].map((g) => [g, { median: 0.8, p25: 0.6 }])),
  weight: { QB: 1.7, RB: 0.75, CB: 0.9 },
  rookies: [{ maxPick: 10, grade: 0.8 }, { maxPick: 64, grade: 0.5 }, { maxPick: 260, grade: 0.05 }],
};
const player = (id, name, pos, pct, extra = {}) => ({ id, name, pos, apy: 1 * M, signed: 2024, est: false, lastYear: 2029, cap: { 2027: yr(1 * M), 2028: yr(1 * M) }, valuation: { pct, last_share: 0.9 }, ...extra });
const cap = (players) => ({ team: 'NYJ', season: 2027, cap_limit: 300 * M, tag_estimates: {}, players, pending_free_agents: [], valuation_meta: { league } });

describe('team needs against the league', () => {
  it('grades by market value percentile at the position', () => {
    expect(gradeFromPct(league, 'CB', 0.1)).toBe(1);
    expect(gradeFromPct(league, 'CB', 0.004)).toBe(0);
    expect(gradeFromPct(league, 'EDGE', 0.052)).toBeCloseTo(0.5, 1);
  });

  it('a cheap breakout starter is not a need; an empty spot is', () => {
    const needs = rosterNeeds(replay(cap([
      player(1, 'Breakout CB', 'CB', 0.09, { apy: 1 * M }), player(2, 'CB Two', 'CB', 0.085), player(3, 'CB Three', 'CB', 0.088),
      player(4, 'Backup CB', 'CB', 0.07),
    ]), []).state);
    const cb = needs.find((n) => n.pos === 'CB');
    const qb = needs.find((n) => n.pos === 'QB');
    expect(cb.score).toBeLessThan(0.15);
    expect(cb.note).toMatch(/median starter|set/i);
    expect(qb.score).toBeGreaterThan(0.9);
    expect(qb.note).toMatch(/No QB under contract/);
    expect(needs[0].pos).toBe('QB');
  });

  it('names the weak starter and moves when a player signs', () => {
    const base = cap([player(1, 'Weak QB', 'QB', 0.03)]);
    const before = rosterNeeds(replay(base, []).state).find((n) => n.pos === 'QB');
    expect(before.note).toMatch(/Weak QB grades \d+th percentile/);
    const signed = { type: 'sign', player: { id: 9, name: 'Good QB', pos: 'QB', valuation: { pct: 0.19 } }, years: 2, apy: 40 * M, bonus: 0 };
    const after = rosterNeeds(replay(base, [signed]).state).find((n) => n.pos === 'QB');
    expect(after.score).toBeLessThan(before.score - 0.3);
    expect(after.starters).toEqual(['Good QB']);
  });

  it('grades a drafted rookie by what picks there do in year one', () => {
    const base = cap([]);
    const r = replay(base, [{ type: 'draft', picks: [{ pick: 5, round: 1, name: 'Top QB', pos: 'QB' }] }]);
    const qb = rosterNeeds(r.state).find((n) => n.pos === 'QB');
    expect(qb.slots[0]).toMatchObject({ name: 'Top QB', basis: 'rookie', grade: 0.8 });
  });
});

describe('the GM’s own order', async () => {
  const { applyNeedsOrder, needNames } = await import('../teamNeeds.js');
  const data = ['QB', 'RB', 'CB', 'S', 'WR'].map((pos, i) => ({ pos, score: 1 - i / 10, note: `${pos} note` }));
  it('puts his positions first, keeps the data for the rest, and drops "not a need"', () => {
    const out = applyNeedsOrder(data, { top: ['CB', 'S'], off: ['RB'] });
    expect(out.map((n) => n.pos)).toEqual(['CB', 'S', 'QB', 'WR', 'RB']);
    expect(out[0]).toMatchObject({ custom: true, note: 'CB note' });
    expect(out[4]).toMatchObject({ dismissed: true });
    expect(needNames(out, 5)).toEqual(['CB', 'S', 'QB', 'WR']);
  });
  it('follows the data with no order, and ignores unknown positions', () => {
    expect(applyNeedsOrder(data, null)).toBe(data);
    expect(applyNeedsOrder(data, { top: ['K', 'WR'], off: [] }).map((n) => n.pos)[0]).toBe('WR');
  });
});

describe('snaps walking out the door', () => {
  const withPending = (pending) => ({ ...cap([player(1, 'Starter QB', 'QB', 0.19)]), pending_free_agents: pending, valuation_meta: { league: { ...league, vacancy_weight: 1 } } });
  it('counts a departing starter, not a backup who filled in', () => {
    const backup = rosterNeeds(replay(withPending([{ id: 7, name: 'Fill-in QB', pos: 'QB', valuation: { last_share: 0.6, pct: 0.02 } }]), []).state).find((n) => n.pos === 'QB');
    const starter = rosterNeeds(replay(withPending([{ id: 8, name: 'Better QB', pos: 'QB', valuation: { last_share: 0.9, pct: 0.2 } }]), []).state).find((n) => n.pos === 'QB');
    expect(backup.leaving).toEqual([]);
    expect(starter.leaving).toEqual(['Better QB']);
    expect(starter.score).toBeGreaterThan(backup.score);
  });
});
