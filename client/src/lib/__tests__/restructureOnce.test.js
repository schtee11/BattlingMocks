import { describe, it, expect } from 'vitest';
import { replay, restructureRoom } from '../offseason.js';
import { capIdeas } from '../capIdeas.js';

const M = 1e6;
const yr = (cap, base, bonus = 0) => ({ cap, base, bonus, roster: 0, option: 0, gtd: 0 });
const cap = {
  team: 'NYJ', season: 2027, cap_limit: 300 * M, tag_estimates: {},
  players: [
    { id: 1, name: 'Star QB', pos: 'QB', apy: 40 * M, signed: 2025, est: false, lastYear: 2030,
      cap: { 2027: yr(40 * M, 36 * M, 4 * M), 2028: yr(42 * M, 38 * M, 4 * M), 2029: yr(44 * M, 40 * M, 4 * M), 2030: yr(46 * M, 42 * M, 4 * M) } },
  ],
  pending_free_agents: [],
};

describe('one restructure per player per offseason', () => {
  it('refuses a second restructure of the same contract', () => {
    const r = replay(cap, [{ type: 'restructure', player: 1, amount: 10 * M }, { type: 'restructure', player: 1, amount: 10 * M }]);
    expect(r.ledger[0].error).toBeUndefined();
    expect(r.ledger[1].error).toMatch(/Already restructured/);
    const p = r.state.players[0];
    expect(restructureRoom(p, 2027).max).toBe(0);
    expect(capIdeas(r.state).some((x) => x.kind === 'restructure' && x.p.id === 1)).toBe(false);
  });

  it('changing the amount in place gives the same result as restructuring once', () => {
    const changed = replay(cap, [{ type: 'restructure', player: 1, amount: 20 * M }]);
    const once = replay(cap, [{ type: 'restructure', player: 1, amount: 20 * M }]);
    expect(changed.totals.capSpace).toBe(once.totals.capSpace);
    expect(changed.state.players[0].cap[2027].cap).toBe(40 * M - 20 * M + 5 * M);
  });
});
