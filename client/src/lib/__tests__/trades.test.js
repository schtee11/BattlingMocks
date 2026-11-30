import { describe, it, expect } from 'vitest';
import { effectivePicks, replay, tradeDeadMoney } from '../offseason.js';
import { evaluateTrade, playerValue, decideTrade } from '../tradeValue.js';
import { applyPickTrades } from '../draftCapital.js';

const M = 1e6;
const yr = (cap, base, bonus = 0) => ({ cap, base, bonus, roster: 0, option: 0, gtd: 0 });
const TAGS = { QB: 50 * M, WR: 28 * M, CB: 20 * M, LB: 15 * M };

const mine = {
  team: 'NYJ', season: 2027, cap_limit: 300 * M, tag_estimates: TAGS,
  players: [
    { id: 1, name: 'Star WR', pos: 'WR', apy: 25 * M, signed: 2025, draft: { year: 2021, round: 1, pick: 10 }, est: false, lastYear: 2029,
      cap: { 2027: yr(24 * M, 18 * M, 6 * M), 2028: yr(26 * M, 20 * M, 6 * M), 2029: yr(28 * M, 22 * M, 6 * M) } },
    { id: 2, name: 'Old LB', pos: 'LB', apy: 6 * M, signed: 2025, draft: { year: 2015, round: 3, pick: 80 }, est: false, lastYear: 2027,
      cap: { 2027: yr(6 * M, 6 * M) } },
  ],
  pending_free_agents: [],
};
const theirs = {
  team: 'BUF', season: 2027, cap_limit: 300 * M, tag_estimates: TAGS,
  players: [
    { id: 10, name: 'Their CB', pos: 'CB', apy: 12 * M, signed: 2026, draft: { year: 2022, round: 2, pick: 50 }, est: false, lastYear: 2029,
      cap: { 2027: yr(14 * M, 10 * M, 4 * M), 2028: yr(14 * M, 10 * M, 4 * M), 2029: yr(14 * M, 10 * M, 4 * M) } },
  ],
  pending_free_agents: [],
};

describe('trade move', () => {
  it('leaves the traded player’s bonus as dead money and brings the new one in on salary only', () => {
    const star = mine.players[0];
    expect(tradeDeadMoney(star, 2027)).toBe(18 * M);
    const r = replay(mine, [{
      type: 'trade', partner: 'BUF',
      send: { players: ['1'], picks: [{ pick: 40, round: 2 }] },
      receive: { players: [theirs.players[0]], picks: [{ pick: 25, round: 1 }] },
    }]);
    expect(r.ledger[0].error).toBeUndefined();
    expect(r.state.dead[2027]).toBe(18 * M);
    const cb = r.state.players.find((p) => p.id === 10);
    expect(cb.cap[2027].cap).toBe(10 * M);
    expect(cb.cap[2027].bonus).toBe(0);
    expect(cb.acquired).toBe('BUF');
    // Cap: −24M star + 18M dead + 10M CB = 4M more room.
    expect(r.ledger[0].delta).toBe(24 * M - 18 * M - 10 * M);
    expect(r.state.picksIn).toEqual([{ pick: 25, round: 1, from: 'BUF' }]);
    expect(r.state.picksOut).toEqual([{ pick: 40, round: 2, to: 'BUF' }]);
    expect(r.ledger[0].label).toMatch(/Trade with the Buffalo Bills: sent Star WR, pick 40; got Their CB, pick 25/);
  });

  it('tracks picks through later trades and the draft', () => {
    const moves = [
      { type: 'trade', partner: 'BUF', send: { players: [], picks: [{ pick: 40, round: 2 }] }, receive: { players: [], picks: [{ pick: 25, round: 1 }] } },
      { type: 'trade', partner: 'MIA', send: { players: [], picks: [{ pick: 25, round: 1 }] }, receive: { players: [], picks: [] } },
      { type: 'trade', partner: 'BUF', send: { players: [], picks: [{ pick: 40, round: 2 }] }, receive: { players: [], picks: [] } },
    ];
    const r = replay(mine, moves);
    expect(r.ledger[2].error).toMatch(/already traded/);
    expect(r.state.picksIn).toEqual([]);
    const picks = effectivePicks([{ pick_number: 8, round: 1 }, { pick_number: 40, round: 2 }], r.state);
    expect(picks.map((p) => p.pick_number)).toEqual([8]);
    const after = replay(mine, [{ type: 'draft', picks: [{ pick: 8, round: 1, name: 'X', pos: 'WR' }] }, moves[0]]);
    expect(after.ledger[1].error).toMatch(/draft class is signed/);
  });

  it('moves traded picks to their new teams in the draft order', () => {
    const order = [
      { pick_number: 25, team: 'BUF', team_name: 'Buffalo Bills', team_needs: ['CB'] },
      { pick_number: 40, team: 'NYJ', team_name: 'New York Jets', team_needs: ['WR'] },
    ];
    const out = applyPickTrades(order, 'NYJ', [{ pick: 25, round: 1, from: 'BUF' }], [{ pick: 40, round: 2, to: 'BUF' }]);
    expect(out[0]).toMatchObject({ team: 'NYJ', team_name: 'New York Jets (via BUF)', team_needs: ['WR'] });
    expect(out[1]).toMatchObject({ team: 'BUF', team_needs: ['CB'] });
  });
});

describe('trade values', () => {
  it('values young, well-paid players far above old ones on expiring deals', () => {
    const star = playerValue(mine.players[0], 2027, TAGS);
    const old = playerValue(mine.players[1], 2027, TAGS);
    expect(star).toBeGreaterThan(300);
    expect(old).toBeLessThan(40);
  });

  it('says no to a lopsided ask and yes to a fair-or-better offer', () => {
    const state = replay(mine, []).state;
    const lopsided = { type: 'trade', partner: 'BUF', send: { players: ['2'], picks: [] }, receive: { players: [theirs.players[0]], picks: [{ pick: 1, round: 1 }] } };
    const v1 = evaluateTrade({ state, move: lopsided, sentPlayers: [mine.players[1]], partnerCap: theirs });
    expect(v1.probability).toBe(0);
    expect(decideTrade('NYJ', lopsided, v1.probability)).toBe(false);

    const generous = { type: 'trade', partner: 'BUF', send: { players: ['1'], picks: [] }, receive: { players: [theirs.players[0]], picks: [] } };
    const v2 = evaluateTrade({ state, move: generous, sentPlayers: [mine.players[0]], partnerCap: theirs });
    expect(v2.probability).toBeGreaterThan(0.9);
    expect(v2.space.after).toBeLessThan(v2.space.before);
  });

  it('turns down a trade that puts them over the cap', () => {
    const broke = { ...theirs, cap_limit: 15 * M };
    const state = replay(mine, []).state;
    const move = { type: 'trade', partner: 'BUF', send: { players: ['1'], picks: [] }, receive: { players: [], picks: [] } };
    const v = evaluateTrade({ state, move, sentPlayers: [mine.players[0]], partnerCap: broke });
    expect(v.probability).toBe(0);
    expect(v.reason).toMatch(/over the cap/);
  });
});
