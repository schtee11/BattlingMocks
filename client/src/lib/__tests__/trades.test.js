import { describe, it, expect } from 'vitest';
import { applyMove, effectivePicks, initialState, partnerState, pickHolder, playerKey, replay, tradeDeadMoney, tradeLedger } from '../offseason.js';
import { evaluateTrade, playerValue, decideTrade, tradeBar } from '../tradeValue.js';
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
    // Cap: his 24M comes off, 18M of bonus stays as dead money, the CB's 10M
    // salary comes on: 24 − 18 − 10 = 4M less room.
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

  it('values a player by his market worth when known, not his salary', () => {
    const cheap = { id: 9, name: 'Breakout WR', pos: 'WR', apy: 1.5 * M, signed: 2024, lastYear: 2028, cap: {} };
    const plain = playerValue(cheap, 2027, TAGS);
    const worth = playerValue({ ...cheap, valuation: { apy: 25 * M, age: 25 } }, 2027, TAGS);
    expect(worth).toBeGreaterThan(plain * 5);
  });

  it('keeps future picks traded in the draft room with the signed class', () => {
    const r = replay(mine, [{ type: 'draft', picks: [{ pick: 8, round: 1, name: 'X', pos: 'WR' }],
      future: { got: [{ year: 2028, round: 1, from: 'DEN' }], gave: [{ year: 2028, round: 3, to: 'CHI' }] } }]);
    expect(r.state.drafted.future).toEqual({ got: [{ year: 2028, round: 1, from: 'DEN' }], gave: [{ year: 2028, round: 3, to: 'CHI' }] });
    expect(r.ledger[0].label).toMatch(/future picks: got '28 R1; sent '28 R3/);
    // Old saves without it still replay.
    expect(replay(mine, [{ type: 'draft', picks: [{ pick: 8, round: 1, name: 'X', pos: 'WR' }] }]).state.drafted.future).toEqual({ got: [], gave: [] });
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
    expect(decideTrade({ seed: 's', team: 'NYJ', move: lopsided, verdict: v1 }).ok).toBe(false);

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

const pickT = (partner, send = [], get = [], sendPl = [], getPl = []) => ({
  type: 'trade', partner,
  send: { players: sendPl, picks: send.map((pick) => ({ pick, round: 2 })) },
  receive: { players: getPl, picks: get.map((pick) => ({ pick, round: 2 })) },
});

describe('trade integrity (release cases)', () => {
  it('R3: a pick changes hands once — a flipped pick can’t be bought again from its old team', () => {
    const r = replay(mine, [pickT('DAL', [], [46]), pickT('KC', [46]), pickT('DAL', [], [46])]);
    expect(r.ledger[2].error).toMatch(/belongs to the Kansas City Chiefs now/);
    expect(pickHolder({ pick_number: 46, team: 'DAL' }, r.state)).toBe('KC');
    // KC can trade it back.
    const back = replay(mine, [pickT('DAL', [], [46]), pickT('KC', [46]), pickT('KC', [], [46])]);
    expect(back.ledger[2].error).toBeUndefined();
    expect(back.state.picksIn.map((p) => p.pick)).toEqual([46]);
  });

  it('R4: a player changes hands once and shows up on his new team', () => {
    const cb = theirs.players[0];
    const r = replay(mine, [pickT('BUF', [], [], [], [cb]), pickT('KC', [], [], ['10']), pickT('BUF', [], [], [], [cb])]);
    expect(r.ledger[2].error).toMatch(/with the Kansas City Chiefs now/);
    const kcCap = { ...theirs, team: 'KC', players: [] };
    expect(partnerState(kcCap, r.state).players.map(playerKey)).toEqual(['10']);
    expect(partnerState(theirs, r.state).players).toEqual([]);
  });

  it('R5: moves that add cap are blocked while over; moves that free room are not', () => {
    const tight = { ...mine, cap_limit: 25 * M, pending_free_agents: [{ id: 7, name: 'FA', pos: 'WR', capLast: 10 * M }] };
    const s = replay(tight, []).state; // 30M committed against 25M: 5M over
    expect(applyMove(s, pickT('BUF', [], [], [], [theirs.players[0]])).error).toMatch(/Not enough cap space/);
    expect(applyMove(s, { type: 'resign', player: '7', years: 2, apy: 5 * M, bonus: 0 }).error).toMatch(/Not enough cap space/);
    expect(applyMove(s, { type: 'tag', player: '7' }).error).toMatch(/Not enough cap space/);
    expect(applyMove(s, { type: 'release', player: '2' }).error).toBeUndefined();
    expect(applyMove(s, { type: 'restructure', player: '1', amount: 5 * M }).error).toBeUndefined();
    // Shedding salary by trade is allowed while over.
    expect(applyMove(s, pickT('BUF', [], [], ['2'])).error).toBeUndefined();
  });

  it('R7: the partner’s cap carries earlier trades with it', () => {
    const state = replay(mine, [pickT('BUF', [], [], ['2'])]).state;
    const v = evaluateTrade({ state, move: pickT('BUF', [], [], ['1']), sentPlayers: [state.players[0]], partnerCap: theirs });
    // BUF: 300M − 14M CB − 6M LB from trade one = 280M before trade two.
    expect(v.space.before).toBe(280 * M);
  });

  it('R1/R2: same offer, same answer; adding value never turns a yes into a no', () => {
    const state = replay(mine, []).state;
    const cb = theirs.players[0];
    let flips = 0;
    for (let n = 0; n < 400; n++) {
      const seed = `seed${n}`;
      const base = pickT('BUF', [60 + (n % 40)], [], [], [cb]);
      const v = evaluateTrade({ state, move: base, sentPlayers: [], partnerCap: theirs });
      const a = decideTrade({ seed, team: 'NYJ', move: base, verdict: v });
      expect(decideTrade({ seed, team: 'NYJ', move: base, verdict: v })).toEqual(a);
      const more = pickT('BUF', [60 + (n % 40), 200], [], [], [cb]);
      const v2 = evaluateTrade({ state, move: more, sentPlayers: [], partnerCap: theirs });
      expect(v2.probability).toBeGreaterThanOrEqual(v.probability);
      if (a.ok && !decideTrade({ seed, team: 'NYJ', move: more, verdict: v2 }).ok) flips++;
      if (!a.ok && a.short) expect(a.short).toBeGreaterThan(0);
    }
    expect(flips).toBe(0);
    expect(tradeBar('a', 'NYJ', 'BUF')).not.toBe(tradeBar('b', 'NYJ', 'BUF'));
  });
});

describe('trade ledger', () => {
  const trade = { type: 'trade', partner: 'BUF', send: { players: ['1'], picks: [] }, receive: { players: [theirs.players[0]], picks: [] } };
  it('itemizes the cap change and adds up to it exactly', () => {
    const l = tradeLedger(initialState(mine), trade);
    expect(l.sent).toEqual([expect.objectContaining({ name: 'Star WR', capNow: 24 * M, dead: 18 * M, net: 6 * M })]);
    expect(l.got).toEqual([expect.objectContaining({ name: 'Their CB', salary: 10 * M, capThere: 14 * M })]);
    expect(l.top51).toBe(0);
    expect(l.delta).toBe(-4 * M);
    expect(l.after - l.before).toBe(l.delta);
    expect(l.deadAdded).toBe(18 * M);
    // Next season: his 26M is gone, the CB's 10M salary arrives.
    expect(l.nextAfter - l.nextBefore).toBe(-26 * M + 10 * M);
  });
  it('shows the Top-51 shift when sending a player pulls a smaller contract into the count', () => {
    const filler = Array.from({ length: 51 }, (_, i) => ({ id: 100 + i, name: `Depth ${i}`, pos: 'LB', apy: M, signed: 2026, est: false, lastYear: 2027, cap: { 2027: yr(M, M) } }));
    const big = { ...mine, players: [...mine.players, ...filler] }; // 53 contracts: two fall outside the top 51
    const l = tradeLedger(initialState(big), { ...trade, receive: { players: [], picks: [] } });
    // Star WR out frees 6M net, but a 1M depth contract now counts: +5M.
    expect(l.top51).toBe(-1 * M);
    expect(l.delta).toBe(5 * M);
    expect(l.sent[0].net + l.top51).toBe(l.delta);
  });
});
