import { test } from 'node:test';
import assert from 'node:assert/strict';
import { seasonShares, valueAgainst, valuate, fitModels, withValuations, groupOf } from '../src/services/valuation.js';

const deal = (i, over = {}) => ({ key: `p${i}`, group: 'WR', Y: 2025, age: 26, role: 0.8, prev: null, prod: 0.8, draft: Math.log(40), pct: 0.08, years: 4, gtdShare: 0.5, name: `P${i}`, apy: 22e6, ...over });

test('snap share counts missed games as zero', () => {
  const games = (n, team = 'NYJ') => Array.from({ length: n }, (_, g) => ({ game_id: `${team}${g}`, game_type: 'REG', team, pfr_player_id: 'X', offense_pct: 1, defense_pct: 0, st_pct: 0 }));
  const rows = [...games(17, 'NYJ').map((r, i) => ({ ...r, pfr_player_id: i < 8 ? 'Half' : 'Other' })), ...games(17, 'BUF').map((r) => ({ ...r, pfr_player_id: 'Full' }))];
  const { shares } = seasonShares({ 2025: rows });
  assert.equal(shares.get('Full|2025').share, 1);
  assert.ok(Math.abs(shares.get('Half|2025').share - 8 / 17) < 1e-9);
});

test('comparables exclude the player himself and repeat players', () => {
  const pool = [deal(0, { key: 'me', pct: 0.5 }), ...Array.from({ length: 12 }, (_, i) => deal(i + 1)), deal(1, { Y: 2024, pct: 0.3 })];
  const v = valueAgainst({ key: 'me', group: 'WR', age: 26, role: 0.8, prev: null, prod: 0.8, draft: Math.log(40) }, pool);
  assert.ok(v.comps.every((c) => c.name !== 'P0'));
  assert.equal(new Set(v.comps.map((c) => c.name)).size, v.comps.length);
  assert.ok(Math.abs(v.pct - 0.08) < 1e-9);
});

test('closer players weigh more: a star profile prices off star deals', () => {
  const stars = Array.from({ length: 10 }, (_, i) => deal(i, { prod: 0.97, pct: 0.13 }));
  const depth = Array.from({ length: 10 }, (_, i) => deal(i + 10, { prod: 0.3, role: 0.4, pct: 0.015 }));
  const pool = [...stars, ...depth];
  const v = valuate({ key: 'x', group: 'WR', age: 26, role: 0.85, prev: null, prod: 0.96, draft: Math.log(40) }, pool, fitModels(pool));
  assert.equal(v.basis, 'comparables');
  assert.ok(v.pct > 0.1);
});

test('valuations are priced at the cap limit', () => {
  const vals = { players: { 7: { pct: 0.1, spread: [0.08, 0.12], comps: [{ name: 'A', pct: 0.09 }] } } };
  const [p] = withValuations([{ id: 7, name: 'X' }], vals, 300e6);
  assert.equal(p.valuation.apy, 30e6);
  assert.deepEqual(p.valuation.range, [24e6, 36e6]);
  assert.equal(p.valuation.comps[0].now, 27e6);
  assert.equal(groupOf('LT'), 'OT');
});

test('backups price off minimum deals; starters off real deals', () => {
  const mins = Array.from({ length: 12 }, (_, i) => deal(i, { key: `m${i}`, role: 0.1, prod: 0.2, pct: 0.005 }));
  const starters = Array.from({ length: 12 }, (_, i) => deal(i + 20, { key: `s${i}`, role: 0.85, prod: 0.85, pct: 0.06 }));
  const pool = [...mins, ...starters];
  const models = fitModels(pool);
  const backup = valuate({ key: 'b', group: 'WR', age: 27, role: 0.08, prev: null, prod: 0.2, draft: Math.log(200) }, pool, models);
  assert.equal(backup.basis, 'depth');
  assert.ok(backup.pct < 0.01);
  const starter = valuate({ key: 's', group: 'WR', age: 27, role: 0.85, prev: null, prod: 0.85, draft: Math.log(40) }, pool, models);
  assert.notEqual(starter.basis, 'depth');
  assert.ok(starter.pct >= 0.04);
});

test('league benchmarks: starters by snaps, weights by what teams pay', async () => {
  const { leagueBenchmarks } = await import('../src/services/valuation.js');
  const vals = {};
  const players = [];
  let id = 1;
  for (const team of ['AAA', 'BBB']) {
    for (const [pos, pct, role] of [['QB', 0.15, 0.95], ['QB', 0.01, 0.05], ['RB', 0.02, 0.6], ['RB', 0.005, 0.2]]) {
      vals[id] = { pct, role };
      players.push({ id, pos, team, cap: { 2027: { cap: 1 } } });
      id++;
    }
  }
  const L = leagueBenchmarks(vals, { players, pending_free_agents: [] }, 2027);
  assert.equal(L.starters.QB.n, 2); // one QB per team: the snap leader
  assert.ok(L.starters.QB.median > 0.5);
  assert.ok(L.weight.QB > L.weight.RB);
});

test('performance grades follow production; linemen use snaps and worth', async () => {
  const { gradePlayers } = await import('../src/services/valuation.js');
  const vals = {
    1: { pct: 0.01, prod: 0.95, role: 0.9 }, // cheap, productive
    2: { pct: 0.12, prod: 0.30, role: 0.9 }, // expensive, unproductive
    3: { pct: 0.05, prod: 0.60, role: 0.5 },
    4: { pct: 0.08, prod: null, role: 0.95 }, // tackle: no stats
    5: { pct: 0.02, prod: null, role: 0.30 },
  };
  gradePlayers(vals, [{ id: 1, pos: 'WR' }, { id: 2, pos: 'WR' }, { id: 3, pos: 'WR' }, { id: 4, pos: 'LT' }, { id: 5, pos: 'RT' }]);
  assert.ok(vals[1].grade > vals[2].grade, 'production outranks pay');
  assert.equal(vals[1].grade_basis, 'performance');
  assert.equal(vals[4].grade_basis, 'snaps-worth');
  assert.ok(vals[4].grade > vals[5].grade);
});
