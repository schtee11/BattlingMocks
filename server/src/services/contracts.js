// Player contracts and cap figures, from nflverse's OverTheCap dataset
// (https://github.com/nflverse/nflverse-data/releases/tag/contracts).
//
// The raw file has one row per contract with a year-by-year `season_history`
// (cap number, base salary, prorated bonus, guarantees, in $ millions).
// `buildContractsFile()` reduces it to what GM Desk reads: every active
// contract that still has a year at or after the cap season, keyed to our
// team abbreviations, plus each team's pending free agents (contracts whose
// last year is the season before) and OTC's own cap projection per year.
//
// Contracts signed recently (mostly the newest rookie class) come without a
// year-by-year breakdown. For those, each remaining year's cap number is the
// average per year (APY) and the player is flagged `est: true`, which the UI
// labels as an estimate.
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import { pool } from '../db/pool.js';
import { CURRENT_DRAFT_YEAR } from '../config.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const DATA_DIR = join(__dirname, '..', 'data');
export const NFLVERSE_CONTRACTS_URL =
  'https://github.com/nflverse/nflverse-data/releases/download/contracts/historical_contracts.parquet';

export const contractsPath = (season) => join(DATA_DIR, `contracts-${season}.json`);

let teamIndex = null;
function teamsByNickname() {
  if (teamIndex) return teamIndex;
  const teams = JSON.parse(readFileSync(join(DATA_DIR, 'nfl-teams.json'), 'utf8'));
  teamIndex = new Map();
  for (const t of teams) {
    teamIndex.set(t.name.toLowerCase(), t.id);
    teamIndex.set(t.id.toLowerCase(), t.id);
  }
  // Older names that still show up on long contracts.
  teamIndex.set('redskins', 'WAS');
  teamIndex.set('football team', 'WAS');
  teamIndex.set('lv', 'LV');
  teamIndex.set('lar', 'LAR');
  return teamIndex;
}

// "Jets" -> "NYJ"; "TEN/NYJ" (traded mid-contract) -> the last team listed.
export function teamIdFromOtc(name) {
  if (!name) return null;
  const parts = String(name).split('/').map((s) => s.trim().toLowerCase());
  const idx = teamsByNickname();
  return idx.get(parts[parts.length - 1]) || null;
}

const num = (v) => (v == null || Number.isNaN(Number(v)) ? 0 : Math.round(Number(v) * 1e6));
const median = (xs) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  return s[s.length >> 1];
};

// OTC's projected cap for a year, recovered from cap_number / cap_percent on
// large contracts (cap_percent is rounded to 0.1%, so small ones are noisy).
export function impliedCaps(rows, years) {
  const out = {};
  for (const y of years) {
    const ratios = [];
    for (const r of rows) {
      const s = (r.season_history || []).find((h) => h?.year === String(y));
      if (s && s.cap_percent >= 0.05 && s.cap_number > 0) ratios.push(s.cap_number / s.cap_percent);
    }
    const m = median(ratios);
    if (m) out[y] = Math.round(m * 10) / 10 * 1e6; // whole $0.1M
  }
  return out;
}

// rows: raw parquet objects. Returns the GM Desk contracts file.
export function buildContractsFile(rows, { season = CURRENT_DRAFT_YEAR, fetchedAt = new Date().toISOString() } = {}) {
  const active = rows.filter((r) => r.is_active);
  // A player can carry more than one active row after a renegotiation; keep
  // the most recent signing.
  const byPlayer = new Map();
  for (const r of active) {
    const key = r.otc_id ?? `${r.player}|${r.position}`;
    const prev = byPlayer.get(key);
    if (!prev || (r.year_signed ?? 0) > (prev.year_signed ?? 0)) byPlayer.set(key, r);
  }

  const players = [];
  const pending = [];
  const unmatched = new Set();
  for (const r of byPlayer.values()) {
    const hist = (r.season_history || []).filter((h) => h && /^\d{4}$/.test(String(h.year)));
    // The real end of a contract is its last year with salary paid. Later
    // "void" years only carry leftover bonus proration (OTC shows them with
    // no cash); the player is a free agent once they start.
    const paid = hist.filter((h) => Number(h.cash_paid) > 0);
    const lastYear = hist.length
      ? Math.max(...(paid.length ? paid : hist).map((h) => Number(h.year)))
      : (r.year_signed ?? 0) + (r.years ?? 0) - 1;
    const base = {
      id: r.otc_id ?? null,
      gsis: r.gsis_id || null,
      name: r.player,
      pos: r.position,
      signed: r.year_signed ?? null,
      years: r.years ?? null,
      value: num(r.value),
      apy: num(r.apy),
      gtd: num(r.guaranteed),
      college: r.college || null,
      draft: r.draft_year ? { year: r.draft_year, round: r.draft_round ?? null, pick: r.draft_overall ?? null } : null,
      lastYear,
    };

    if (lastYear === season - 1) {
      const lastSeason = hist.find((h) => Number(h.year) === lastYear);
      const team = teamIdFromOtc(lastSeason?.team || r.team);
      if (team) pending.push({ ...base, team, capLast: num(lastSeason?.cap_number) || base.apy });
      else unmatched.add(r.team);
      continue;
    }
    if (lastYear < season) continue;

    const cap = {};
    let team = null;
    let est = false;
    if (hist.length) {
      for (const h of hist) {
        const y = Number(h.year);
        if (y < season || y > lastYear) continue;
        cap[y] = {
          cap: num(h.cap_number),
          base: num(h.base_salary),
          bonus: num(h.prorated_bonus),
          roster: num(h.roster_bonus) + num(h.per_game_roster_bonus) + num(h.workout_bonus),
          option: num(h.option_bonus),
          gtd: num(h.guaranteed_salary),
          cash: num(h.cash_paid),
        };
        if (y === season) team = teamIdFromOtc(h.team);
      }
      if (!team) {
        const first = hist.find((h) => Number(h.year) >= season);
        team = teamIdFromOtc(first?.team || r.team);
      }
    } else {
      est = true;
      team = teamIdFromOtc(r.team);
      for (let y = season; y <= lastYear; y++) cap[y] = { cap: base.apy };
    }
    if (!team) { unmatched.add(r.team); continue; }
    // Bonus proration parked in void years. It isn't a cap number in any
    // real season, but it accelerates into dead money if the player is cut.
    const voidBonus = hist
      .filter((h) => Number(h.year) > lastYear)
      .reduce((a, h) => a + num(h.prorated_bonus) + num(h.option_bonus), 0);
    players.push({ ...base, team, est, cap, ...(voidBonus ? { void: voidBonus } : {}) });
  }

  const capYears = [season, season + 1, season + 2];
  return {
    season,
    source: 'nflverse contracts (OverTheCap)',
    source_url: NFLVERSE_CONTRACTS_URL,
    fetched_at: fetchedAt,
    otc_cap_projection: impliedCaps(active, capYears),
    tag_shares: tagShares(rows, season),
    players: players.sort((a, b) => (b.cap[season]?.cap ?? 0) - (a.cap[season]?.cap ?? 0)),
    pending_free_agents: pending.sort((a, b) => b.apy - a.apy),
    unmatched_teams: [...unmatched].filter(Boolean),
  };
}

// Download and parse the nflverse file (about 11 MB). `fromFile` reads a
// local copy instead (offline runs and tests).
export async function fetchContractRows({ fromFile } = {}) {
  const { parquetReadObjects } = await import('hyparquet');
  let buf;
  if (fromFile) {
    const b = readFileSync(fromFile);
    buf = b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
  } else {
    const res = await fetch(NFLVERSE_CONTRACTS_URL, { redirect: 'follow' });
    if (!res.ok) throw new Error(`nflverse contracts download failed: HTTP ${res.status}`);
    buf = await res.arrayBuffer();
  }
  const columns = ['player', 'position', 'team', 'is_active', 'year_signed', 'years', 'value', 'apy',
    'guaranteed', 'apy_cap_pct', 'otc_id', 'gsis_id', 'college', 'draft_year', 'draft_round', 'draft_overall', 'season_history'];
  const rows = await parquetReadObjects({ file: buf, columns });
  // hyparquet returns INT64 as BigInt; nothing here needs that range.
  for (const r of rows) for (const k of Object.keys(r)) if (typeof r[k] === 'bigint') r[k] = Number(r[k]);
  return rows;
}

// ---------------------------------------------------------------------------
// Loading: a refreshed snapshot in the database wins over the committed file,
// so an admin refresh survives Railway redeploys.
let cache = { season: null, data: null, at: 0 };

export function invalidateContracts() { cache = { season: null, data: null, at: 0 }; }

export async function loadContracts(season = CURRENT_DRAFT_YEAR) {
  if (cache.season === season && cache.data && Date.now() - cache.at < 10 * 60_000) return cache.data;
  // The newer of the latest refresh snapshot and the committed file.
  let snap = null;
  let file = null;
  try {
    const { rows } = await pool.query(
      'SELECT data FROM contract_snapshots WHERE season = $1 ORDER BY fetched_at DESC LIMIT 1',
      [season]
    );
    if (rows[0]) snap = rows[0].data;
  } catch (e) {
    if (e.code !== '42P01') console.warn('[contracts] snapshot read failed:', e.message);
  }
  try { file = JSON.parse(readFileSync(contractsPath(season), 'utf8')); } catch { file = null; }
  const at = (d) => (d?.fetched_at ? Date.parse(d.fetched_at) : 0);
  const data = at(snap) >= at(file) ? snap || file : file;
  cache = { season, data, at: Date.now() };
  return data;
}

export async function getCapSettings(season = CURRENT_DRAFT_YEAR) {
  try {
    const { rows } = await pool.query('SELECT cap_settings FROM draft_settings WHERE id = 1');
    const s = rows[0]?.cap_settings?.[season];
    if (s?.cap_limit) return { cap_limit: Number(s.cap_limit), note: s.note || null, set_at: s.set_at || null };
  } catch (e) {
    if (e.code !== '42703') console.warn('[contracts] cap settings read failed:', e.message);
  }
  return null;
}

// Franchise tag groups. The NFL sets one tag figure per group; offensive
// linemen share one, and so do kickers and punters.
const TAG_GROUP = {
  QB: 'QB', RB: 'RB', FB: 'RB', WR: 'WR', TE: 'TE',
  LT: 'OL', LG: 'OL', C: 'OL', RG: 'OL', RT: 'OL', OL: 'OL', OT: 'OL', IOL: 'OL', G: 'OL',
  IDL: 'DT', DT: 'DT', ED: 'DE', EDGE: 'DE', DE: 'DE', LB: 'LB', ILB: 'LB', OLB: 'LB',
  CB: 'CB', S: 'S', FS: 'S', SS: 'S', K: 'KP', P: 'KP',
};
export const tagGroup = (pos) => TAG_GROUP[String(pos || '').toUpperCase()] || null;

// Franchise tag share of the cap per group, the way the CBA computes it:
// for each of the previous five seasons, the five largest cap numbers at the
// group as a share of that season's cap; the tag is the average share times
// the new cap. Uses every contract row (active or not), because past seasons
// belong to contracts that have since ended.
export function tagShares(rows, season) {
  const years = [1, 2, 3, 4, 5].map((k) => season - k);
  const caps = impliedCaps(rows, years);
  // One cap number per player per year: a renegotiated deal repeats years.
  const seen = new Map();
  for (const r of rows) {
    const g = tagGroup(r.position);
    if (!g) continue;
    for (const h of r.season_history || []) {
      const y = Number(h?.year);
      if (!caps[y] || !(h.cap_number > 0)) continue;
      const key = `${r.otc_id ?? r.player}|${y}`;
      const prev = seen.get(key);
      if (!prev || (r.year_signed ?? 0) > prev.signed) seen.set(key, { g, y, cap: h.cap_number * 1e6, signed: r.year_signed ?? 0 });
    }
  }
  const byGroupYear = new Map();
  for (const v of seen.values()) {
    const k = `${v.g}|${v.y}`;
    if (!byGroupYear.has(k)) byGroupYear.set(k, []);
    byGroupYear.get(k).push(v.cap);
  }
  const shares = new Map();
  for (const [k, list] of byGroupYear) {
    const [g, y] = k.split('|');
    const top = list.sort((a, b) => b - a).slice(0, 5);
    if (top.length < 5) continue;
    const share = top.reduce((a, b) => a + b, 0) / 5 / caps[y];
    if (!shares.has(g)) shares.set(g, []);
    shares.get(g).push(share);
  }
  const out = {};
  for (const [g, list] of shares) out[g] = Math.round((list.reduce((a, b) => a + b, 0) / list.length) * 1e5) / 1e5;
  return out;
}

// Tag figures in dollars for a cap limit, rounded to $10K.
export function tagEstimates(shares, capLimit) {
  const out = {};
  if (!shares || !capLimit) return out;
  for (const [g, s] of Object.entries(shares)) out[g] = Math.round((s * capLimit) / 1e4) * 1e4;
  return out;
}

// How many contracts count against the cap. In the offseason only the 51
// largest cap numbers count (the "top 51" rule).
export const TOP_51 = 51;

export function teamCapSummary(data, team, { season, capLimit, capSource }) {
  const roster = data.players.filter((p) => p.team === team && p.cap[season]);
  const counts = roster
    .map((p) => p.cap[season].cap)
    .sort((a, b) => b - a);
  const top51 = counts.slice(0, TOP_51).reduce((a, b) => a + b, 0);
  const total = counts.reduce((a, b) => a + b, 0);
  const future = {};
  for (const y of [season + 1, season + 2]) {
    future[y] = roster.reduce((a, p) => a + (p.cap[y]?.cap || 0), 0);
  }
  return {
    team,
    season,
    cap_limit: capLimit,
    cap_limit_source: capSource,
    under_contract: roster.length,
    committed_top51: top51,
    committed_total: total,
    cap_space: capLimit != null ? capLimit - top51 : null,
    future_committed: future,
    estimated_count: roster.filter((p) => p.est).length,
    players: roster.sort((a, b) => b.cap[season].cap - a.cap[season].cap),
    pending_free_agents: data.pending_free_agents.filter((p) => p.team === team),
  };
}
