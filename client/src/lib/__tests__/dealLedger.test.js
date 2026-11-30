import { describe, it, expect } from 'vitest';
import { replay, guaranteedLeft, cashOf } from '../offseason.js';
import { dealLedger } from '../contractDesk.js';
import { offerScore } from '../freeAgency.js';

const M = 1e6;
const yr = (cap, base, bonus = 0, gtd = 0) => ({ cap, base, bonus, roster: 0, option: 0, gtd });
const cap = {
  team: 'NYJ', season: 2027, cap_limit: 300 * M, tag_estimates: { WR: 28 * M },
  players: [
    { id: 1, name: 'WR', pos: 'WR', apy: 20 * M, est: false, lastYear: 2029,
      cap: { 2027: yr(20 * M, 16 * M, 4 * M, 16 * M), 2028: yr(22 * M, 18 * M, 4 * M), 2029: yr(24 * M, 20 * M, 4 * M) } },
  ],
  pending_free_agents: [{ id: 2, name: 'FA', pos: 'WR', capLast: 8 * M }],
};
const state = replay(cap, []).state;

describe('deal ledger (contract desk compare)', () => {
  it('current deal: cap, cash, dead if cut each year, guarantees left', () => {
    const l = dealLedger(state, null, '1');
    expect(l.rows.slice(0, 3).map((r) => r.cap)).toEqual([20 * M, 22 * M, 24 * M]);
    expect(l.rows.slice(0, 3).map((r) => r.cash)).toEqual([16 * M, 18 * M, 20 * M]);
    // Cut before 2027: 12M proration + 16M guaranteed; before 2028: 8M; before 2029: 4M.
    expect(l.rows.slice(0, 3).map((r) => r.cut)).toEqual([28 * M, 8 * M, 4 * M]);
    expect(l.gtd).toBe(16 * M);
  });

  it('restructure: same cash in total, paid now; future cut cost goes up', () => {
    const a = dealLedger(state, null, '1');
    const b = dealLedger(state, { type: 'restructure', player: '1', amount: 9 * M }, '1');
    expect(b.cash).toBe(a.cash);
    expect(b.rows[0].cap).toBe(20 * M - 9 * M + 3 * M);
    expect(b.rows[1].cut).toBe(a.rows[1].cut + 6 * M);
    // His 2027 salary was already guaranteed, so converting it adds none.
    expect(b.gtd).toBe(a.gtd);
    // Converting a non-guaranteed salary guarantees it.
    const open = replay({ ...cap, players: [{ ...cap.players[0], cap: { ...cap.players[0].cap, 2027: yr(20 * M, 16 * M, 4 * M, 0) } }] }, []).state;
    expect(dealLedger(open, { type: 'restructure', player: '1', amount: 9 * M }, '1').gtd).toBe(9 * M);
  });

  it('release now vs after June 1: same dead money in total, split differently; guaranteed salary still paid', () => {
    const now = dealLedger(state, { type: 'release', player: '1' }, '1');
    const june = dealLedger(state, { type: 'release', player: '1', postJune1: true }, '1');
    expect(now.rows[0].cap).toBe(28 * M);
    expect(june.rows[0].cap).toBe(20 * M);
    expect(june.rows[1].cap).toBe(8 * M);
    expect(now.cap).toBe(june.cap);
    expect(now.rows[0].cash).toBe(16 * M);
    expect(now.rows[0].cut).toBeNull();
  });

  it('re-sign with a named guarantee: front-loaded guaranteed salary, bonus paid in year one', () => {
    const l = dealLedger(state, { type: 'resign', player: '2', years: 4, apy: 10 * M, bonus: 8 * M, gtd: 24 * M }, '2');
    const p = replay(cap, [{ type: 'resign', player: '2', years: 4, apy: 10 * M, bonus: 8 * M, gtd: 24 * M }]).state.players.find((x) => x.id === 2);
    expect(guaranteedLeft(p, 2027)).toBe(24 * M);
    expect(p.cap[2027].gtd).toBe(8 * M); // base 8M a year: 16M guaranteed salary over two years
    expect(p.cap[2028].gtd).toBe(8 * M);
    expect(p.cap[2029].gtd).toBe(0);
    expect(cashOf(p.cap[2027])).toBe(16 * M);
    expect(l.rows[0].cut).toBe(8 * M + 16 * M);
    expect(replay(cap, [{ type: 'resign', player: '2', years: 2, apy: 5 * M, bonus: 0, gtd: 11 * M }]).ledger[0].error).toMatch(/Guarantees/);
  });

  it('players value more guaranteed money', () => {
    const o = { years: 4, apy: 10 * M, bonus: 8 * M };
    expect(offerScore({ ...o, gtd: 30 * M }, 4)).toBeGreaterThan(offerScore(o, 4));
  });
});
