import { describe, it, expect } from 'vitest';
import { activeRoster, depthChart, ROSTER_COUNTS, ROSTER_SIZE } from '../teamNeeds.js';

const league = { quantiles: { WR: [0, 1], QB: [0, 1] }, starters: { wr: { median: 0.6 }, qb: { median: 0.6 } }, backups: {} };
let id = 0;
const pl = (pos, grade, extra = {}) => ({ id: ++id, name: `${pos}${id}`, pos, cap: { 2027: { cap: 1e6, base: 1e6 } }, valuation: { grade, grade_basis: 'performance', last_share: 0.5, last_games: 17 }, ...extra });
const state = (players) => ({ team: 'BUF', season: 2027, players, pending: [], valuationMeta: { league } });

describe('53-man roster', () => {
  it('the typical counts add up to 53', () => {
    expect(Object.values(ROSTER_COUNTS).reduce((a, [, m]) => a + m, 0)).toBe(ROSTER_SIZE);
  });

  it('never keeps more at a position than teams carry, and keeps the best', () => {
    const wrs = Array.from({ length: 9 }, (_, i) => pl('WR', i / 10));
    const r = activeRoster(state(wrs));
    expect(r.groups.find((g) => g.group === 'WR').count).toBe(7);
    expect(r.outside.map((o) => o.name)).toEqual([wrs[1].name, wrs[0].name]);
    expect(r.outside[0].reason).toBe('position');
  });

  it('caps at 53, keeps a high pick and a player too costly to cut, and leaves reserve players out of the count', () => {
    const many = Array.from({ length: 70 }, (_, i) => pl(['WR', 'CB', 'S', 'LB', 'DT', 'EDGE', 'IOL', 'OT', 'RB', 'TE', 'QB'][i % 11], 0.5 + (i % 7) / 100));
    const rookie = pl('WR', 0.01, { rookie: true, pick: 20 });
    const costly = pl('CB', 0.01, { cap: { 2027: { cap: 10e6, base: 2e6, bonus: 8e6 } } });
    const hurt = pl('QB', 0.9, { status: 'reserve' });
    const r = activeRoster(state([...many, rookie, costly, hurt]));
    expect(r.size).toBe(53);
    expect(r.players.has(rookie)).toBe(true);
    expect(r.players.has(costly)).toBe(true);
    expect(r.players.has(hurt)).toBe(false);
    expect(r.reserve).toHaveLength(1);
    // The depth chart is the 53: nobody outside it appears.
    const dc = depthChart(state([...many, rookie, costly, hurt]));
    const names = dc.groups.flatMap((g) => g.players.map((p) => p.name));
    for (const o of r.outside) expect(names).not.toContain(o.name);
  });
});
