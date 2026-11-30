import { describe, it, expect } from 'vitest';
import { FA_DAYS, buildMarket, offerOdds, offerPresets, statusOf, wins, wire } from '../freeAgency.js';
import { replay } from '../offseason.js';
import { rosterNeeds } from '../teamNeeds.js';

const M = 1e6;
const pool = Array.from({ length: 300 }, (_, i) => ({
  id: 1000 + i, name: `FA ${i}`, pos: ['WR', 'CB', 'LB', 'QB', 'ED'][i % 5], team: i % 7 === 0 ? 'NYJ' : 'BUF',
  apy: Math.max(1.2 * M, (30 - i * 0.1) * M), capLast: 5 * M, signed: 2023, draft: { year: 2019 + (i % 5), round: 3 },
}));
const cap = { team: 'NYJ', season: 2027, cap_limit: 300 * M, tag_estimates: { WR: 28 * M, CB: 20 * M, LB: 15 * M, QB: 50 * M, DE: 25 * M }, players: [], pending_free_agents: [] };

describe('free agency market', () => {
  const entries = buildMarket(pool, { season: 2027, team: 'NYJ', seed: 'save-1' });

  it('is the same for the same save and different for another', () => {
    const again = buildMarket(pool, { season: 2027, team: 'NYJ', seed: 'save-1' });
    expect(again.map((e) => `${e.day}${e.dest}`)).toEqual(entries.map((e) => `${e.day}${e.dest}`));
    const other = buildMarket(pool, { season: 2027, team: 'NYJ', seed: 'save-2' });
    expect(other.map((e) => e.dest)).not.toEqual(entries.map((e) => e.dest));
  });

  it('sends the best players first and never to you by default', () => {
    const open = entries.filter((e) => !e.resigned);
    const day1 = open.filter((e) => e.day === 1);
    expect(day1).toHaveLength(25);
    expect(Math.min(...day1.map((e) => e.market))).toBeGreaterThanOrEqual(Math.max(...open.filter((e) => e.day > 1).map((e) => e.market)));
    expect(entries.some((e) => e.dest === 'NYJ')).toBe(false);
    // Your own free agents are never re-signed by a CPU team before the market.
    expect(entries.filter((e) => e.p.team === 'NYJ').every((e) => !e.resigned)).toBe(true);
  });

  it('prices odds honestly: the top offer always wins, a bargain rarely does', () => {
    const e = entries.find((x) => x.day === 1);
    const [low, fair, strong, max] = offerPresets(e, 0);
    expect(offerOdds(max, e, 0)).toBe(1);
    expect(wins(max, e, 1)).toBe(true);
    expect(offerOdds(low, e, 0)).toBeLessThan(offerOdds(fair, e, 0));
    expect(offerOdds(fair, e, 0)).toBeLessThan(offerOdds(strong, e, 0));
  });

  it('moves players off the board as days pass and reports them on the wire', () => {
    const mine = new Set();
    const e = entries.find((x) => x.day === 2);
    expect(statusOf(e, 1, mine).kind).toBe('open');
    expect(statusOf(e, 2, mine)).toMatchObject({ kind: 'gone', team: e.dest });
    expect(wire(entries, 2, mine, 'NYJ').some((n) => n.key === e.key)).toBe(true);
    const left = entries.find((x) => x.leftover && !x.resigned);
    if (left) expect(statusOf(left, FA_DAYS, mine)).toMatchObject({ kind: 'open', leftover: true });
  });
});

describe('signing moves', () => {
  it('opens the market in order, signs within the cap, and blocks re-signing after', () => {
    const c = { ...cap, pending_free_agents: [{ id: 5, name: 'Own FA', pos: 'WR', apy: 8 * M, capLast: 8 * M, team: 'NYJ' }] };
    const r = replay(c, [
      { type: 'fa_day', day: 2 },
      { type: 'fa_day', day: 1 },
      { type: 'sign', player: { id: 77, name: 'Outside FA', pos: 'CB', team: 'BUF' }, years: 3, apy: 15 * M, bonus: 9 * M, day: 1 },
      { type: 'resign', player: '5', years: 2, apy: 8 * M, bonus: 0 },
      { type: 'sign', player: { id: 78, name: 'Too pricey', pos: 'QB', team: 'BUF' }, years: 1, apy: 290 * M, bonus: 0 },
    ]);
    expect(r.ledger.map((l) => !!l.error)).toEqual([true, false, false, true, true]);
    expect(r.ledger[4].error).toMatch(/Not enough cap space/);
    const cb = r.state.players.find((p) => p.id === 77);
    expect(cb.cap[2027].cap).toBe(15 * M);
    expect(cb.moves).toEqual(['Signed from BUF']);
  });
});

describe('roster needs', () => {
  it('rank empty positions first and move as players sign', () => {
    const before = rosterNeeds(replay(cap, []).state);
    expect(before[0].score).toBeGreaterThan(0.9);
    const qbBefore = before.find((n) => n.pos === 'QB');
    const after = rosterNeeds(replay(cap, [{ type: 'sign', player: { id: 9, name: 'QB', pos: 'QB', draft: { year: 2021 } }, years: 3, apy: 45 * M, bonus: 0 }]).state);
    const qbAfter = after.find((n) => n.pos === 'QB');
    expect(qbAfter.score).toBeLessThan(qbBefore.score - 0.5);
    expect(qbAfter.note).toBe('Set');
  });
});
