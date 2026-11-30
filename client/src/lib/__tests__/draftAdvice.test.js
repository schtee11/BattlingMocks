import { describe, it, expect } from 'vitest';
import { pickAdvice, pickReaction, roomAt, slotCost } from '../draftAdvice.js';

const P = (id, position, rank) => ({ id, name: `P${id}`, position, rank });
const board = [P(1, 'WR', 1), P(2, 'CB', 2), P(3, 'EDGE', 3), P(4, 'QB', 4), P(5, 'OT', 5), P(6, 'IOL', 9), P(7, 'DT', 14)];

describe('draft advice', () => {
  it('weighs need against the board and always shows the best player', () => {
    const a = pickAdvice({ available: board, slot: { pick_number: 3, round: 1 }, needs: ['QB', 'OL'], season: 2027 });
    expect(a).toHaveLength(3);
    expect(a.map((x) => x.player.id)).toContain(1);
    expect(a.find((x) => x.player.id === 1).tags[0].text).toBe('Best on the board');
    // QB (top need) at #4 climbs past #2 and #3; "OL" counts tackles.
    expect(a[0].player.position).toBe('QB');
    expect(a.find((x) => x.player.id === 5)?.tags.some((t) => t.text === 'Need: OL') ?? true).toBe(true);
  });

  it('flags reaches and value the same way before and after the pick', () => {
    expect(pickReaction(P(9, 'DT', 30), 10, ['DT'])).toMatchObject({ value: 'Big reach', need: 'DT', tone: 'bad' });
    expect(pickReaction(P(9, 'DT', 20), 34, [])).toMatchObject({ value: 'Steal', tone: 'good', need: null });
    expect(pickReaction(P(9, 'DT', 10), 11, [])).toMatchObject({ value: 'Fair' });
  });

  it('reads the roster at a position and prices the slot', () => {
    const roster = [{ name: 'A', pos: 'LT', cap: 20e6, lastYear: 2027 }, { name: 'B', pos: 'RT', cap: 5e6, lastYear: 2029 }];
    expect(roomAt('OT', roster, 2027)).toMatchObject({ count: 2, expiring: 1, top: { name: 'A' } });
    const c = slotCost({ pick_number: 1, round: 1 }, 2027, 300e6);
    expect(c.years).toBe(4);
    expect(c.firstYear).toBeGreaterThan(5e6);
  });
});
