import { describe, it, expect } from 'vitest';
import { applyMove, capTotals, initialState, releaseImpact, tradeDeadMoney } from '../offseason.js';

const row = (cap, base, bonus = 0, gtd = 0) => ({ cap, base, bonus, roster: 0, option: 0, gtd });
const team = (players, pending = []) => initialState({ team: 'BUF', season: 2027, cap_limit: 300e6, players, pending_free_agents: pending });
const vet = (extra = {}) => ({ id: 1, name: 'Vet', pos: 'WR', cap: { 2027: row(20e6, 20e6), 2028: row(20e6, 20e6) }, ...extra });
const ok = (s, m) => { const r = applyMove(s, m); expect(r.error).toBeUndefined(); return r.state; };

describe('void years', () => {
  it('a restructure with void years spreads the bonus over more years and parks the rest', () => {
    const s = ok(team([vet()]), { type: 'restructure', player: '1', amount: 15e6, voids: 3 });
    const p = s.players[0];
    // 2 real years + 3 void = 5: $3M a year.
    expect(p.cap[2027].cap).toBe(20e6 - 15e6 + 3e6);
    expect(p.cap[2028].cap).toBe(23e6);
    expect(p.void).toBe(9e6);
    expect(p.voidYears).toBe(3);
    // It accelerates the year after the deal ends, and at once on a cut or a trade.
    expect(capTotals(s).future[2029]).toBe(9e6);
    expect(releaseImpact(p, 2027).now).toBe(15e6);
    expect(tradeDeadMoney(p, 2027)).toBe(15e6);
  });

  it('lets a player in his final year be restructured', () => {
    const last = vet({ cap: { 2027: row(20e6, 20e6) } });
    expect(applyMove(team([last]), { type: 'restructure', player: '1', amount: 10e6 }).error).toMatch(/void year/);
    const s = ok(team([last]), { type: 'restructure', player: '1', amount: 10e6, voids: 1 });
    expect(s.players[0].cap[2027].cap).toBe(15e6);
    expect(s.players[0].void).toBe(5e6);
  });

  it('caps proration at five years and void years at four', () => {
    const s = ok(team([vet()]), { type: 'restructure', player: '1', amount: 10e6, voids: 4 });
    expect(s.players[0].void).toBe(6e6); // 5 slots of $2M, 3 of them void
    expect(applyMove(team([vet()]), { type: 'restructure', player: '1', amount: 10e6, voids: 5 }).error).toMatch(/Void years/);
  });

  it('a one-year signing with void years carries a bonus', () => {
    const fa = { id: 9, name: 'Signee', pos: 'CB' };
    const s = ok(team([]), { type: 'sign', player: fa, years: 1, apy: 10e6, bonus: 5e6, voids: 4 });
    const p = s.players[0];
    expect(p.cap[2027].cap).toBe(5e6 + 1e6);
    expect(p.void).toBe(4e6);
    expect(capTotals(s).future[2028]).toBe(4e6);
  });

  it('an extension turns earlier void years into real ones', () => {
    const s0 = ok(team([vet()]), { type: 'restructure', player: '1', amount: 10e6, voids: 2 });
    const s = ok(s0, { type: 'extend', player: '1', years: 2, apy: 20e6, bonus: 0 });
    const p = s.players[0];
    expect(p.void).toBeUndefined();
    // $2.5M a year over 4 slots; the 2 parked slots land on 2029 and 2030.
    expect(p.cap[2029].bonus + p.cap[2030].bonus).toBe(5e6);
  });
});

describe('pay cuts', () => {
  const pc = (extra) => vet({ valuation: { apy: 10e6 }, ...extra });
  it('takes a cut down to about his market price', () => {
    const s = ok(team([pc()]), { type: 'paycut', player: '1', amount: 9.5e6 });
    expect(s.players[0].cap[2027].cap).toBe(9.5e6);
    expect(applyMove(team([pc()]), { type: 'paycut', player: '1', amount: 8e6 }).error).toMatch(/open market/);
  });
  it('takes a bit less for a guarantee', () => {
    const s = ok(team([pc()]), { type: 'paycut', player: '1', amount: 8e6, guarantee: true });
    expect(s.players[0].cap[2027].gtd).toBe(8e6);
  });
  it('refuses below his guaranteed salary, or when cutting him saves nothing', () => {
    const g = pc({ cap: { 2027: row(20e6, 20e6, 0, 15e6), 2028: row(20e6, 20e6) } });
    expect(applyMove(team([g]), { type: 'paycut', player: '1', amount: 12e6 }).error).toMatch(/guaranteed/);
    const all = pc({ cap: { 2027: row(20e6, 20e6, 0, 20e6) } });
    expect(applyMove(team([all]), { type: 'paycut', player: '1', amount: 19e6 }).error).toMatch(/guaranteed|saves nothing/);
  });
  it('one per player per offseason', () => {
    const s = ok(team([pc()]), { type: 'paycut', player: '1', amount: 15e6 });
    expect(applyMove(s, { type: 'paycut', player: '1', amount: 12e6 }).error).toMatch(/already/);
  });
});
