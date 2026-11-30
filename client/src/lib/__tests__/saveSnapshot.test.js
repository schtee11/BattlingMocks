import { describe, it, expect } from 'vitest';
import { replay } from '../offseason.js';
import { diffSnapshot, makeSnapshot } from '../saveSnapshot.js';

const M = 1e6;
const yr = (cap, base) => ({ cap, base, bonus: 0, roster: 0, option: 0, gtd: 0 });
const pl = (id, name, c) => ({ id, name, pos: 'WR', apy: c, est: false, lastYear: 2028, cap: { 2027: yr(c, c), 2028: yr(c, c) } });
const capA = { team: 'NYJ', season: 2027, cap_limit: 100 * M, tag_estimates: {}, players: [pl(1, 'Alpha', 40 * M), pl(2, 'Bravo', 30 * M)], pending_free_agents: [] };
const moves = [{ type: 'sign', player: { id: 'fa', name: 'FA', pos: 'WR' }, years: 2, apy: 25 * M, bonus: 0 }];

describe('what changed since you saved', () => {
  it('reports nothing when the contracts are unchanged', () => {
    const snap = makeSnapshot(capA, replay(capA, moves));
    expect(diffSnapshot(snap, capA, replay(capA, moves))).toBeNull();
  });

  it('names roster changes, moves that no longer work, and cap space moves', () => {
    const snap = makeSnapshot(capA, replay(capA, moves));
    // Real news: Alpha's deal was replaced by a bigger one for Charlie.
    const capB = { ...capA, players: [pl(2, 'Bravo', 30 * M), pl(3, 'Charlie', 50 * M)] };
    const d = diffSnapshot(snap, capB, replay(capB, moves));
    expect(d.gone).toEqual(['Alpha']);
    expect(d.added).toEqual(['Charlie']);
    expect(d.skipped).toHaveLength(1);
    expect(d.skipped[0].error).toMatch(/Not enough cap space/);
    expect(d.startDelta).toBe(-10 * M);
  });

  it('ignores a log changed elsewhere (the draft room) for the plan’s own result', () => {
    const snap = makeSnapshot(capA, replay(capA, []));
    expect(diffSnapshot(snap, capA, replay(capA, moves))).toBeNull();
  });
});
