import { describe, it, expect } from 'vitest';
import { capIdeas } from '../capIdeas.js';
import { replay } from '../offseason.js';

const M = 1e6;
const row = (cap, base, bonus = 0, gtd = 0) => ({ cap, base, bonus, roster: 0, option: 0, gtd });
const cap = {
  team: 'NYJ', season: 2027, cap_limit: 200 * M, tag_estimates: {}, pending_free_agents: [],
  players: [
    // Big base, years left: restructure room.
    { id: 1, name: 'Star QB', pos: 'QB', apy: 50 * M, years: 4, signed: 2025, cap: { 2027: row(45 * M, 40 * M, 5 * M), 2028: row(50 * M, 45 * M, 5 * M), 2029: row(50 * M, 45 * M, 5 * M) } },
    // No guarantees left: clean release.
    { id: 2, name: 'Old WR', pos: 'WR', apy: 12 * M, years: 2, signed: 2026, cap: { 2027: row(12 * M, 12 * M) } },
    // Mostly dead money: release saves little, never suggested.
    { id: 3, name: 'Sunk CB', pos: 'CB', apy: 10 * M, years: 4, signed: 2026, cap: { 2027: row(10 * M, 2 * M, 8 * M, 2 * M), 2028: row(10 * M, 2 * M, 8 * M) } },
  ],
};

describe('ways to make room', () => {
  const { state } = replay(cap, []);
  const ideas = capIdeas(state);

  it('finds restructures and clean releases with exact savings', () => {
    const re = ideas.find((i) => i.id === 'restructure-1');
    expect(re.gain).toBeGreaterThan(20 * M);
    expect(re.cost).toMatch(/later years/);
    const rel = ideas.find((i) => i.id === 'release-2');
    expect(rel.gain).toBe(12 * M);
    expect(rel.cost).toBe('No dead money');
  });

  it('skips releases that leave more dead money than they save', () => {
    expect(ideas.some((i) => i.id === 'release-3')).toBe(false);
  });

  it('ranks starters’ releases lower and flags them', () => {
    const flagged = capIdeas(state, { starters: new Set(['Old WR']) });
    expect(flagged.find((i) => i.id === 'release-2').starter).toBe(true);
  });

  it('applies as a normal move', () => {
    const r = replay(cap, [ideas[0].move]);
    expect(r.ledger[0].error).toBeUndefined();
    expect(r.ledger[0].delta).toBe(ideas[0].gain);
  });
});
