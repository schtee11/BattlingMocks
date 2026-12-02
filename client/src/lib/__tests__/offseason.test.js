import { describe, it, expect } from 'vitest';
import { replay, previewMove, releaseImpact, restructureRoom, tagCost, initialState, capTotals, SALARY_FLOOR } from '../offseason.js';

const M = 1e6;
const yr = (cap, base, bonus, extra = {}) => ({ cap, base, bonus, roster: 0, option: 0, gtd: 0, ...extra });

// Garrett Wilson's real 2027-2030 rows (option proration and roster bonus).
const wilson = {
  id: 10055, name: 'Garrett Wilson', pos: 'WR', apy: 32.5 * M, gtd: 38.3 * M, years: 4, est: false, lastYear: 2030,
  cap: {
    2027: { cap: 23.25 * M, base: 13.5 * M, bonus: 2.75 * M, roster: 1 * M, option: 6 * M, gtd: 24.5 * M },
    2028: { cap: 35.925181 * M, base: 26.175181 * M, bonus: 2.75 * M, roster: 1 * M, option: 6 * M, gtd: 0 },
    2029: { cap: 36.574819 * M, base: 26.824819 * M, bonus: 2.75 * M, roster: 1 * M, option: 6 * M, gtd: 0 },
    2030: { cap: 38.5 * M, base: 31.5 * M, bonus: 0, roster: 1 * M, option: 6 * M, gtd: 0 },
  },
};
const vet = { id: 2, name: 'Vet Guard', pos: 'RG', apy: 8 * M, gtd: 0, years: 3, est: false, lastYear: 2028, void: 2 * M,
  cap: { 2027: yr(9 * M, 7 * M, 2 * M), 2028: yr(9 * M, 7 * M, 2 * M) } };
const rookie = { id: 3, name: 'New Rookie', pos: 'ED', apy: 10 * M, gtd: 40 * M, years: 4, est: true, lastYear: 2029,
  cap: { 2027: { cap: 10 * M }, 2028: { cap: 10 * M }, 2029: { cap: 10 * M } } };
const cheap = Array.from({ length: 3 }, (_, i) => ({ id: 100 + i, name: `Depth ${i}`, pos: 'LB', apy: M, est: false, lastYear: 2027, cap: { 2027: yr(M, M, 0) } }));

const cap = {
  team: 'NYJ', season: 2027, cap_limit: 300 * M,
  tag_estimates: { WR: 30 * M, QB: 50 * M },
  players: [wilson, vet, rookie, ...cheap],
  pending_free_agents: [
    { id: 50, name: 'Star WR', pos: 'WR', apy: 20 * M, capLast: 27 * M },
    { id: 51, name: 'Backup QB', pos: 'QB', apy: 2 * M, capLast: 2 * M },
  ],
};

describe('offseason engine', () => {
  it('starts from the contracts unchanged', () => {
    const t = capTotals(initialState(cap));
    expect(t.top51).toBe(23.25 * M + 9 * M + 10 * M + 3 * M);
    expect(t.capSpace).toBe(300 * M - t.top51);
    expect(t.future[2028]).toBeCloseTo((35.925181 + 9 + 10) * M);
  });

  it('release accelerates proration, void years and guaranteed salary', () => {
    // Pre-June 1: (2.75*3 + 6*4) proration + min(24.5, 13.5+1) salary = 46.75
    expect(releaseImpact(wilson, 2027)).toEqual({ now: 46.75 * M, next: 0, estimate: false });
    // Post-June 1: this year's 8.75 proration + 14.5 salary now, the rest next year.
    expect(releaseImpact(wilson, 2027, true)).toEqual({ now: 23.25 * M, next: 23.5 * M, estimate: false });
    // Void-year bonus is dead money too.
    expect(releaseImpact(vet, 2027).now).toBe(6 * M);
    // Estimate: 3 of 4 years left => 3/4 of the guarantee.
    expect(releaseImpact(rookie, 2027)).toEqual({ now: 30 * M, next: 0, estimate: true });
  });

  it('replays a release into dead money and cap space', () => {
    const { state, ledger, totals } = replay(cap, [{ type: 'release', player: 2 }]);
    expect(state.players.some((p) => p.id === 2)).toBe(false);
    expect(totals.dead).toBe(6 * M);
    expect(ledger[0].delta).toBe(9 * M - 6 * M);
    expect(ledger[0].label).toBe('Released Vet Guard');
  });

  it('limits post-June 1 releases to two', () => {
    const moves = [100, 101, 102].map((id) => ({ type: 'release', player: id, postJune1: true }));
    const { ledger } = replay(cap, moves);
    expect(ledger.map((l) => !!l.error)).toEqual([false, false, true]);
  });

  it('restructure converts salary to a prorated bonus', () => {
    const room = restructureRoom(wilson, 2027);
    expect(room.max).toBe(13.5 * M - SALARY_FLOOR);
    expect(room.years).toBe(4);
    const { state, ledger } = replay(cap, [{ type: 'restructure', player: 10055, amount: 8 * M }]);
    const w = state.players.find((p) => p.id === 10055);
    expect(w.cap[2027].cap).toBe(23.25 * M - 6 * M);
    expect(w.cap[2028].cap).toBeCloseTo(35.925181 * M + 2 * M);
    expect(w.cap[2030].bonus).toBe(2 * M);
    expect(ledger[0].delta).toBe(6 * M);
    expect(w.moves).toEqual(['Restructured']);
  });

  it('refuses restructures that the contract can’t support', () => {
    expect(restructureRoom(rookie, 2027).max).toBe(0);
    expect(restructureRoom(cheap[0], 2027).reason).toMatch(/Final contract year/);
    const { ledger } = replay(cap, [{ type: 'restructure', player: 10055, amount: 20 * M }]);
    expect(ledger[0].error).toBeTruthy();
  });

  it('a later move on a released player is flagged, not applied', () => {
    const { ledger, totals } = replay(cap, [
      { type: 'release', player: 2 },
      { type: 'restructure', player: 2, amount: M },
    ]);
    expect(ledger[1].error).toBe('Player is no longer under contract');
    expect(ledger[1].label).toBe('Restructure a player');
    expect(totals.dead).toBe(6 * M);
  });

  it('extends a contract with new years and a prorated bonus', () => {
    const { state } = replay(cap, [{ type: 'extend', player: 2, years: 3, apy: 10 * M, bonus: 10 * M, convert: true }]);
    const v = state.players.find((p) => p.id === 2);
    expect(v.lastYear).toBe(2031);
    // Bonus 10M + converted (7M - floor) spread over 5 years (2027-2031).
    const total = 10 * M + (7 * M - SALARY_FLOOR);
    expect(v.cap[2027].base).toBe(SALARY_FLOOR);
    expect(v.cap[2029].base).toBe(Math.round((30 * M - 10 * M) / 3));
    expect(v.cap[2031].bonus).toBe(Math.round(total / 5));
    const sumBonus = Object.values(v.cap).reduce((a, y) => a + y.bonus, 0);
    // His $2M of void-year proration now lands on the first added year.
    expect(sumBonus).toBe(4 * M + total + 2 * M);
    expect(v.void).toBeUndefined();
    expect(replay(cap, [{ type: 'extend', player: 3, years: 2, apy: 5 * M, bonus: 0 }]).ledger[0].error).toMatch(/breakdown/);
  });

  it('re-signs a pending free agent onto the books', () => {
    const { state, totals } = replay(cap, [{ type: 'resign', player: 50, years: 4, apy: 25 * M, bonus: 20 * M }]);
    const s = state.players.find((p) => p.id === 50);
    expect(state.pending.some((p) => p.id === 50)).toBe(false);
    expect(s.cap[2027].cap).toBe(20 * M + 5 * M);
    expect(Object.keys(s.cap)).toEqual(['2027', '2028', '2029', '2030']);
    expect(totals.underContract).toBe(7);
  });

  it('franchise tag costs the larger of the tag figure and 120% of last cap', () => {
    expect(tagCost(cap.pending_free_agents[0], cap.tag_estimates)).toBe(32.4 * M);
    expect(tagCost(cap.pending_free_agents[1], cap.tag_estimates)).toBe(50 * M);
    const { ledger } = replay(cap, [{ type: 'tag', player: 51 }, { type: 'tag', player: 50 }]);
    expect(ledger[0].delta).toBe(-50 * M);
    expect(ledger[1].error).toMatch(/already used/);
  });

  it('previews a move without changing the state', () => {
    const state = initialState(cap);
    const p = previewMove(state, { type: 'release', player: 10055 });
    expect(p.delta).toBe(23.25 * M - 46.75 * M);
    expect(state.players).toHaveLength(6);
    expect(previewMove(state, { type: 'release', player: 999 }).error).toBeTruthy();
  });
});
