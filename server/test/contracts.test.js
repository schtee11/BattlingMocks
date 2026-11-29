import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildContractsFile, teamCapSummary, teamIdFromOtc, impliedCaps, tagEstimates, tagGroup, tagShares } from '../src/services/contracts.js';

const season = (year, team, cap, extra = {}) => ({
  year: String(year), team, base_salary: cap * 0.6, prorated_bonus: cap * 0.4, option_bonus: 0,
  roster_bonus: 0, guaranteed_salary: 0, cap_number: cap, cap_percent: null, cash_paid: cap,
  workout_bonus: 0, per_game_roster_bonus: 0, other_bonus: null, ...extra,
});
const total = { year: 'Total', team: null, cap_number: 999 };

const rows = [
  // Long deal; 2027 cap 23.25 at 7.1% => OTC cap ~327.5
  { player: 'Garrett Wilson', position: 'WR', team: 'Jets', is_active: true, year_signed: 2025, years: 4, apy: 32.5, value: 130, guaranteed: 38.3, otc_id: 1,
    season_history: [season(2026, 'Jets', 10.07), season(2027, 'Jets', 23.25, { cap_percent: 0.071 }), season(2028, 'Jets', 35.93, { cap_percent: 0.102 }), total] },
  // Ends 2026 => pending free agent for 2027
  { player: 'Vet Expiring', position: 'LB', team: 'Jets', is_active: true, year_signed: 2024, years: 3, apy: 4, value: 12, guaranteed: 4, otc_id: 2,
    season_history: [season(2025, 'Jets', 4), season(2026, 'Jets', 5)] },
  // Rookie with no breakdown => estimated from APY through year_signed + years - 1
  { player: 'New Rookie', position: 'ED', team: 'Jets', is_active: true, year_signed: 2026, years: 4, apy: 13.67, value: 54.7, guaranteed: 54.7, otc_id: 3,
    season_history: [{ year: null, team: null }] },
  // Traded: the 2027 season row's team wins over the contract's team label
  { player: 'Traded Guy', position: 'CB', team: 'TEN/NYJ', is_active: true, year_signed: 2025, years: 3, apy: 8, value: 24, guaranteed: 10, otc_id: 4,
    season_history: [season(2026, 'Titans', 7), season(2027, 'Jets', 9)] },
  // Older, superseded contract for the same player is dropped
  { player: 'Garrett Wilson', position: 'WR', team: 'Jets', is_active: true, year_signed: 2022, years: 4, apy: 5.5, value: 22, guaranteed: 22, otc_id: 1,
    season_history: [season(2027, 'Jets', 1)] },
  // Real deal ends 2026; 2027-28 are void years (no cash) => pending FA
  { player: "Void Years", position: "QB", team: "Jets", is_active: true, year_signed: 2025, years: 2, apy: 20, value: 40, guaranteed: 30, otc_id: 7,
    season_history: [season(2026, "Jets", 20), season(2027, "Jets", 4, { base_salary: 0, cash_paid: 0 }), season(2028, "Jets", 4, { base_salary: 0, cash_paid: 0 })] },
  // Inactive and already-ended contracts are ignored
  { player: 'Retired', position: 'QB', team: 'Jets', is_active: false, year_signed: 2020, years: 5, apy: 30, otc_id: 5, season_history: [season(2027, 'Jets', 30)] },
  { player: 'Gone', position: 'S', team: 'Bills', is_active: true, year_signed: 2023, years: 2, apy: 2, otc_id: 6, season_history: [season(2024, 'Bills', 2)] },
];

test('teamIdFromOtc maps nicknames and multi-team labels', () => {
  assert.equal(teamIdFromOtc('Jets'), 'NYJ');
  assert.equal(teamIdFromOtc('49ers'), 'SF');
  assert.equal(teamIdFromOtc('TEN/NYJ'), 'NYJ');
  assert.equal(teamIdFromOtc('NO/GB/IND'), 'IND');
  assert.equal(teamIdFromOtc('Redskins'), 'WAS');
  assert.equal(teamIdFromOtc(null), null);
});

test('buildContractsFile keeps live 2027 contracts, estimates missing breakdowns, lists pending FAs', () => {
  const f = buildContractsFile(rows, { season: 2027, fetchedAt: 'x' });
  const names = f.players.map((p) => p.name).sort();
  assert.deepEqual(names, ['Garrett Wilson', 'New Rookie', 'Traded Guy']);

  const gw = f.players.find((p) => p.name === 'Garrett Wilson');
  assert.equal(gw.signed, 2025, 'newest signing wins');
  assert.equal(gw.cap[2027].cap, 23_250_000);
  assert.equal(gw.cap[2028].cap, 35_930_000);
  assert.equal(gw.cap[2026], undefined, 'years before the cap season are dropped');
  assert.equal(gw.est, false);

  const rookie = f.players.find((p) => p.name === 'New Rookie');
  assert.equal(rookie.est, true);
  assert.deepEqual(Object.keys(rookie.cap), ['2027', '2028', '2029']);
  assert.equal(rookie.cap[2027].cap, 13_670_000);

  assert.equal(f.players.find((p) => p.name === 'Traded Guy').team, 'NYJ');

  assert.equal(gw.void, undefined, 'no void years, no void field');

  assert.deepEqual(f.pending_free_agents.map((p) => p.name), ['Void Years', 'Vet Expiring']);
  assert.equal(f.pending_free_agents[1].capLast, 5_000_000);
  assert.deepEqual(f.unmatched_teams, []);
});

test('void-year proration is carried on live contracts for dead money', () => {
  const r = [{ player: 'Cap Trick', position: 'QB', team: 'Jets', is_active: true, year_signed: 2026, years: 2, apy: 30, value: 60, guaranteed: 40, otc_id: 9,
    season_history: [season(2026, 'Jets', 20), season(2027, 'Jets', 30),
      season(2028, 'Jets', 6, { base_salary: 0, prorated_bonus: 5, option_bonus: 1, cash_paid: 0 }),
      season(2029, 'Jets', 6, { base_salary: 0, prorated_bonus: 5, option_bonus: 1, cash_paid: 0 })] }];
  const p = buildContractsFile(r, { season: 2027 }).players[0];
  assert.equal(p.lastYear, 2027);
  assert.deepEqual(Object.keys(p.cap), ['2027']);
  assert.equal(p.void, 12_000_000);
});

test('tagShares averages the top-five share of the cap over five seasons', () => {
  // Cap is 200 in every past season (cap_number 20 at 10%). Five QBs at 20,
  // 20, 20, 20, 30 in 2026 only => share (110/5)/200 = 0.11 for that year.
  const r = [];
  let id = 100;
  for (const y of [2022, 2023, 2024, 2025, 2026]) {
    r.push({ player: `Anchor${y}`, position: 'LS', otc_id: id++, year_signed: y, season_history: [season(y, 'Jets', 20, { cap_percent: 0.1 })] });
  }
  for (const m of [20, 20, 20, 20, 30]) {
    r.push({ player: `QB${m}${id}`, position: 'QB', otc_id: id++, year_signed: 2026, season_history: [season(2026, 'Jets', m)] });
  }
  // A superseded contract repeating 2026 for the same player is ignored.
  r.push({ player: 'dup', position: 'QB', otc_id: id - 1, year_signed: 2020, season_history: [season(2026, 'Jets', 99)] });
  const shares = tagShares(r, 2027);
  assert.deepEqual(shares, { QB: 0.11 });
  assert.deepEqual(tagEstimates(shares, 300e6), { QB: 33e6 });
  assert.equal(tagGroup('IDL'), 'DT');
  assert.equal(tagGroup('LS'), null);
});

test('impliedCaps recovers the cap from cap_number / cap_percent', () => {
  const caps = impliedCaps(rows, [2027, 2028]);
  assert.equal(caps[2027], 327_500_000);
  assert.equal(caps[2028], 352_300_000);
});

test('teamCapSummary counts only the top 51 cap numbers and computes space', () => {
  const players = Array.from({ length: 55 }, (_, i) => ({ team: 'NYJ', name: `P${i}`, est: i === 0, cap: { 2027: { cap: (i + 1) * 1e6 }, 2028: { cap: 1e6 } } }));
  players.push({ team: 'BUF', name: 'Other', est: false, cap: { 2027: { cap: 50e6 } } });
  const data = { players, pending_free_agents: [{ team: 'NYJ', name: 'FA' }, { team: 'BUF', name: 'X' }] };
  const s = teamCapSummary(data, 'NYJ', { season: 2027, capLimit: 1500e6, capSource: 'admin' });
  // 55 players worth 1..55M: top 51 drops 1,2,3,4 => sum(1..55) - 10 = 1530 - 10
  assert.equal(s.under_contract, 55);
  assert.equal(s.committed_total, 1540e6);
  assert.equal(s.committed_top51, 1530e6);
  assert.equal(s.cap_space, -30e6);
  assert.equal(s.future_committed[2028], 55e6);
  assert.equal(s.estimated_count, 1);
  assert.equal(s.players[0].name, 'P54');
  assert.deepEqual(s.pending_free_agents.map((p) => p.name), ['FA']);
});
