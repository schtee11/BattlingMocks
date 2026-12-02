import { describe, it, expect } from 'vitest';
import { depthChart } from '../teamNeeds.js';

// Depth chart roles: the team's chart decides slot vs outside and line
// spots; reserve-list players are flagged and never counted as depth.
const cb = (id, name, grade, chart, status) => ({
  id, name, pos: 'CB', cap: { 2027: { cap: 1e6 } }, chart, status,
  valuation: { grade, grade_basis: 'performance', last_share: 0.5 },
});
const league = { quantiles: { CB: [0, 1] }, starters: { cb: { median: 0.6, slots: [0.7, 0.6, 0.5] } }, backups: { cb: { p25: 0.2, carried: 2 } } };
const state = (players) => ({ team: 'BUF', season: 2027, players, pending: [], valuationMeta: { league } });
const spot = (dc, k) => dc.defense.find((s) => s.key === k).players.map((p) => p.name);

describe('depth chart roles', () => {
  const players = [
    cb(1, 'Outside A', 0.9, { spot: 'LCB', rank: 1 }),
    cb(2, 'Outside B', 0.7, { spot: 'RCB', rank: 1 }),
    cb(3, 'Nickel', 0.6, { spot: 'NB', rank: 1 }),
    cb(4, 'Backup nickel', 0.5, { spot: 'NB', rank: 2 }),
    cb(5, 'Hurt outside', 0.95, { spot: 'LCB', rank: 2 }, 'reserve'),
    cb(6, 'Backup outside', 0.4, { spot: 'RCB', rank: 2 }),
  ];
  const dc = depthChart(state(players));

  it('puts slot corners at nickel and outside corners outside, whatever their grades', () => {
    expect(spot(dc, 'NCB')).toEqual(['Nickel', 'Backup nickel']);
    expect([spot(dc, 'CB1')[0], spot(dc, 'CB2')[0]].sort()).toEqual(['Outside A', 'Outside B']);
  });

  it('never starts or counts a reserve-list player while someone is available', () => {
    const starters = ['CB1', 'CB2', 'NCB'].map((k) => spot(dc, k)[0]);
    expect(starters).not.toContain('Hurt outside');
    // He's listed outside, so he's behind an outside spot, at the back of it.
    const home = ['CB1', 'CB2'].map((k) => spot(dc, k)).find((list) => list.includes('Hurt outside'));
    expect(home.at(-1)).toBe('Hurt outside');
    const g = dc.groups.find((x) => x.group === 'CB');
    expect(g.players.find((p) => p.name === 'Hurt outside').out).toBe(true);
    expect(g.capable).toBe(2); // backup nickel and backup outside; not the hurt one
  });

  it('drops retired players', () => {
    const d = depthChart(state([...players, cb(7, 'Retired', 0.99, { spot: 'LCB', rank: 1 }, 'retired')]));
    expect(d.groups.find((x) => x.group === 'CB').players.map((p) => p.name)).not.toContain('Retired');
  });

  it('groups a safety the team plays at nickel with the corners', () => {
    const s = { ...cb(8, 'Nickel safety', 0.8, { spot: 'NB', rank: 1 }), pos: 'S' };
    const d = depthChart(state([...players.filter((p) => p.id !== 3), s]));
    expect(spot(d, 'NCB')[0]).toBe('Nickel safety');
  });
});
