import { describe, it, expect } from 'vitest';
import { capTimeline, negotiationEntry, scenarios, situations } from '../contractDesk.js';
import { replay } from '../offseason.js';
import { askOf, negotiate } from '../freeAgency.js';

const M = 1e6;
const row = (cap, base, bonus = 0, gtd = 0) => ({ cap, base, bonus, roster: 0, option: 0, gtd });
const cap = {
  team: 'NYJ', season: 2027, cap_limit: 250 * M, tag_estimates: { WR: 25 * M },
  pending_free_agents: [{ id: 9, name: 'Own WR', pos: 'WR', apy: 10 * M, capLast: 10 * M, team: 'NYJ', signed: 2023, draft: { year: 2021, round: 2 } }],
  players: [
    { id: 1, name: 'Star QB', pos: 'QB', apy: 50 * M, years: 4, signed: 2025, lastYear: 2029, draft: { year: 2019 },
      cap: { 2027: row(45 * M, 40 * M, 5 * M), 2028: row(50 * M, 45 * M, 5 * M), 2029: row(50 * M, 45 * M, 5 * M) } },
    { id: 2, name: 'Old WR', pos: 'WR', apy: 12 * M, years: 2, signed: 2026, lastYear: 2027, draft: { year: 2015 }, cap: { 2027: row(12 * M, 12 * M) } },
    { id: 3, name: 'Young CB', pos: 'CB', apy: 3 * M, years: 4, signed: 2024, lastYear: 2027, draft: { year: 2024, round: 1 }, cap: { 2027: row(3 * M, 2 * M, 1 * M) } },
  ],
};
const { state } = replay(cap, []);

describe('contract desk', () => {
  it('lays out every scenario with this-year and later effects', () => {
    const list = scenarios(state, state.players.find((p) => p.id === 1));
    expect(list.map((s) => s.id)).toEqual(['keep', 'restructure', 'extend', 'release', 'june']);
    const re = list.find((s) => s.id === 'restructure');
    expect(re.thisYear).toBeGreaterThan(0);
    expect(re.later).toBeLessThan(0);
    // Restructuring moves money, it doesn't create it.
    expect(re.thisYear + re.later).toBeCloseTo(0, -5);
    const keep = list.find((s) => s.id === 'keep');
    expect(keep.thisYear).toBe(0);
  });

  it('draws a release as dead money and no cap number', () => {
    const t = capTimeline(state, { type: 'release', player: '1', postJune1: true }, '1');
    expect(t.rows[0].now).toBe(0);
    expect(t.rows[0].dead).toBe(5 * M);
    expect(t.rows[1].dead).toBe(10 * M);
  });

  it('offers a pending free agent walk, re-sign and tag', () => {
    const list = scenarios(state, state.pending[0], { pending: true });
    expect(list.map((s) => s.id)).toEqual(['walk', 'resign', 'tag']);
    expect(list.find((s) => s.id === 'resign').thisYear).toBeLessThan(0);
  });

  it('spots situations', () => {
    const starters = new Set(['Young CB', 'Star QB']);
    expect(situations(state.players.find((p) => p.id === 3), state, starters).map((s) => s.id)).toContain('second');
    expect(situations(state.players.find((p) => p.id === 2), state, starters).map((s) => s.id)).toContain('cut');
    expect(situations(state.players.find((p) => p.id === 1), state, starters).map((s) => s.id)).toContain('room');
  });

  it('negotiates re-signs: his ask signs, a lowball is turned down', () => {
    const e = negotiationEntry(state.pending[0], { season: 2027, team: 'NYJ', seed: 's' });
    expect(negotiate(askOf(e), e).kind).toBe('accept');
    expect(negotiate({ ...askOf(e), apy: askOf(e).apy / 2, bonus: 0 }, e).kind).toBe('reject');
  });
});
