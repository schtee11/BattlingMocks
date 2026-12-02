import { describe, it, expect } from 'vitest';
import { capTotals, cpuCapMoves, initialState, partnerState, CPU_CUSHION } from '../offseason.js';

// Contracts with yearly rows: [cap, base, bonus] per season from 2027.
const player = (id, name, rows, extra = {}) => ({
  id, name, pos: 'WR',
  cap: Object.fromEntries(rows.map(([cap, base, bonus], i) => [2027 + i, { cap, base, bonus, roster: 0, option: 0, gtd: 0 }])),
  ...extra,
});
const team = (players, limit) => ({ team: 'BUF', season: 2027, cap_limit: limit, players, pending_free_agents: [] });

describe('CPU teams get under the cap before dealing', () => {
  const star = player(1, 'Star', [[40e6, 38e6, 2e6], [40e6, 38e6, 2e6], [40e6, 38e6, 2e6], [40e6, 38e6, 2e6]], { chart: { spot: 'WR', rank: 1 } });
  const vet = player(2, 'Overpaid backup', [[12e6, 12e6, 0]], { chart: { spot: 'WR', rank: 3 }, valuation: { apy: 1e6 } });
  const kid = player(3, 'Cheap backup', [[1e6, 1e6, 0]], { chart: { spot: 'WR', rank: 2 } });

  it('restructures first, only as much as needed, and nobody leaves', () => {
    const s = initialState(team([star, vet, kid], 50e6)); // $3M over
    const r = cpuCapMoves(s);
    expect(r.moves.map((m) => m.type)).toEqual(['restructure']);
    expect(capTotals(r.state).capSpace).toBeGreaterThanOrEqual(CPU_CUSHION);
    expect(capTotals(r.state).capSpace).toBeLessThan(CPU_CUSHION + 1e6);
    expect(r.state.players).toHaveLength(3);
  });

  it('then releases the most overpaid backup, never the starter first', () => {
    const noRoom = player(1, 'Star', [[40e6, 40e6, 0]], { chart: { spot: 'WR', rank: 1 } }); // final year: can't restructure
    const r = cpuCapMoves(initialState(team([noRoom, vet, kid], 50e6)));
    expect(r.moves.map((m) => m.label)).toEqual(['Released Overpaid backup']);
  });

  it('leaves a team with room alone, and partnerState reports the moves', () => {
    expect(cpuCapMoves(initialState(team([star, vet, kid], 100e6))).moves).toEqual([]);
    const p = partnerState(team([star, vet, kid], 50e6), { team: 'MIA', tradeLog: [] });
    expect(p.capMoves).toHaveLength(1);
    expect(capTotals(p).capSpace).toBeGreaterThanOrEqual(CPU_CUSHION);
  });
});
