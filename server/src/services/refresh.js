// Weekly data refresh: contracts (nflverse/OverTheCap) and market valuations
// (comparables, snaps, production), stored as snapshots so the app reads
// fresh numbers through the season. The admin "sync contracts" button runs
// the same code.
//
// Scheduling: an hourly check runs the refresh when the last successful one
// is a week old (or there's none). Each run is recorded in data_refreshes;
// a run started in the last six hours blocks another, so a crash or a
// restart can't loop it, and a Postgres advisory lock keeps two instances
// from running it at once. Needs calibration (scripts/calibrate-needs.js)
// stays a manual step: its weights move slowly and it replays five seasons.
import { fork } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { pool } from '../db/pool.js';
import { CURRENT_DRAFT_YEAR } from '../config.js';
import { buildContractsFile, fetchContractRows, invalidateContracts } from './contracts.js';
import { buildValuations, fetchMarketInputs, invalidateValuations, valuationMeta } from './valuation.js';
import { invalidateLeagueNeeds } from './leagueNeeds.js';
import { applyRoles, fetchRoles } from './roles.js';

const WEEK = 7 * 24 * 3600 * 1000;
const STALL = 6 * 3600 * 1000;
const LOCK_ID = 2027_0001;

export async function refreshData({ season = CURRENT_DRAFT_YEAR, dry = false } = {}) {
  const rows = await fetchContractRows();
  const data = buildContractsFile(rows, { season });
  // Depth chart spots and roster status (depth chart only; a failure leaves
  // them off and the depth chart falls back to grades alone).
  let rolesStamped = null;
  try { rolesStamped = applyRoles(data, await fetchRoles(season)); }
  catch (e) { console.warn('[refresh] roles unavailable:', e.message); }
  const teams = new Set(data.players.map((p) => p.team)).size;
  const summary = {
    season,
    contracts: data.players.length,
    roles: rolesStamped,
    teams,
    estimated: data.players.filter((p) => p.est).length,
    pending_free_agents: data.pending_free_agents.length,
    otc_cap_projection: data.otc_cap_projection,
    unmatched_teams: data.unmatched_teams,
  };
  if (teams < 32 || data.players.length < 900) {
    const err = new Error('contract data looks incomplete; not stored');
    err.summary = summary;
    err.status = 422;
    throw err;
  }
  if (!dry) {
    await pool.query('INSERT INTO contract_snapshots (season, data) VALUES ($1, $2)', [season, data]);
    await pool.query('DELETE FROM contract_snapshots WHERE season = $1 AND id NOT IN (SELECT id FROM contract_snapshots WHERE season = $1 ORDER BY fetched_at DESC LIMIT 3)', [season]);
    invalidateContracts();
  }
  // Valuations from the same contracts plus snap counts and production. A
  // failure here doesn't undo the contracts refresh.
  try {
    const vals = buildValuations(rows, await fetchMarketInputs(season), data, { season });
    summary.valuations = { players: Object.keys(vals.players).length, backtest: valuationMeta(vals).backtest };
    if (!dry) {
      await pool.query('INSERT INTO valuation_snapshots (season, data) VALUES ($1, $2)', [season, vals]);
      await pool.query('DELETE FROM valuation_snapshots WHERE season = $1 AND id NOT IN (SELECT id FROM valuation_snapshots WHERE season = $1 ORDER BY built_at DESC LIMIT 3)', [season]);
      invalidateValuations();
    }
  } catch (e) {
    console.error('[refresh] valuations', e);
    summary.valuations = { error: e.message };
  }
  if (!dry) invalidateLeagueNeeds();
  return summary;
}

// One scheduled pass: run if due, recording the attempt.
export async function refreshIfDue({ now = Date.now(), season = CURRENT_DRAFT_YEAR } = {}) {
  const client = await pool.connect();
  try {
    const { rows: [{ locked }] } = await client.query('SELECT pg_try_advisory_lock($1) AS locked', [LOCK_ID]);
    if (!locked) return { skipped: 'another instance is refreshing' };
    try {
      const { rows: [last] } = await client.query('SELECT finished_at FROM data_refreshes WHERE ok ORDER BY finished_at DESC LIMIT 1');
      // A snapshot from before depth chart roles were stamped is due now.
      const { rows: [snap] } = await client.query("SELECT (data ? 'roles_as_of') AS has_roles FROM contract_snapshots WHERE season = $1 ORDER BY fetched_at DESC LIMIT 1", [season]);
      const stale = snap && !snap.has_roles;
      if (last && !stale && now - new Date(last.finished_at).getTime() < WEEK) return { skipped: 'refreshed this week' };
      const { rows: [recent] } = await client.query('SELECT started_at FROM data_refreshes WHERE started_at > $1 ORDER BY started_at DESC LIMIT 1', [new Date(now - STALL)]);
      if (recent) return { skipped: 'a run started in the last six hours' };
      const { rows: [run] } = await client.query('INSERT INTO data_refreshes (season) VALUES ($1) RETURNING id', [season]);
      const t0 = Date.now();
      try {
        // In a child process: its memory spike can't take the server down.
        const summary = await refreshInChild(season);
        await client.query('UPDATE data_refreshes SET finished_at = NOW(), ok = true, summary = $2 WHERE id = $1', [run.id, { ...summary, ms: Date.now() - t0 }]);
        console.log(`[refresh] done in ${Math.round((Date.now() - t0) / 1000)}s: ${summary.contracts} contracts, ${summary.valuations?.players ?? 0} valuations`);
        return { ran: true, summary };
      } catch (e) {
        await client.query('UPDATE data_refreshes SET finished_at = NOW(), ok = false, summary = $2 WHERE id = $1', [run.id, { error: e.message, ...(e.summary || {}) }]);
        console.error('[refresh] failed', e);
        return { ran: true, error: e.message };
      }
    } finally {
      await client.query('SELECT pg_advisory_unlock($1)', [LOCK_ID]);
    }
  } finally {
    client.release();
  }
}

// Runs scripts/refresh-data.js and resolves with its summary.
function refreshInChild(season) {
  return new Promise((resolve, reject) => {
    const child = fork(fileURLToPath(new URL('../scripts/refresh-data.js', import.meta.url)), [String(season)], { stdio: ['ignore', 'pipe', 'inherit', 'ipc'] });
    let out = '';
    child.stdout.on('data', (d) => { out += d; });
    child.on('error', reject);
    child.on('exit', (code, signal) => {
      const last = out.trim().split(/\r?\n/).pop();
      let r = null;
      try { r = JSON.parse(last); } catch { /* killed before it could report */ }
      if (r?.ok) return resolve(r.summary);
      const e = new Error(r?.error || `refresh process ended (${signal || `code ${code}`})`);
      if (r?.summary) e.summary = r.summary;
      reject(e);
    });
  });
}

let timer = null;
export function startRefreshSchedule() {
  if (timer || process.env.DISABLE_DATA_REFRESH === '1') return;
  const tick = () => refreshIfDue().then((r) => { if (r.skipped) console.log(`[refresh] skipped: ${r.skipped}`); }).catch((e) => console.error('[refresh] check failed', e));
  setTimeout(tick, 3 * 60 * 1000); // let the server settle after a deploy
  timer = setInterval(tick, 60 * 60 * 1000);
  timer.unref?.();
}

export async function lastRefreshes(limit = 5) {
  const { rows } = await pool.query('SELECT id, season, started_at, finished_at, ok, summary FROM data_refreshes ORDER BY started_at DESC LIMIT $1', [limit]);
  return rows;
}
