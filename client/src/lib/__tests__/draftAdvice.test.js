import { describe, it, expect } from 'vitest';
import { classStory, futurePickMoves, pickAdvice, pickReaction, roomAt, slotCost } from '../draftAdvice.js';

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

  it('tells the class in pick order, needs dropping as they fill', () => {
    const s = classStory({
      picks: [
        { pick_number: 40, round: 2, player: P(2, 'QB', 44) },
        { pick_number: 5, round: 1, player: P(1, 'QB', 30) },
        { pick_number: 70, round: 3, player: P(3, 'DT', 50) },
      ],
      needs: ['QB', 'DT', 'OT'],
      roster: [{ name: 'Vet', pos: 'DT', cap: 9e6, lastYear: 2027 }],
      season: 2027, capLimit: 300e6, capSpace: 30e6,
    });
    expect(s.rows.map((r) => r.pick)).toEqual([5, 40, 70]);
    expect(s.rows[0].reaction).toMatchObject({ value: 'Big reach', need: 'QB' });
    // The second QB no longer fills a need.
    expect(s.rows[1].reaction.need).toBe(null);
    expect(s.rows[2].reaction).toMatchObject({ value: 'Steal', need: 'DT' });
    expect(s.rows[2].room).toMatchObject({ count: 1, expiring: 1 });
    expect(s.best.pick).toBe(70);
    expect(s.reach.pick).toBe(5);
    expect(s.filled).toEqual(['QB', 'DT']);
    expect(s.open).toEqual(['OT']);
    expect(s.capLeft).toBeCloseTo(30e6 - s.firstYear);
    expect(s.rows[2].capAfter).toBeCloseTo(s.capLeft);
  });

  it('finds future picks that changed hands, ignoring ones held before the draft', () => {
    const start = new Map([
      ['2028-DEN-R1', { id: '2028-DEN-R1', team: 'DEN' }],
      ['2028-NYJ-R3', { id: '2028-NYJ-R3', team: 'NYJ' }],
      ['2028-MIA-R2', { id: '2028-MIA-R2', team: 'NYJ' }], // real-world trade
    ]);
    const end = new Map([
      ['2028-DEN-R1', { id: '2028-DEN-R1', team: 'NYJ' }],
      ['2028-NYJ-R3', { id: '2028-NYJ-R3', team: 'CHI' }],
      ['2028-MIA-R2', { id: '2028-MIA-R2', team: 'NYJ' }],
    ]);
    expect(futurePickMoves(start, end, 'NYJ')).toEqual({
      got: [{ year: 2028, round: 1, orig: 'DEN', from: 'DEN' }],
      gave: [{ year: 2028, round: 3, orig: 'NYJ', to: 'CHI' }],
    });
  });
});
