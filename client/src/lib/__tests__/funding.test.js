import { describe, it, expect } from 'vitest';
import { brokenBy, replay } from '../offseason.js';
import { fundPlan } from '../capIdeas.js';

const M = 1e6;
const yr = (cap, base, bonus = 0) => ({ cap, base, bonus, roster: 0, option: 0, gtd: 0 });
// 300M cap, 290M committed: QB 60M (restructurable), plus filler.
const cap = {
  team: 'KC', season: 2027, cap_limit: 300 * M, tag_estimates: {},
  players: [
    { id: 1, name: 'QB', pos: 'QB', apy: 60 * M, est: false, lastYear: 2030,
      cap: { 2027: yr(60 * M, 50 * M, 10 * M), 2028: yr(60 * M, 50 * M, 10 * M), 2029: yr(60 * M, 50 * M, 10 * M), 2030: yr(60 * M, 50 * M, 10 * M) } },
    { id: 2, name: 'Vet LB', pos: 'LB', apy: 8 * M, est: false, lastYear: 2028, cap: { 2027: yr(8 * M, 8 * M), 2028: yr(8 * M, 8 * M) } },
    ...Array.from({ length: 30 }, (_, i) => ({ id: 100 + i, name: `P${i}`, pos: 'OL', apy: 7.4 * M, est: false, lastYear: 2027, cap: { 2027: yr(7.4 * M, 7.4 * M) } })),
  ],
  pending_free_agents: [],
};
const sign = { type: 'sign', player: { id: 'fa', name: 'FA WR', pos: 'WR' }, years: 3, apy: 30 * M, bonus: 0 };

describe('undo warnings and funding', () => {
  it('names the signing a restructure paid for before it is undone', () => {
    const moves = [{ type: 'restructure', player: '1', amount: 48 * M }, sign];
    expect(replay(cap, moves).ledger.every((l) => !l.error)).toBe(true);
    const b = brokenBy(cap, moves, 0);
    expect(b).toHaveLength(1);
    expect(b[0].label).toMatch(/Signed FA WR/);
    expect(b[0].error).toMatch(/Not enough cap space/);
    expect(brokenBy(cap, moves, 1)).toEqual([]);
  });

  it('plans the room for a blocked signing, restructures first, and the plan works', () => {
    const state = replay(cap, []).state;
    const plan = fundPlan(state, sign);
    expect(plan.covered).toBe(true);
    expect(plan.steps[0].kind).toBe('restructure');
    const after = replay(cap, [...plan.steps.map((s) => s.move), sign]);
    expect(after.ledger.every((l) => !l.error)).toBe(true);
    expect(fundPlan(after.state, { ...sign, player: { id: 'fa2', name: 'X' }, apy: 2 * M })).toBeNull();
    const huge = fundPlan(state, { ...sign, apy: 200 * M });
    expect(huge.covered).toBe(false);
    expect(huge.left).toBeGreaterThan(0);
  });
});
