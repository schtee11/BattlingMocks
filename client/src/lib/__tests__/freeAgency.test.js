import { describe, it, expect } from 'vitest';
import { askOf, buildMarket, interest, negotiate, offerPresets } from '../freeAgency.js';
import { replay } from '../offseason.js';
import { rosterNeeds } from '../teamNeeds.js';

const M = 1e6;
const pool = Array.from({ length: 300 }, (_, i) => ({
  id: 1000 + i, name: `FA ${i}`, pos: ['WR', 'CB', 'LB', 'QB', 'ED'][i % 5], team: i % 7 === 0 ? 'NYJ' : 'BUF',
  apy: Math.max(1.2 * M, (30 - i * 0.1) * M), capLast: 5 * M, signed: 2023, draft: { year: 2019 + (i % 5), round: 3 },
}));
const cap = { team: 'NYJ', season: 2027, cap_limit: 300 * M, tag_estimates: { WR: 28 * M, CB: 20 * M, LB: 15 * M, QB: 50 * M, DE: 25 * M }, players: [], pending_free_agents: [] };

describe('free agency negotiation', () => {
  const entries = buildMarket(pool, { season: 2027, team: 'NYJ', seed: 'save-1' });

  it('is the same for the same save and different for another', () => {
    const again = buildMarket(pool, { season: 2027, team: 'NYJ', seed: 'save-1' });
    expect(again.map((e) => e.floor)).toEqual(entries.map((e) => e.floor));
    const other = buildMarket(pool, { season: 2027, team: 'NYJ', seed: 'save-2' });
    expect(other.map((e) => e.floor)).not.toEqual(entries.map((e) => e.floor));
  });

  it('always signs at his ask, counters close offers, passes on lowballs', () => {
    for (const e of entries) {
      expect(negotiate(askOf(e), e).kind).toBe('accept');
      expect(interest(askOf(e), e)).toBe(1);
      const low = { ...askOf(e), apy: askOf(e).apy * 0.5, bonus: 0 };
      expect(negotiate(low, e).kind).toBe('reject');
    }
    const e = entries.find((x) => x.floor > 0.95);
    const near = { ...askOf(e), apy: Math.round(askOf(e).apy * (e.floor - 0.05)), bonus: Math.round(askOf(e).bonus * (e.floor - 0.05)) };
    const r = negotiate(near, e);
    expect(r.kind).toBe('counter');
    expect(negotiate(r.offer, e).kind).toBe('accept');
  });

  it('gets firmer after lowballs and gives your own players a discount', () => {
    const e = entries.find((x) => !x.own && x.market < 20e6);
    const offer = { ...askOf(e), apy: Math.ceil(askOf(e).apy * e.floor / 1e5) * 1e5 + 1e5, bonus: askOf(e).bonus };
    expect(negotiate(offer, e, 0).kind).toBe('accept');
    expect(negotiate(offer, e, 5).kind).not.toBe('accept');
    const own = entries.filter((x) => x.own && x.market < 20e6);
    expect(Math.max(...own.map((x) => x.floor))).toBeLessThanOrEqual(0.96);
  });

  it('offers presets that start with his ask', () => {
    const e = entries[0];
    const [ask] = offerPresets(e);
    expect(ask).toMatchObject(askOf(e));
  });
});

describe('signing moves', () => {
  it('signs within the cap and still allows re-signing', () => {
    const c = { ...cap, pending_free_agents: [{ id: 5, name: 'Own FA', pos: 'WR', apy: 8 * M, capLast: 8 * M, team: 'NYJ' }] };
    const r = replay(c, [
      { type: 'sign', player: { id: 77, name: 'Outside FA', pos: 'CB', team: 'BUF' }, years: 3, apy: 15 * M, bonus: 9 * M },
      { type: 'resign', player: '5', years: 2, apy: 8 * M, bonus: 0 },
      { type: 'sign', player: { id: 78, name: 'Too pricey', pos: 'QB', team: 'BUF' }, years: 1, apy: 290 * M, bonus: 0 },
      { type: 'sign', player: { id: 77, name: 'Outside FA', pos: 'CB', team: 'BUF' }, years: 3, apy: 15 * M, bonus: 9 * M },
    ]);
    expect(r.ledger.map((l) => !!l.error)).toEqual([false, false, true, true]);
    expect(r.ledger[2].error).toMatch(/Not enough cap space/);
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
