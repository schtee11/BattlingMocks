// Projected draft order ("if the season ended today").
//
// ESPN only publishes the official draft order after the Super Bowl, so for
// most of the mock-draft season there is nothing to sync. This builds a
// 7-round order from live ESPN standings plus a curated list of traded picks
// (server/src/data/pick-trades-YYYY.json), mirroring what draft sites show
// mid-season:
//
//   1. Non-playoff teams (current seed > 7), worst record first.
//   2. Playoff teams after them, worst record first.
//   Ties: lower point differential picks earlier (a rough stand-in for the
//   strength-of-schedule tiebreaker).
//
// Rounds 2-7 repeat the round-1 slot order (no comp picks). Ownership then
// moves per the traded picks: scanned live from Wikipedia's draft article
// (services/pickTradesWiki.js), falling back to the committed
// pick-trades-YYYY.json. Each row records original_team so the UI can show
// "via IND".

import { readFileSync, existsSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';
import { fetchWikiTrades } from './pickTradesWiki.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const DATA_DIR = join(__dirname, '..', 'data');

// ESPN abbreviations that differ from the app's canonical team ids.
const ESPN_TO_APP = { WSH: 'WAS', JAC: 'JAX', LA: 'LAR' };
export const toAppTeam = (abbr) => ESPN_TO_APP[abbr] || abbr;

function loadTeams() {
  const teams = JSON.parse(readFileSync(join(DATA_DIR, 'nfl-teams.json'), 'utf8'));
  return new Map(teams.map((t) => [t.id, `${t.city} ${t.name}`]));
}

export const pickTradesPath = (year) => join(DATA_DIR, `pick-trades-${year}.json`);

function readPickTradesFile(year) {
  const path = pickTradesPath(year);
  if (!existsSync(path)) return { trades: [], manual: [] };
  const j = JSON.parse(readFileSync(path, 'utf8'));
  return { trades: j.trades || [], manual: j.manual || [], source: j.source };
}

export function loadPickTrades(year) {
  const { trades, manual } = readPickTradesFile(year);
  return mergeManual(trades, manual);
}

// Manual entries (pick-trades-YYYY.json → "manual") win over scanned ones for
// the same round + original team. Use them for deals Wikipedia hasn't caught
// up with, or to correct a mis-parse.
function mergeManual(trades, manual = []) {
  if (!manual.length) return trades;
  const key = (t) => `${t.round}|${t.from || (t.earlier_of || []).join('+')}`;
  const overridden = new Set(manual.map(key));
  const touched = new Set(manual.flatMap((t) => (t.earlier_of || [t.from]).map((f) => `${t.round}|${f}`)));
  const kept = trades.filter((t) => !overridden.has(key(t)) && !(t.earlier_of || [t.from]).some((f) => touched.has(`${t.round}|${f}`)));
  return [...kept, ...manual];
}

/**
 * Traded picks for a draft year. source:
 *   'auto' (default) live Wikipedia scan, falling back to the committed file
 *   'wikipedia'      live scan only (throws on failure)
 *   'file'           committed pick-trades-YYYY.json only
 */
export async function getPickTrades(year, { source = 'auto' } = {}) {
  const file = readPickTradesFile(year);
  if (source !== 'file') {
    try {
      const wiki = await fetchWikiTrades(year);
      return {
        trades: mergeManual(wiki.trades, file.manual),
        source: 'wikipedia',
        source_url: wiki.source,
        warnings: wiki.warnings,
        manual: file.manual.length,
      };
    } catch (e) {
      if (source === 'wikipedia') throw e;
      return {
        trades: mergeManual(file.trades, file.manual),
        source: 'file',
        source_url: file.source,
        warnings: [`Wikipedia scan failed (${e.message}); used pick-trades-${year}.json`],
        manual: file.manual.length,
      };
    }
  }
  return { trades: mergeManual(file.trades, file.manual), source: 'file', source_url: file.source, warnings: [], manual: file.manual.length };
}

// The draft year Y is decided by the NFL season that starts in Y-1.
export async function fetchStandings(draftYear) {
  const season = draftYear - 1;
  const url = `https://site.api.espn.com/apis/v2/sports/football/nfl/standings?season=${season}`;
  const r = await fetch(url, { headers: { Accept: 'application/json', 'User-Agent': 'MockDraftShowdown/1.0' } });
  if (!r.ok) throw new Error(`ESPN standings HTTP ${r.status}`);
  const data = await r.json();

  const rows = [];
  const walk = (node) => {
    for (const e of node?.standings?.entries || []) {
      const stat = (name) => {
        const s = e.stats?.find((x) => x.name === name);
        return s ? Number(s.value) : null;
      };
      rows.push({
        team: toAppTeam(e.team?.abbreviation),
        wins: stat('wins') ?? 0,
        losses: stat('losses') ?? 0,
        ties: stat('ties') ?? 0,
        win_pct: stat('winPercent') ?? 0,
        differential: stat('differential') ?? stat('pointDifferential') ?? 0,
        seed: stat('playoffSeed'),
      });
    }
    for (const c of node?.children || []) walk(c);
  };
  walk(data);
  if (rows.length !== 32) throw new Error(`expected 32 teams from ESPN standings, got ${rows.length}`);
  return rows;
}

export function orderFromStandings(standings) {
  const cmp = (a, b) => a.win_pct - b.win_pct || a.differential - b.differential || a.team.localeCompare(b.team);
  const inPlayoffs = (t) => Number.isFinite(t.seed) && t.seed >= 1 && t.seed <= 7;
  return [
    ...standings.filter((t) => !inPlayoffs(t)).sort(cmp),
    ...standings.filter(inPlayoffs).sort(cmp),
  ];
}

// Build the full 7-round projected order (224 rows) for a draft year.
export function buildProjectedOrder(slotOrder, trades = [], { rounds = 7 } = {}) {
  const names = loadTeams();
  const slotIndex = new Map(slotOrder.map((t, i) => [t.team, i]));

  // owner[round][originalTeam] = current owner
  const owner = {};
  for (let r = 1; r <= rounds; r++) {
    owner[r] = Object.fromEntries(slotOrder.map((t) => [t.team, t.team]));
  }
  const applied = [];
  for (const t of trades) {
    const r = Number(t.round);
    if (!owner[r]) continue;
    if (Array.isArray(t.earlier_of)) {
      const [a, b] = t.earlier_of;
      if (!slotIndex.has(a) || !slotIndex.has(b)) continue;
      const [early, late] = slotIndex.get(a) < slotIndex.get(b) ? [a, b] : [b, a];
      owner[r][early] = t.earlier_to;
      owner[r][late] = t.later_to;
      applied.push(`R${r}: ${early}→${t.earlier_to}, ${late}→${t.later_to}`);
    } else if (slotIndex.has(t.from) && t.to) {
      owner[r][t.from] = t.to;
      applied.push(`R${r}: ${t.from}→${t.to}`);
    }
  }

  const order = [];
  let pick = 1;
  for (let r = 1; r <= rounds; r++) {
    for (const t of slotOrder) {
      const team = owner[r][t.team];
      const via = team !== t.team ? t.team : null;
      // "(via XXX)" matches the label convention used across the app.
      const base = names.get(team) || team;
      order.push({
        pick_number: pick++,
        round: r,
        team,
        team_name: via ? `${base} (via ${via})` : base,
        original_team: via,
      });
    }
  }
  return { order, applied };
}

export async function computeProjectedOrder(draftYear, { tradeSource = 'auto' } = {}) {
  const [standings, trades] = await Promise.all([
    fetchStandings(draftYear),
    getPickTrades(draftYear, { source: tradeSource }),
  ]);
  const slots = orderFromStandings(standings);
  const { order, applied } = buildProjectedOrder(slots, trades.trades);
  return {
    standings: slots,
    order,
    applied,
    trades_source: trades.source,
    trades_source_url: trades.source_url,
    trade_warnings: trades.warnings,
  };
}
