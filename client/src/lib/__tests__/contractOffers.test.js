import { describe, it, expect } from 'vitest';
import { extendOffers, marketApy, playerAge, resignOffers, restructureOffers } from '../contractOffers.js';
import { replay, SALARY_FLOOR } from '../offseason.js';

const M = 1e6;
const yr = (cap, base, bonus = 0) => ({ cap, base, bonus, roster: 0, option: 0, gtd: 0 });

describe('contract offers', () => {
  it('ages players from their draft year and prices the market by age', () => {
    const young = { apy: 10 * M, signed: 2024, draft: { year: 2021, round: 3 } };
    const old = { apy: 10 * M, signed: 2024, draft: { year: 2015, round: 3 } };
    expect(playerAge(young, 2027)).toBe(28);
    expect(marketApy(young, 2027)).toBe(11 * M);
    expect(marketApy(old, 2027)).toBe(7 * M);
    // Coming off a first-round rookie deal: the big second contract.
    expect(marketApy({ apy: 5 * M, signed: 2023, draft: { year: 2023, round: 1 } }, 2027)).toBe(11 * M);
    expect(marketApy({ apy: 0 }, 2027)).toBe(SALARY_FLOOR);
  });

  it('offers a short, a market and (when young) a long re-signing', () => {
    const fa = { id: 9, name: 'FA', pos: 'WR', apy: 12 * M, capLast: 14 * M, signed: 2023, draft: { year: 2021, round: 2 } };
    const { offers, recommended } = resignOffers(fa, 2027);
    expect(offers.map((o) => o.years)).toEqual([1, 3, 5]);
    expect(recommended).toBe('mid');
    expect(offers[0].bonus).toBe(0);
    // Older players get shorter deals only.
    const vet = { ...fa, draft: { year: 2014, round: 2 } };
    expect(resignOffers(vet, 2027).offers.map((o) => o.years)).toEqual([1, 2]);
  });

  it('every offer is a valid move', () => {
    const cap = {
      team: 'NYJ', season: 2027, cap_limit: 300 * M, tag_estimates: {},
      players: [{ id: 1, name: 'Starter', pos: 'CB', apy: 15 * M, signed: 2025, draft: { year: 2022, round: 1 }, est: false, lastYear: 2029,
        cap: { 2027: yr(15 * M, 13 * M, 2 * M), 2028: yr(16 * M, 14 * M, 2 * M), 2029: yr(17 * M, 15 * M, 2 * M) } }],
      pending_free_agents: [{ id: 2, name: 'FA', pos: 'LB', apy: 6 * M, capLast: 6 * M, signed: 2024, draft: { year: 2020, round: 4 } }],
    };
    const p = cap.players[0];
    const moves = [
      ...resignOffers(cap.pending_free_agents[0], 2027).offers.slice(1, 2).map((o) => ({ type: 'resign', player: '2', ...o })),
      ...restructureOffers(p, 2027).offers.slice(0, 1).map((o) => ({ type: 'restructure', player: '1', amount: o.amount })),
      ...extendOffers(p, 2027).offers.slice(0, 1).map((o) => ({ type: 'extend', player: '1', ...o })),
    ];
    const r = replay(cap, moves);
    expect(r.ledger.map((l) => l.error)).toEqual([undefined, undefined, undefined]);
    // Restructuring the maximum leaves the base at the floor.
    expect(r.state.players.find((x) => x.id === 1).cap[2027].base).toBe(SALARY_FLOOR);
  });

  it('explains when there is nothing to restructure', () => {
    const p = { est: false, cap: { 2027: yr(5 * M, 5 * M) } };
    const r = restructureOffers(p, 2027);
    expect(r.offers).toHaveLength(0);
    expect(r.reason).toMatch(/Final contract year/);
  });
});
