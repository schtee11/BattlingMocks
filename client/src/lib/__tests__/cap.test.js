import { describe, it, expect } from 'vitest';
import { money, pct, capPos, spendByPosition, lastContractYear, sortContracts } from '../cap.js';

const players = [
  { name: 'Wilson', pos: 'WR', apy: 32.5e6, cap: { 2027: { cap: 23.25e6, gtd: 24.5e6 }, 2028: { cap: 35.9e6 } } },
  { name: 'Tippmann', pos: 'RG', apy: 14e6, cap: { 2027: { cap: 14.1e6, gtd: 0 } } },
  { name: 'Hall', pos: 'RB', apy: 15e6, cap: { 2027: { cap: 14.5e6, gtd: 10e6 }, 2028: { cap: 15e6 }, 2029: { cap: 15e6 } } },
  { name: 'Center', pos: 'C', apy: 3e6, cap: { 2027: { cap: 3e6 } } },
];

describe('cap helpers', () => {
  it('formats money', () => {
    expect(money(23_250_000)).toBe('$23.3M');
    expect(money(950_000)).toBe('$950K');
    expect(money(-4_200_000)).toBe('-$4.2M');
    expect(money(326_900_000)).toBe('$327M');
    expect(money(5e6, { sign: true })).toBe('+$5.0M');
    expect(money(null)).toBe('—');
  });

  it('formats percent of cap', () => {
    expect(pct(32.7e6, 327e6)).toBe('10.0%');
    expect(pct(1, 0)).toBe('—');
  });

  it('maps OTC positions', () => {
    expect(capPos('LT')).toBe('OT');
    expect(capPos('rg')).toBe('IOL');
    expect(capPos('ED')).toBe('EDGE');
    expect(capPos('IDL')).toBe('DT');
    expect(capPos('FB')).toBe('RB');
  });

  it('groups spend by position', () => {
    const g = spendByPosition(players, 2027);
    expect(g[0]).toEqual({ pos: 'WR', total: 23.25e6, count: 1 });
    expect(g.find((x) => x.pos === 'IOL')).toEqual({ pos: 'IOL', total: 17.1e6, count: 2 });
  });

  it('finds the last contract year and sorts', () => {
    expect(lastContractYear(players[2])).toBe(2029);
    expect(sortContracts(players, 2027).map((p) => p.name)).toEqual(['Wilson', 'Hall', 'Tippmann', 'Center']);
    expect(sortContracts(players, 2027, 'through', 'desc')[0].name).toBe('Hall');
    expect(sortContracts(players, 2027, 'name', 'asc').map((p) => p.name)).toEqual(['Center', 'Hall', 'Tippmann', 'Wilson']);
    expect(sortContracts(players, 2027, 'gtd')[0].name).toBe('Wilson');
  });
});
