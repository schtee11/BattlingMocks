import { describe, it, expect } from 'vitest';
import { rookieContract, minimumSalary } from '../rookieScale.js';
import { replay, placeholderDraft, releaseImpact } from '../offseason.js';

const M = 1e6;
const CAP = 326.9 * M;

describe('rookie scale', () => {
  it('uses the CBA minimums for a 2027 rookie', () => {
    expect(minimumSalary(2027, 0)).toBe(930_000);
    expect(minimumSalary(2030, 3)).toBe(1_325_000);
  });

  it('pays the first pick most and falls with each slot', () => {
    const totals = [1, 2, 10, 32, 33, 64, 100, 150, 220, 257].map((p) => rookieContract(p, 1, 2027, CAP).total);
    for (let i = 1; i < totals.length; i++) expect(totals[i]).toBeLessThanOrEqual(totals[i - 1]);
    // About $57M for the first pick at a $327M cap, about $5M for the last.
    expect(totals[0] / M).toBeGreaterThan(54);
    expect(totals[0] / M).toBeLessThan(60);
    expect(totals[totals.length - 1] / M).toBeLessThan(5.5);
  });

  it('builds four years whose cap numbers add up, bonus prorated evenly', () => {
    const c = rookieContract(12, 1, 2027, CAP);
    expect(Object.keys(c.cap).map(Number)).toEqual([2027, 2028, 2029, 2030]);
    const sum = Object.values(c.cap).reduce((a, y) => a + y.cap, 0);
    expect(sum).toBe(c.total);
    expect(Object.values(c.cap).reduce((a, y) => a + y.bonus, 0)).toBe(c.bonus);
    expect(c.cap[2027].base).toBe(930_000);
    expect(c.cap[2028].base).toBeLessThan(c.cap[2030].base);
    // First round: base salary guaranteed. Later rounds: bonus only.
    expect(c.cap[2029].gtd).toBe(c.cap[2029].base);
    expect(rookieContract(80, 3, 2027, CAP).cap[2029].gtd).toBe(0);
  });
});

describe('draft move', () => {
  const cap = {
    team: 'NYJ', season: 2027, cap_limit: CAP, tag_estimates: {},
    players: Array.from({ length: 51 }, (_, i) => ({ id: i + 1, name: `Vet ${i}`, pos: 'LB', apy: M, est: false, lastYear: 2027, cap: { 2027: { cap: M, base: M, bonus: 0, roster: 0, option: 0, gtd: 0 } } })),
    pending_free_agents: [],
  };
  const picks = [{ pick_number: 5, round: 1 }, { pick_number: 210, round: 7 }];

  it('signs every pick and only the top 51 count', () => {
    const move = placeholderDraft(picks);
    const r = replay(cap, [move]);
    expect(r.ledger[0].error).toBeUndefined();
    expect(r.state.players).toHaveLength(53);
    const top = rookieContract(5, 1, 2027, CAP).cap[2027].cap;
    const late = rookieContract(210, 7, 2027, CAP).cap[2027].cap;
    // The first-rounder pushes a $1M vet out of the top 51; the
    // seventh-rounder earns less than that vet, so he doesn't count yet.
    expect(late).toBeLessThan(M);
    expect(r.ledger[0].delta).toBe(-(top - M));
    expect(r.state.drafted.count).toBe(2);
  });

  it('allows one class per offseason and no rookie extensions', () => {
    const move = placeholderDraft(picks);
    const r = replay(cap, [move, move, { type: 'extend', player: 'draft-5', years: 2, apy: 20 * M, bonus: 0 }]);
    expect(r.ledger[1].error).toMatch(/already signed/);
    expect(r.ledger[2].error).toMatch(/rookie contract/i);
  });

  it('releasing a first-round rookie leaves his bonus and guaranteed salary', () => {
    const r = replay(cap, [placeholderDraft(picks)]);
    const p = r.state.players.find((x) => x.id === 'draft-5');
    const c = rookieContract(5, 1, 2027, CAP);
    expect(releaseImpact(p, 2027).now).toBe(c.total);
  });
});
