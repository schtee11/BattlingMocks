// Market valuations from real contracts.
//
// A player's market price is what comparable players actually signed for:
// veteran contracts from the last four league years at his position, where
// the player was a similar age, had played a similar share of his team's
// snaps, and (for veterans) had been paid similarly before. His ask is the
// weighted median of their pay as a share of the cap, times the new cap;
// the length and guaranteed share come from the same deals. Every valuation
// carries its comparables, so the UI can show why a player asks what he asks.
//
// Sources (all nflverse, all free):
//   contracts    historical_contracts.parquet (OverTheCap): every contract
//   snap counts  snap_counts_{season}.parquet (PFR): snaps by game
//   players      players.parquet: gsis/pfr/otc ids and birth dates
import { readFileSync } from 'fs';
import { fetchImpactPlays, impactAsOf, impactSeasonsFor } from './impact.js';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import { pool } from '../db/pool.js';
import { CURRENT_DRAFT_YEAR } from '../config.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const DATA_DIR = join(__dirname, '..', 'data');
const NFLVERSE = 'https://github.com/nflverse/nflverse-data/releases/download';
export const valuationsPath = (season) => join(DATA_DIR, `valuations-${season}.json`);

export const METHOD_VERSION = 1;
const LOOKBACK = 4; // league years of comparable deals
const PREV_MAX_AGE = Number(process.env.PREV_MAX_AGE ?? 4);
const K = 10; // comparables per valuation
const SHOWN = 5; // comparables kept for display

const GROUP = {
  QB: 'QB', RB: 'RB', FB: 'RB', WR: 'WR', TE: 'TE',
  LT: 'OT', RT: 'OT', T: 'OT', OT: 'OT', LG: 'IOL', RG: 'IOL', C: 'IOL', G: 'IOL', IOL: 'IOL', OL: 'IOL',
  IDL: 'IDL', DT: 'IDL', NT: 'IDL', ED: 'ED', EDGE: 'ED', DE: 'ED', OLB: 'LB', LB: 'LB', ILB: 'LB', MLB: 'LB',
  CB: 'CB', S: 'S', FS: 'S', SS: 'S', SAF: 'S', K: 'K', P: 'P', LS: 'LS',
};
export const groupOf = (pos) => GROUP[String(pos || '').toUpperCase()] || null;
const SPECIALIST = new Set(['K', 'P', 'LS']);

const toNum = (o) => { for (const k of Object.keys(o)) if (typeof o[k] === 'bigint') o[k] = Number(o[k]); return o; };

async function readParquet(url, columns) {
  const { parquetReadObjects } = await import('hyparquet');
  // GitHub release downloads occasionally fail with a 5xx; retry those.
  let res;
  for (let attempt = 0; attempt < 4; attempt++) {
    res = await fetch(url, { redirect: 'follow' });
    if (res.ok || res.status < 500) break;
    await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
  }
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return (await parquetReadObjects({ file: await res.arrayBuffer(), columns })).map(toNum);
}

// Players crosswalk and snap counts for the seasons the model reads.
export async function fetchMarketInputs(season = CURRENT_DRAFT_YEAR, { impact = true } = {}) {
  const first = season - LOOKBACK - 2; // comparables signed LOOKBACK years back read two prior seasons
  const players = await readParquet(`${NFLVERSE}/players/players.parquet`, ['gsis_id', 'pfr_id', 'otc_id', 'birth_date', 'display_name']);
  const snaps = {};
  for (let y = first; y <= season - 1; y++) {
    try {
      snaps[y] = await readParquet(`${NFLVERSE}/snap_counts/snap_counts_${y}.parquet`,
        ['game_id', 'game_type', 'pfr_player_id', 'team', 'offense_pct', 'defense_pct', 'st_pct']);
    } catch (e) {
      if (y < season - 1) throw e; // the season in progress may not be published yet
    }
  }
  const STAT_COLS = ['player_id', 'position', 'games', 'passing_epa', 'rushing_epa', 'receiving_epa', 'rushing_yards', 'receiving_yards', 'target_share',
    'attempts', 'sacks_suffered', 'carries', 'passing_cpoe',
    'def_tackles_solo', 'def_tackle_assists', 'def_tackles_for_loss', 'def_sacks', 'def_qb_hits', 'def_interceptions', 'def_pass_defended'];
  const stats = {};
  for (let y = first; y <= season - 1; y++) {
    // A missing season only costs that season's production scores.
    try { stats[y] = await readParquet(`${NFLVERSE}/stats_player/stats_player_reg_${y}.parquet`, STAT_COLS); }
    catch (e) { console.warn(`[valuations] no ${y} player stats: ${e.message}`); }
  }
  let adv = [];
  try { adv = await readParquet(`${NFLVERSE}/pfr_advstats/advstats_season_def.parquet`, ['season', 'pfr_id', 'prss', 'sk', 'int', 'tgt', 'yds']); }
  catch (e) { console.warn('[valuations] PFR advanced defense unavailable:', e.message); }
  // Plays with the players on the field, for on-field impact (grades only;
  // a failure leaves grades on production and snaps as before).
  let impactPlays = null;
  if (impact && Number(process.env.IMPACT_W ?? 0) > 0) {
    try { impactPlays = await fetchImpactPlays(impactSeasonsFor(season)); }
    catch (e) { console.warn('[valuations] impact plays unavailable:', e.message); }
  }
  return { players, snaps, stats, adv, impactPlays };
}

// Production each season, as a percentile among players at the same
// position (0 = least, 1 = most). Per team game, so missed games count.
// Offensive linemen and specialists have no box-score production; for them
// the model leans on role, pay and draft slot.
const SKILL_EPA = Number(process.env.SKILL_EPA ?? 1);
// QBs: how efficiently they play, not how much (snap share covers that).
// EPA per play (dropbacks and runs), pulled toward zero for small samples
// (QB_SHRINK plays of league-average play added), plus completion % over
// expected when QB_PROD is 'cpoe'.
const QB_PROD = process.env.QB_PROD ?? 'eff';
const QB_SHRINK = Number(process.env.QB_SHRINK ?? 150);
function qbEfficiency(s) {
  const plays = (s.attempts || 0) + (s.sacks_suffered || 0) + (s.carries || 0);
  const epa = (s.passing_epa || 0) + (s.rushing_epa || 0);
  const eff = epa / (plays + QB_SHRINK);
  if (QB_PROD !== 'cpoe') return eff;
  const w = plays / (plays + QB_SHRINK);
  return eff + 0.01 * (Number(s.passing_cpoe) || 0) * w;
}
const PROD = {
  QB: (s) => (s.passing_epa || 0) + (s.rushing_epa || 0),
  // Skill players: EPA (what their plays added to the chance of scoring)
  // blended with yards (SKILL_EPA = EPA's share; 10 yards ≈ 1 point).
  // Backs: half EPA, half yards. Rushing EPA runs negative even for great
  // backs and mostly reflects the line and play calling.
  RB: (s) => 0.5 * 10 * ((s.rushing_epa || 0) + (s.receiving_epa || 0)) + 0.5 * ((s.rushing_yards || 0) + (s.receiving_yards || 0)),
  WR: (s) => SKILL_EPA * 10 * (s.receiving_epa || 0) + (1 - SKILL_EPA) * (s.receiving_yards || 0),
  TE: (s) => SKILL_EPA * 10 * (s.receiving_epa || 0) + (1 - SKILL_EPA) * (s.receiving_yards || 0),
  ED: (s, a) => (a ? (a.prss || 0) + (a.sk || 0) : (s.def_qb_hits || 0) + 2 * (s.def_sacks || 0)),
  IDL: (s, a) => (a ? (a.prss || 0) + (a.sk || 0) : (s.def_qb_hits || 0) + 2 * (s.def_sacks || 0)) + 0.5 * (s.def_tackles_for_loss || 0),
  LB: (s) => (s.def_tackles_solo || 0) + 0.5 * (s.def_tackle_assists || 0) + 2 * (s.def_tackles_for_loss || 0) + 3 * (s.def_sacks || 0) + 2 * (s.def_pass_defended || 0),
  CB: (s, a) => 2 * (s.def_pass_defended || 0) + 4 * (s.def_interceptions || 0) + 0.3 * (s.def_tackles_solo || 0) + coverage(a, 4),
  S: (s, a) => 2 * (s.def_pass_defended || 0) + 4 * (s.def_interceptions || 0) + 0.5 * (s.def_tackles_solo || 0) + coverage(a, 6),
};
// Coverage (PFR): yards allowed against what a league-average defender
// allows on the same targets (about 7.5 a target), so fewer yards on more
// targets counts for more. Divided down to sit alongside playmaking.
const LEAGUE_YPT = 7.5;
const coverage = (a, div) => (a && a.tgt > 0 ? (LEAGUE_YPT * a.tgt - (a.yds || 0)) / div : 0);
export function productionIndex(inputs, meta, groupByGsis) {
  const pfrByGsis = new Map(inputs.players.filter((p) => p.gsis_id && p.pfr_id).map((p) => [p.gsis_id, p.pfr_id]));
  const advKey = new Map((inputs.adv || []).map((a) => [`${a.pfr_id}|${a.season}`, a]));
  const out = new Map(); // `${gsis}|${y}` → percentile
  for (const [y, rows] of Object.entries(inputs.stats || {})) {
    const games = meta[y]?.games || 17;
    const byGroup = new Map();
    for (const s of rows) {
      const g = groupByGsis.get(s.player_id) || groupOf(s.position);
      if (!g || !PROD[g]) continue;
      const a = advKey.get(`${pfrByGsis.get(s.player_id)}|${y}`);
      const v = g === 'QB' && QB_PROD !== 'total' ? qbEfficiency(s) : PROD[g](s, a) / games;
      if (!byGroup.has(g)) byGroup.set(g, []);
      byGroup.get(g).push({ id: s.player_id, v });
    }
    for (const list of byGroup.values()) {
      list.sort((a, b) => a.v - b.v);
      list.forEach((x, i) => out.set(`${x.id}|${y}`, list.length > 1 ? i / (list.length - 1) : 0.5));
    }
  }
  return out;
}
const prodBefore = (gsis, Y, prod) => {
  if (!gsis) return null;
  const p1 = prod.get(`${gsis}|${Y - 1}`);
  const p2 = prod.get(`${gsis}|${Y - 2}`);
  if (p1 == null && p2 == null) return null;
  return (2 * (p1 ?? 0) + (p2 ?? 0)) / 3;
};

// Share of his team's regular-season snaps a player played each season:
// snaps over games, with games he missed counting as zero. Specialists are
// measured by special-teams snaps.
export function seasonShares(snaps) {
  const out = new Map(); // `${pfr}|${season}` → { share, games, st }
  const meta = {};
  for (const [y, rows] of Object.entries(snaps)) {
    const reg = rows.filter((r) => r.game_type === 'REG' && r.pfr_player_id);
    const teamGames = new Map();
    for (const r of reg) {
      if (!teamGames.has(r.team)) teamGames.set(r.team, new Set());
      teamGames.get(r.team).add(r.game_id);
    }
    const games = Math.max(...[...teamGames.values()].map((s) => s.size), 1);
    meta[y] = { games };
    const acc = new Map();
    for (const r of reg) {
      const a = acc.get(r.pfr_player_id) || { sum: 0, st: 0, g: 0 };
      a.sum += Math.max(Number(r.offense_pct) || 0, Number(r.defense_pct) || 0);
      a.st += Number(r.st_pct) || 0;
      a.g += 1;
      acc.set(r.pfr_player_id, a);
    }
    for (const [id, a] of acc) out.set(`${id}|${y}`, { share: Math.min(1, a.sum / games), st: Math.min(1, a.st / games), games: a.g });
  }
  return { shares: out, meta };
}

// Role going into a signing in league year Y: the last season counts twice
// as much as the one before.
function roleBefore(pfr, Y, shares, specialist) {
  if (!pfr) return null;
  const pick = (y) => {
    const s = shares.get(`${pfr}|${y}`);
    return s ? (specialist ? s.st : s.share) : 0;
  };
  const s1 = shares.get(`${pfr}|${Y - 1}`);
  const s2 = shares.get(`${pfr}|${Y - 2}`);
  if (!s1 && !s2) return null; // no snaps in either season: no basis
  return { role: (2 * pick(Y - 1) + pick(Y - 2)) / 3, last: s1 ? (specialist ? s1.st : s1.share) : 0, games: s1?.games || 0, prior: s2 ? (specialist ? s2.st : s2.share) : 0, priorGames: s2?.games || 0 };
}

const ageIn = (birth, Y) => {
  if (!birth) return null;
  const d = new Date(birth);
  if (Number.isNaN(d.getTime())) return null;
  // Age on September 1 of the season the deal starts.
  return Y - d.getUTCFullYear() - (d.getUTCMonth() > 8 ? 1 : 0);
};

const isRookieDeal = (c) => c.draft_year != null && c.year_signed === c.draft_year;

function wmedian(items) { // [{ v, w }]
  const s = items.filter((x) => Number.isFinite(x.v)).sort((a, b) => a.v - b.v);
  const total = s.reduce((a, x) => a + x.w, 0);
  let run = 0;
  for (const x of s) { run += x.w; if (run >= total / 2) return x.v; }
  return null;
}

// How far apart two players are, for the same position. Each term is in
// units of a "meaningful difference"; production counts where it exists.
export const WEIGHTS = { age: 2.5, role: 0.2, prod: 0.15, prev: 0.35, draft: 1.2, missPrev: 1 };
// QBs: previous pay says less (one outlier contract shouldn't make a
// declining QB a comparable for the league's best) and play says more.
const QB_W = { prev: Number(process.env.QB_PREVW ?? 0.35), prod: Number(process.env.QB_PRODW ?? 0.15) };
export function distance(a, b, W = WEIGHTS) {
  const qb = a.group === 'QB';
  let d = Math.abs(a.age - b.age) / W.age + Math.abs(a.role - b.role) / W.role;
  if (a.prod != null && b.prod != null) d += Math.abs(a.prod - b.prod) / (qb ? QB_W.prod : W.prod);
  if (a.prev != null && b.prev != null) d += Math.abs(Math.log(a.prev / b.prev)) / (qb ? QB_W.prev : W.prev);
  else if ((a.prev != null) !== (b.prev != null)) d += W.missPrev;
  if (W.draft) d += Math.abs(a.draft - b.draft) / W.draft;
  return d;
}
const draftScore = (overall) => Math.log(Math.min(Number(overall) || 260, 260));

// The contract history, indexed: players by otc/gsis id, each player's
// deals by year, and the comparable pool (veteran deals with a known role).
export function indexContracts(rows, inputs) {
  const byGsis = new Map();
  const byOtc = new Map();
  for (const p of inputs.players) {
    if (p.gsis_id) byGsis.set(p.gsis_id, p);
    if (p.otc_id != null) byOtc.set(String(p.otc_id), p);
  }
  const person = (c) => (c.gsis_id && byGsis.get(c.gsis_id)) || (c.otc_id != null && byOtc.get(String(c.otc_id))) || null;
  const dealsOf = new Map(); // otc_id → deals sorted by year
  for (const c of rows) {
    const k = String(c.otc_id ?? c.player);
    if (!dealsOf.has(k)) dealsOf.set(k, []);
    dealsOf.get(k).push(c);
  }
  for (const list of dealsOf.values()) list.sort((a, b) => (a.year_signed ?? 0) - (b.year_signed ?? 0));
  // What he was paid going into year Y: his latest veteran deal signed before Y.
  const prevPct = (c, Y) => {
    const list = dealsOf.get(String(c.otc_id ?? c.player)) || [];
    let best = null;
    // Only a deal signed in the last PREV_MAX_AGE years says what the market
    // thinks of him now; an old one (a long deal signed at his peak) doesn't.
    for (const d of list) if ((d.year_signed ?? 0) < Y && (d.year_signed ?? 0) >= Y - PREV_MAX_AGE && !isRookieDeal(d) && d.apy_cap_pct > 0) best = d;
    return best ? best.apy_cap_pct : null;
  };
  return { person, prevPct };
}

export function comparablePool(rows, idx, ctx, { from, to }) {
  const { shares, prod } = ctx;
  const pool = [];
  for (const c of rows) {
    const Y = c.year_signed;
    if (Y == null || Y < from || Y > to || isRookieDeal(c) || !(c.apy_cap_pct > 0) || !(c.years > 0)) continue;
    const group = groupOf(c.position);
    if (!group) continue;
    const who = idx.person(c);
    const age = ageIn(who?.birth_date, Y);
    const r = roleBefore(who?.pfr_id, Y, shares, SPECIALIST.has(group));
    if (age == null || !r) continue;
    pool.push({
      key: String(c.otc_id ?? c.player), group, Y, age, role: r.role, prev: idx.prevPct(c, Y), prod: prod ? prodBefore(who?.gsis_id || c.gsis_id, Y, prod) : null,
      draft: draftScore(c.draft_overall),
      pct: c.apy_cap_pct, years: c.years, gtdShare: c.value > 0 ? Math.min(1, (c.guaranteed || 0) / c.value) : 0,
      name: c.player, apy: Math.round((c.apy || 0) * 1e6), team: c.team || null,
    });
  }
  // A restructure or re-sign can repeat a player's deal in the same year:
  // keep one deal per player per league year (the larger).
  const best = new Map();
  for (const p of pool) {
    const k = `${p.key}|${p.Y}`;
    const prev = best.get(k);
    if (!prev || p.pct > prev.pct) best.set(k, p);
  }
  return [...best.values()];
}

// Values one player from the pool. subject: { group, age, role, prev }
export function valueAgainst(subject, poolRows, W = WEIGHTS, k = K) {
  // QBs: starters price off starters' deals, backups off backups'.
  const qbSide = (r) => (r >= QB_STARTER ? 1 : 0);
  const cands = poolRows.filter((c) => c.group === subject.group && c.key !== subject.key
    && !(QB_SPLIT && subject.group === 'QB' && qbSide(c.role) !== qbSide(subject.role)));
  if (cands.length < k) return null;
  const near = [];
  const seen = new Set();
  for (const x of cands.map((c) => ({ c, d: distance(subject, c, W) })).sort((a, b) => a.d - b.d)) {
    if (seen.has(x.c.key)) continue; // one deal per player
    seen.add(x.c.key);
    near.push(x);
    if (near.length === k) break;
  }
  const w = (d) => 1 / (1 + d);
  return {
    pct: wmedian(near.map(({ c, d }) => ({ v: c.pct, w: w(d) }))),
    years: Math.round(wmedian(near.map(({ c, d }) => ({ v: c.years, w: w(d) })))),
    gtdShare: Math.round(wmedian(near.map(({ c, d }) => ({ v: c.gtdShare, w: w(d) }))) * 100) / 100,
    comps: near.slice(0, SHOWN).map(({ c }) => ({
      name: c.name, year: c.Y, team: c.team, years: c.years, apy: c.apy, pct: Math.round(c.pct * 10000) / 10000,
      age: c.age, role: Math.round(c.role * 100) / 100, prod: c.prod != null ? Math.round(c.prod * 100) / 100 : null,
    })),
    spread: (() => {
      const pcts = near.map(({ c }) => c.pct).sort((a, b) => a - b);
      return [pcts[Math.floor(pcts.length * 0.25)], pcts[Math.floor(pcts.length * 0.75)]].map((x) => Math.round(x * 10000) / 10000);
    })(),
  };
}

// Regression per position: log(pay share) from age, role, production,
// previous pay and draft slot, fit on real deals (at least 1% of the cap).
// It prices role players well; comparables price starters and stars better
// (a regression pulls stars toward the average), so each valuation uses
// comparables when they point to a starter-level deal and the model below.
const MIN_PCT = 0.01;
const QB_SPLIT = process.env.QB_SPLIT !== '0';
const QB_STARTER = Number(process.env.QB_STARTER ?? 0.5);
const SWITCH = 0.035;
const DEPTH_ROLE = 0.3; // under this share of snaps, a backup
const feat = (t) => {
  const hp = t.prev != null ? 1 : 0;
  const pr = t.prod ?? 0.5;
  return [1, t.age, (t.age * t.age) / 100, t.role, pr, t.prod == null ? 1 : 0, hp ? Math.log(t.prev) : 0, hp, t.draft, t.role * pr];
};
function ridge(X, y, lambda = 3) {
  const n = X[0].length;
  const A = Array.from({ length: n }, () => Array(n).fill(0));
  const b = Array(n).fill(0);
  for (let i = 0; i < X.length; i++) for (let j = 0; j < n; j++) { b[j] += X[i][j] * y[i]; for (let k = 0; k < n; k++) A[j][k] += X[i][j] * X[i][k]; }
  for (let j = 1; j < n; j++) A[j][j] += lambda;
  for (let i = 0; i < n; i++) {
    let p = i;
    for (let r = i + 1; r < n; r++) if (Math.abs(A[r][i]) > Math.abs(A[p][i])) p = r;
    [A[i], A[p]] = [A[p], A[i]]; [b[i], b[p]] = [b[p], b[i]];
    for (let r = 0; r < n; r++) if (r !== i) { const f = A[r][i] / A[i][i]; for (let k = i; k < n; k++) A[r][k] -= f * A[i][k]; b[r] -= f * b[i]; }
  }
  return b.map((v, i) => v / A[i][i]);
}
export function fitModels(pool) {
  const out = {};
  const real = pool.filter((p) => p.pct >= MIN_PCT);
  for (const g of new Set(real.map((p) => p.group))) {
    const P = real.filter((p) => p.group === g);
    if (P.length >= 30) out[g] = ridge(P.map(feat), P.map((p) => Math.log(p.pct)));
  }
  return out;
}
const predict = (coef, t) => (coef ? Math.exp(feat(t).reduce((a, v, i) => a + v * coef[i], 0)) : null);

// The valuation: comparables (shown either way) and the number to use.
// First against every deal, minimum contracts included: if his closest
// comparables signed near the minimum, so does he (depth players, most
// kickers). Otherwise against real deals: comparables for starter-level
// prices, the regression for role players.
export function valuate(subject, pool, models) {
  const all = valueAgainst(subject, pool);
  const specialist = SPECIALIST.has(subject.group);
  if (all?.pct != null && (specialist || (all.pct < 0.008 && subject.role < DEPTH_ROLE))) return { ...all, basis: specialist ? 'comparables' : 'depth' };
  const real = pool.filter((p) => p.pct >= MIN_PCT);
  const v = valueAgainst(subject, real);
  if (!v?.pct) return null;
  const model = predict(models[subject.group], subject);
  const useComps = v.pct >= SWITCH || model == null;
  // The model's number stays inside the middle of the deals shown with it.
  const inRange = model == null ? null : Math.min(v.spread[1], Math.max(v.spread[0], model));
  return { ...v, pct: useComps ? v.pct : inRange, basis: useComps ? 'comparables' : 'model' };
}

// Back-test: value the deals signed in `year` using only earlier deals, and
// compare with what they actually got. Returns the median absolute error as
// a share of the actual pay, overall and by position.
export function backtest(rows, idx, ctx, year) {
  const pool = comparablePool(rows, idx, ctx, { from: year - LOOKBACK, to: year - 1 });
  const tests = comparablePool(rows, idx, ctx, { from: year, to: year });
  const models = fitModels(pool);
  const errs = [];
  const allErrs = [];
  const byGroup = {};
  for (const t of tests) {
    const v = valuate(t, pool, models);
    if (!v?.pct) continue;
    const e = Math.abs(v.pct - t.pct) / t.pct;
    allErrs.push(e);
    if (t.pct < MIN_PCT) continue; // headline: real deals (≥1% of the cap)
    errs.push(e);
    (byGroup[t.group] ||= []).push(e);
  }
  const med = (xs) => { const s = [...xs].sort((a, b) => a - b); return s.length ? Math.round(s[s.length >> 1] * 1000) / 1000 : null; };
  return {
    year, tested: errs.length, median_error: med(errs),
    all_deals: { tested: allErrs.length, median_error: med(allErrs), within_25pct: allErrs.length ? Math.round((allErrs.filter((e) => e <= 0.25).length / allErrs.length) * 1000) / 1000 : null },
    within_25pct: errs.length ? Math.round((errs.filter((e) => e <= 0.25).length / errs.length) * 1000) / 1000 : null,
    by_group: Object.fromEntries(Object.entries(byGroup).map(([g, xs]) => [g, { n: xs.length, median_error: med(xs) }])),
  };
}

// Valuations for every player in the contracts file (pending free agents and
// players under contract), keyed by OTC id.
export function buildValuations(rows, inputs, contractsFile, { season = CURRENT_DRAFT_YEAR, builtAt = new Date().toISOString() } = {}) {
  const { shares, meta } = seasonShares(inputs.snaps);
  const idx = indexContracts(rows, inputs);
  const prod = productionIndex(inputs, meta, groupsByGsis(rows));
  const ctx = { shares, prod };
  const pool = comparablePool(rows, idx, ctx, { from: season - LOOKBACK, to: season - 1 });
  const models = fitModels(pool);
  // Each player's most recent contract (the file repeats players across deals).
  const rowById = new Map();
  for (const r of rows) {
    const k = String(r.otc_id);
    const prev = rowById.get(k);
    if (!prev || (r.year_signed ?? 0) > (prev.year_signed ?? 0) || ((r.year_signed ?? 0) === (prev.year_signed ?? 0) && r.is_active && !prev.is_active)) rowById.set(k, r);
  }
  const out = {};
  const gsisById = new Map();
  const subjects = [...contractsFile.pending_free_agents, ...contractsFile.players];
  for (const p of subjects) {
    if (p.id == null || out[p.id]) continue;
    const group = groupOf(p.pos);
    const raw = rowById.get(String(p.id)) || { otc_id: p.id, gsis_id: p.gsis, player: p.name };
    const who = idx.person(raw);
    const age = ageIn(who?.birth_date, season);
    const r = roleBefore(who?.pfr_id, season, shares, SPECIALIST.has(group));
    if (!group || age == null || !r) continue;
    const prev = idx.prevPct({ ...raw, otc_id: p.id }, season);
    const pr = prodBefore(who?.gsis_id || p.gsis, season, prod);
    if (who?.gsis_id || p.gsis) gsisById.set(String(p.id), who?.gsis_id || p.gsis);
    // His own recent veteran contract is market evidence too (for grading
    // roster quality; asks still come from comparables).
    const own = raw.year_signed != null && raw.year_signed >= season - 3 && raw.year_signed <= season - 1
      && !(raw.draft_year != null && raw.year_signed === raw.draft_year) && raw.apy_cap_pct > 0 && p.cap?.[season]
      ? raw.apy_cap_pct : null;
    const v = valuate({ key: String(p.id), group, age, role: r.role, prev, prod: pr, draft: draftScore(raw.draft_overall ?? p.draft?.pick) }, pool, models);
    if (!v?.pct) continue;
    out[p.id] = {
      pct: Math.round(v.pct * 10000) / 10000, basis: v.basis, years: v.years, gtd_share: v.gtdShare, spread: v.spread,
      age, role: Math.round(r.role * 100) / 100, prod: pr != null ? Math.round(pr * 100) / 100 : null, last_share: Math.round(r.last * 100) / 100, last_games: r.games,
      prior_share: Math.round(r.prior * 100) / 100, prior_games: r.priorGames,
      prev_pct: prev != null ? Math.round(prev * 10000) / 10000 : null,
      contract_pct: own != null ? Math.round(own * 10000) / 10000 : null,
      comps: v.comps,
    };
  }
  // On-field impact (services/impact.js), pooled over recent seasons.
  const impact = inputs.impact?.[season] ?? (inputs.impactPlays ? impactAsOf(inputs.impactPlays, season) : null);
  gradePlayers(out, [...contractsFile.players, ...contractsFile.pending_free_agents], { impact, gsisById });
  const lastSeason = season - 1;
  return {
    league: leagueBenchmarks(out, contractsFile, season, loadCalibration()),
    season,
    version: METHOD_VERSION,
    built_at: builtAt,
    sources: ['nflverse contracts (OverTheCap)', 'nflverse snap counts (Pro Football Reference)', 'nflverse players'],
    window: { from: season - LOOKBACK, to: season - 1 },
    snap_seasons: Object.fromEntries(Object.entries(meta).filter(([y]) => Number(y) >= lastSeason - 1)),
    pool_size: pool.length,
    backtest: [backtest(rows, idx, ctx, season - 1), backtest(rows, idx, ctx, season - 2)],
    players: out,
  };
}

// League benchmarks for team needs, all from the same valuations:
//   quantiles   each position's market values (share of the cap), so any
//               player's grade is his percentile at his position
//   starters    per team, the players under contract next season who played
//               the most snaps; their grades across the league give the
//               median starter (and quartiles) at each position
//   weight      how much teams pay starters at each position (median market
//               value of those starters), relative to the average position
//   rookies     what last year's draft class looks like in its first season,
//               by range of picks, as grades
export const STARTERS = { QB: 1, RB: 1, WR: 3, TE: 1, OT: 2, IOL: 3, ED: 2, IDL: 2, LB: 2, CB: 3, S: 2 };
// Backups a team typically carries per group, for depth.
export const BACKUPS_CARRIED = { QB: 1, RB: 1, WR: 2, TE: 1, OT: 1, IOL: 1, ED: 1, IDL: 1, LB: 1, CB: 2, S: 1 };
// What a player is worth for grading roster quality: his market value from
// comparables, averaged with his own recent veteran contract when he has one.
export const worthOf = (v) => (v?.contract_pct != null ? (v.pct + v.contract_pct) / 2 : v?.pct);
export const calibrationPath = join(DATA_DIR, 'needs-calibration.json');
export function loadCalibration() {
  try {
    const c = JSON.parse(readFileSync(calibrationPath, 'utf8'));
    return { counts: c.starters_per_team || null, weights: c.weight || null, vacancy: c.vacancy_weight ?? null };
  } catch { return {}; }
}
const ROOKIE_BUCKETS = [10, 20, 32, 64, 100, 150, 260];
// counts/weights: calibrated values (data/needs-calibration.json, from
// scripts/calibrate-needs.js) override the defaults when present.
export function leagueBenchmarks(vals, contractsFile, season, { counts = null, weights = null, vacancy = null } = {}) {
  const N = counts || STARTERS;
  const all = [...contractsFile.players, ...contractsFile.pending_free_agents];
  const pctsBy = {};
  for (const p of all) {
    const v = vals[p.id];
    const g = groupOf(p.pos);
    if (!v || !N[g]) continue;
    (pctsBy[g] ||= []).push(worthOf(v));
  }
  const quantiles = {};
  for (const [g, xs] of Object.entries(pctsBy)) {
    xs.sort((a, b) => a - b);
    quantiles[g] = Array.from({ length: 21 }, (_, i) => Math.round(xs[Math.min(xs.length - 1, Math.floor((i / 20) * (xs.length - 1)))] * 100000) / 100000);
  }
  const gradeOf = (g, pct) => {
    const q = quantiles[g];
    if (!q) return null;
    let i = 0;
    while (i < 20 && q[i + 1] <= pct) i++;
    const lo = q[i]; const hi = q[Math.min(20, i + 1)];
    const frac = hi > lo ? Math.min(1, Math.max(0, (pct - lo) / (hi - lo))) : 0;
    return Math.min(1, (i + frac) / 20);
  };
  // Starters: next season's contracts, most snaps first.
  const byTeam = new Map();
  for (const p of contractsFile.players) {
    const g = groupOf(p.pos);
    const v = vals[p.id];
    if (!N[g] || !v || !p.cap?.[season]) continue;
    const k = `${p.team}|${g}`;
    if (!byTeam.has(k)) byTeam.set(k, []);
    byTeam.get(k).push({ role: v.role, grade: v.grade ?? gradeOf(g, worthOf(v)), pct: v.pct });
  }
  const starterGrades = {};
  const starterPcts = {};
  // Slot by slot: each team's best, second-best, ... player at the position
  // (the way a team's own starters are ranked), so a team's third guard is
  // measured against the league's typical third guard.
  const slotGrades = {};
  // Backups: each team's best backups beyond its starters (as many as teams
  // typically carry), for judging depth against other teams' depth.
  const backupGrades = {};
  for (const [k, list] of byTeam) {
    const g = k.split('|')[1];
    for (const x of list.sort((a, b) => b.role - a.role).slice(0, N[g])) {
      (starterGrades[g] ||= []).push(x.grade);
      (starterPcts[g] ||= []).push(x.pct);
    }
    const sorted = [...list].sort((a, b) => b.grade - a.grade);
    sorted.slice(0, N[g]).forEach((x, i) => { ((slotGrades[g] ||= [])[i] ||= []).push(x.grade); });
    const need = BACKUPS_CARRIED[g] ?? 1;
    for (let i = 0; i < need; i++) (backupGrades[g] ||= []).push(sorted[N[g] + i]?.grade ?? 0);
  }
  const q = (xs, f) => { const s = [...xs].sort((a, b) => a - b); return s.length ? Math.round(s[Math.floor(f * (s.length - 1))] * 1000) / 1000 : null; };
  const starters = Object.fromEntries(Object.entries(starterGrades).map(([g, xs]) => [g, {
    median: q(xs, 0.5), p25: q(xs, 0.25), p75: q(xs, 0.75), n: xs.length,
    slots: (slotGrades[g] || []).map((s) => q(s, 0.5)),
  }]));
  const medPay = Object.fromEntries(Object.entries(starterPcts).map(([g, xs]) => [g, q(xs, 0.5)]));
  const mean = Object.values(medPay).reduce((a, b) => a + b, 0) / Object.values(medPay).length;
  const payWeight = Object.fromEntries(Object.entries(medPay).map(([g, m]) => [g, Math.round(Math.sqrt(m / mean) * 100) / 100]));
  const weight = weights || payWeight;
  // Rookie curve: what last year's draft class looks like in its first
  // season, by pick range. Picks who haven't played count as the bottom
  // grade, so the curve isn't only the rookies who made it onto the field.
  const rookieBy = ROOKIE_BUCKETS.map(() => []);
  for (const p of all) {
    const g = groupOf(p.pos);
    const y = p.draft?.year; const pick = p.draft?.pick;
    if (!N[g] || y !== season - 1 || !pick) continue;
    const v = vals[p.id];
    const b = ROOKIE_BUCKETS.findIndex((m) => pick <= m);
    if (b >= 0) rookieBy[b].push(v ? (v.grade ?? gradeOf(g, v.pct)) : 0);
  }
  const rookies = ROOKIE_BUCKETS.map((maxPick, i) => ({ maxPick, grade: q(rookieBy[i], 0.5), n: rookieBy[i].length }));
  // Depth norms come from this season's full rosters (free agents included,
  // on the team they played for): next season's rosters are short of
  // backups every offseason, which is what the depth chart should show.
  const seasonTeams = new Map();
  for (const p of [...contractsFile.players, ...contractsFile.pending_free_agents]) {
    const g = groupOf(p.pos);
    const v = vals[p.id];
    if (!N[g] || !v || !p.team || !(v.last_share > 0)) continue;
    const k = `${p.team}|${g}`;
    if (!seasonTeams.has(k)) seasonTeams.set(k, []);
    seasonTeams.get(k).push(v.grade ?? gradeOf(g, worthOf(v)));
  }
  const seasonBackups = {};
  for (const [k, grades] of seasonTeams) {
    const g = k.split('|')[1];
    grades.sort((a, b) => b - a);
    for (let i = 0; i < (BACKUPS_CARRIED[g] ?? 1); i++) if (grades[N[g] + i] != null) (seasonBackups[g] ||= []).push(grades[N[g] + i]);
  }
  const backups = Object.fromEntries(Object.entries(seasonBackups).map(([g, xs]) => [g, { p25: q(xs, 0.25), median: q(xs, 0.5), carried: BACKUPS_CARRIED[g] ?? 1 }]));
  return { starters_per_team: N, quantiles, starters, backups, weight, pay_weight: payWeight, rookies, starter_pay: medPay, calibrated: !!(counts || weights), ...(vacancy != null ? { vacancy_weight: vacancy } : {}) };
}

// Performance grades (0..1) for team needs: a player's percentile at his
// position on how he has played. Where there are stats (every position but
// the offensive line and specialists): production at his position (EPA,
// yards, pressures and sacks, tackles, coverage), mostly, plus his share of
// snaps. Offensive linemen have no public per-player stats, so they're
// graded on snaps and worth (comparables and their own recent contract).
// Last season counts twice as much as the one before, as everywhere.
const PERF_GROUPS = new Set(['QB', 'RB', 'WR', 'TE', 'ED', 'IDL', 'LB', 'CB', 'S']);
const PERF_BLEND = Number(process.env.PERF_BLEND ?? 0.85);
// On-field impact's share of the grade, per group, in proportion to how
// repeatable each measure is (split-half agreement; services/impact.js):
// offensive line (run blocking 0.45, pass protection 0.16), pass rush
// (0.45), coverage (0.21). IMPACT_W scales them all. Off by default: in
// the grade check (GRADE_CHECK=1 node src/scripts/calibrate-needs.js,
// 2021-25) no weight beat snaps, contract and production at predicting the
// snaps players got the next season by more than noise, and weights of 0.5
// and up made the grades worse (offensive tackles 0.54 -> 0.51 -> 0.38).
// Set IMPACT_W (e.g. 0.25) to turn it on.
const IMPACT_W = Number(process.env.IMPACT_W ?? 0);
const IMPACT_SHARE = { OT: 1, IOL: 1, ED: 0.8, IDL: 0.8, CB: 0.45, S: 0.45 };
const IMPACT_MIN = 300; // plays on the field before impact counts
// One impact number per player in group g (higher is better), or null.
function impactScore(e, g) {
  if (!e) return null;
  if (g === 'OT' || g === 'IOL') {
    const run = e.run.offN >= IMPACT_MIN ? e.run.off : null;
    const pass = e.passPro.offN >= IMPACT_MIN ? -e.passPro.off : null;
    if (run == null && pass == null) return null;
    return { run, pass };
  }
  if (g === 'ED' || g === 'IDL') return e.passPro.defN >= IMPACT_MIN ? { rush: e.passPro.def } : null;
  if (g === 'CB' || g === 'S') return e.passDef.defN >= IMPACT_MIN ? { cov: -e.passDef.def } : null;
  return null;
}
// Percentile within the group of each player's impact; the line's two
// measures combined by z-score, weighted by their reliability.
function impactPercentiles(list, g, impact, gsisById) {
  const scored = list.map((x) => ({ id: x.id, s: impactScore(impact?.get(gsisById?.get(String(x.id))), g) })).filter((x) => x.s);
  if (scored.length < 8) return new Map();
  const z = (key) => {
    const xs = scored.map((x) => x.s[key]).filter((v) => v != null);
    const m = xs.reduce((a, v) => a + v, 0) / (xs.length || 1);
    const sd = Math.sqrt(xs.reduce((a, v) => a + (v - m) ** 2, 0) / (xs.length || 1)) || 1;
    return (v) => (v == null ? null : (v - m) / sd);
  };
  const keys = Object.keys(scored[0].s);
  const zs = Object.fromEntries(keys.map((k) => [k, z(k)]));
  const REL = { run: 0.45, pass: 0.16, rush: 0.45, cov: 0.21 };
  const combined = scored.map((x) => {
    let num = 0; let den = 0;
    for (const k of keys) { const v = zs[k](x.s[k]); if (v != null) { num += REL[k] * v; den += REL[k]; } }
    return { id: x.id, v: num / den };
  }).sort((a, b) => a.v - b.v);
  return new Map(combined.map((x, i) => [x.id, combined.length > 1 ? i / (combined.length - 1) : 0.5]));
}

export function gradePlayers(vals, players, { impact = null, gsisById = null } = {}) {
  const groupOfId = new Map(players.map((p) => [String(p.id), groupOf(p.pos)]));
  const byGroup = {};
  for (const [id, v] of Object.entries(vals)) {
    const g = groupOfId.get(String(id));
    if (!g || !STARTERS[g]) continue;
    (byGroup[g] ||= []).push({ id, v });
  }
  for (const [g, list] of Object.entries(byGroup)) {
    // Worth percentile, for the offensive line.
    const worthRank = new Map([...list].sort((a, b) => worthOf(a.v) - worthOf(b.v)).map((x, i, arr) => [x.id, arr.length > 1 ? i / (arr.length - 1) : 0.5]));
    const imp = impact && IMPACT_W > 0 && IMPACT_SHARE[g] ? impactPercentiles(list, g, impact, gsisById) : new Map();
    const w = Math.min(1, IMPACT_W * (IMPACT_SHARE[g] || 0));
    for (const x of list) { if (imp.has(x.id)) x.v.impact = Math.round(imp.get(x.id) * 100) / 100; else delete x.v.impact; }
    // Performance, blended with worth (PERF_BLEND = performance's share).
    const score = (x) => {
      if (PERF_GROUPS.has(g)) {
        let perf = x.v.prod != null ? 0.75 * x.v.prod + 0.25 * x.v.role : 0.25 * x.v.role;
        if (imp.has(x.id)) perf = (1 - w) * perf + w * (0.75 * imp.get(x.id) + 0.25 * x.v.role);
        return PERF_BLEND * perf + (1 - PERF_BLEND) * worthRank.get(x.id);
      }
      const base = 0.5 * x.v.role + 0.5 * worthRank.get(x.id);
      return imp.has(x.id) ? (1 - w) * base + w * (0.5 * imp.get(x.id) + 0.5 * x.v.role) : base;
    };
    const ranked = [...list].sort((a, b) => score(a) - score(b));
    ranked.forEach((x, i) => {
      x.v.grade = Math.round((ranked.length > 1 ? i / (ranked.length - 1) : 0.5) * 1000) / 1000;
      x.v.grade_basis = PERF_GROUPS.has(g) ? (x.v.prod != null || imp.has(x.id) ? 'performance' : 'snaps') : imp.has(x.id) ? 'impact' : 'snaps-worth';
    });
  }
}

// Position group per player from his latest contract.
export function groupsByGsis(rows) {
  const m = new Map();
  for (const r of rows) if (r.gsis_id) { const g = groupOf(r.position); if (g) m.set(r.gsis_id, g); }
  return m;
}

// ---------------------------------------------------------------------------
let cache = { season: null, data: null, at: 0 };
export function invalidateValuations() { cache = { season: null, data: null, at: 0 }; }

export async function loadValuations(season = CURRENT_DRAFT_YEAR) {
  if (cache.season === season && cache.data && Date.now() - cache.at < 10 * 60_000) return cache.data;
  // The newer of the latest refresh snapshot and the committed file, so a
  // deploy with a rebuilt file isn't hidden by an older snapshot (and a
  // fresh weekly refresh isn't hidden by an older file).
  let snap = null;
  let file = null;
  try {
    const { rows } = await pool.query('SELECT data FROM valuation_snapshots WHERE season = $1 ORDER BY built_at DESC LIMIT 1', [season]);
    if (rows[0]) snap = rows[0].data;
  } catch (e) {
    if (e.code !== '42P01') console.warn('[valuations] snapshot read failed:', e.message);
  }
  try { file = JSON.parse(readFileSync(valuationsPath(season), 'utf8')); } catch { file = null; }
  const at = (d) => (d?.built_at ? Date.parse(d.built_at) : 0);
  const data = at(snap) >= at(file) ? snap || file : file;
  cache = { season, data, at: Date.now() };
  return data;
}

// Adds `valuation` to each player that has one, priced at the cap limit:
// apy (his market per year) and range (what the middle half of his
// comparables got, as shares of the cap, priced the same way).
export function withValuations(list, vals, capLimit) {
  if (!vals?.players || !capLimit) return list;
  const price = (pct) => Math.round((pct * capLimit) / 1e5) * 1e5;
  return list.map((p) => {
    const v = p.id != null && vals.players[p.id];
    if (!v) return p;
    return { ...p, valuation: { ...v, apy: price(v.pct), range: v.spread.map(price), comps: v.comps.map((c) => ({ ...c, now: price(c.pct) })) } };
  });
}

// What the valuations rest on, for the UI's "how this is calculated".
export const valuationMeta = (vals) => (vals ? {
  built_at: vals.built_at, window: vals.window, sources: vals.sources, version: vals.version,
  snap_seasons: vals.snap_seasons || null,
  league: vals.league || null,
  backtest: (vals.backtest || []).map(({ year, tested, median_error, within_25pct, all_deals }) => ({ year, tested, median_error, within_25pct, all_deals: all_deals || null })),
} : null);
