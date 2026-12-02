import { describe, it, expect } from 'vitest';
import { playerGrade } from '../teamNeeds.js';

// Young players with little playing time are developing: graded on draft
// slot, not judged on a handful of snaps.
const league = { rookies: [{ maxPick: 32, grade: 0.54 }, { maxPick: 150, grade: 0.28 }, { maxPick: 260, grade: 0.1 }], quantiles: { WR: [0, 1] } };
const wr = (draft, v) => ({ name: 'X', pos: 'WR', draft, valuation: { grade: 0.12, grade_basis: 'performance', ...v } });

describe('developing players', () => {
  it('a second-year pick who barely played is graded on his slot', () => {
    const g = playerGrade(wr({ year: 2025, pick: 30, round: 1 }, { last_share: 0.1, last_games: 3 }), 'WR', league, 2027);
    expect(g).toMatchObject({ basis: 'developing', grade: 0.54, round: 1 });
  });
  it('once he has played, his play decides', () => {
    const g = playerGrade(wr({ year: 2025, pick: 30, round: 1 }, { last_share: 0.6, last_games: 15 }), 'WR', league, 2027);
    expect(g.basis).toBe('performance');
    expect(g.grade).toBe(0.12);
  });
  it('a fourth-year player is judged on play, however little', () => {
    expect(playerGrade(wr({ year: 2023, pick: 30, round: 1 }, { last_share: 0.05, last_games: 2 }), 'WR', league, 2027).basis).toBe('performance');
  });
});
