import { describe, it, expect } from 'vitest';
import { summarize, summaryText, headline } from '../offseasonSummary.js';

const M = 1e6;
const yr = (cap, base, bonus = 0) => ({ cap, base, bonus, roster: 0, option: 0, gtd: 0 });
const cap = {
  team: 'NYJ', season: 2027, cap_limit: 300 * M, tag_estimates: { WR: 28 * M, LB: 15 * M },
  players: [
    { id: 1, name: 'Star WR', pos: 'WR', apy: 25 * M, signed: 2025, est: false, lastYear: 2029,
      cap: { 2027: yr(24 * M, 18 * M, 6 * M), 2028: yr(26 * M, 20 * M, 6 * M), 2029: yr(28 * M, 22 * M, 6 * M) } },
    { id: 2, name: 'Old LB', pos: 'LB', apy: 6 * M, signed: 2025, est: false, lastYear: 2027, cap: { 2027: yr(6 * M, 6 * M) } },
  ],
  pending_free_agents: [{ id: 3, name: 'Free CB', pos: 'CB', apy: 5 * M, lastYear: 2026 }],
};

describe('offseason summary', () => {
  const moves = [
    { type: 'release', player: 2 },
    { type: 'sign', player: { id: 9, name: 'New Edge', pos: 'EDGE' }, years: 3, apy: 12 * M, bonus: 6 * M },
    { type: 'release', player: 999 }, // skipped: not on the roster
    { type: 'draft', picks: [{ pick: 8, round: 1, name: 'Rookie', pos: 'OT' }], future: { got: [{ year: 2028, round: 2, from: 'DEN' }], gave: [] } },
  ];
  const s = summarize(cap, { name: 'Plan A', moves }, '2026-11-30T00:00:00.000Z');

  it('keeps the moves that went through, grouped, with cap change', () => {
    expect(s.items.map((i) => i.type)).toEqual(['release', 'sign']);
    expect(s.items[0].delta).toBe(6 * M);
    expect(s.items[1].delta).toBeLessThan(0);
    expect(s.before.space).toBe(270 * M);
    expect(s.after.space).toBeCloseTo(270 * M + 6 * M + s.items[1].delta - s.draft.firstYear);
    expect(s.draft).toMatchObject({ count: 1, picks: [{ pick: 8, name: 'Rookie', pos: 'OT' }], future: { got: [{ year: 2028, round: 2, from: 'DEN' }] } });
    expect(s.top[0]).toMatchObject({ name: 'Star WR', cap: 24 * M });
    expect(s.top.map((p) => p.name)).not.toContain('Old LB');
  });

  it('reads as one line and as text', () => {
    expect(headline(s)).toBe('1 signed · 1 contract move · 1 rookie');
    const t = summaryText(s, 'https://gmdesk.net/o/abc123');
    expect(t).toMatch(/^New York Jets 2027 offseason: Plan A/);
    expect(t).toMatch(/Signed in free agency:\n- Signed New Edge/);
    expect(t).toMatch(/- #8 Rookie, OT/);
    expect(t.trim().endsWith('https://gmdesk.net/o/abc123')).toBe(true);
  });
});
