// On-field impact from play-by-play participation (nflverse): every play
// lists the 22 players on the field, so a player's effect can be estimated
// from what happens when he's out there, adjusting for who he plays with and
// against. The one free way to grade offensive linemen and coverage players
// on how they actually play.
//
// Three ridge regressions over every play of the pooled seasons (regular
// season, win probability 5-95% so garbage time doesn't count), one
// coefficient per player per side:
//   passPro  dropbacks with pressure charted, y = pressured (0/1).
//            Offense: lower is better (linemen who keep the QB clean);
//            defense: higher is better (pass rush).
//   run      designed runs, y = EPA. Offense: higher is better.
//   passDef  dropbacks, y = EPA. Defense: lower is better (coverage).
// Time to throw, bucketed, is a control on dropbacks: pressure comes with
// holding the ball, which is the QB's call as much as the line's.
//
// One season is mostly noise. Pooling three at heavy shrinkage (λ = 3000
// plays) gives these split-half agreements (games split in two, each half
// fit separately, 2023-25): OL run 0.45, pass rush 0.45, coverage 0.21,
// OL pass protection 0.16. Grades lean on each in proportion when it's on
// (IMPACT_W, services/valuation.js); it's off by default, because it didn't
// predict next-season snaps better than the grades without it.
//
// Sources: pbp_participation_{season}.parquet (players on field, pressure,
// time to throw), play_by_play_{season}.parquet (EPA, play type, wp).
const NFLVERSE = 'https://github.com/nflverse/nflverse-data/releases/download';
export const IMPACT_LAMBDA = Number(process.env.IMPACT_LAMBDA ?? 3000);
export const IMPACT_SEASONS = 3; // seasons pooled, ending the season before the offseason

const toNum = (o) => { for (const k of Object.keys(o)) if (typeof o[k] === 'bigint') o[k] = Number(o[k]); return o; };
async function readParquet(url, columns) {
  const { parquetReadObjects } = await import('hyparquet');
  let res;
  for (let attempt = 0; attempt < 4; attempt++) {
    res = await fetch(url, { redirect: 'follow' });
    if (res.ok || res.status < 500) break;
    await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
  }
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return (await parquetReadObjects({ file: await res.arrayBuffer(), columns })).map(toNum);
}

// gsis id <-> small integer, shared by every season read in this process.
const ids = new Map();
const names = [];
const intern = (g) => { let i = ids.get(g); if (i == null) { i = names.length; ids.set(g, i); names.push(g); } return i; };

const TTT = (t) => (t == null ? 0 : t < 2.3 ? 1 : t < 2.8 ? 2 : t < 3.4 ? 3 : 4);

// One season's plays, compact: { off, def } as Int32Arrays of player
// numbers, dropback, epa, pressure (null where not charted), ttt bucket.
// null if the season isn't published.
export async function fetchSeasonPlays(season) {
  let part;
  try {
    part = await readParquet(`${NFLVERSE}/pbp_participation/pbp_participation_${season}.parquet`,
      ['nflverse_game_id', 'play_id', 'offense_players', 'defense_players', 'was_pressure', 'time_to_throw']);
  } catch (e) {
    if (/HTTP 404/.test(e.message)) return null;
    throw e;
  }
  const byKey = new Map();
  for (const r of part) byKey.set(`${r.nflverse_game_id}|${r.play_id}`, r);
  part = null;
  const pbp = await readParquet(`${NFLVERSE}/pbp/play_by_play_${season}.parquet`,
    ['game_id', 'play_id', 'season_type', 'play_type', 'epa', 'qb_dropback', 'qb_spike', 'qb_kneel', 'rush', 'wp', 'sack']);
  const plays = [];
  for (const p of pbp) {
    if (p.season_type !== 'REG' || p.epa == null || !(p.wp >= 0.05 && p.wp <= 0.95) || p.qb_spike || p.qb_kneel) continue;
    const r = byKey.get(`${p.game_id}|${p.play_id}`);
    if (!r) continue;
    const off = String(r.offense_players || '').split(';').filter(Boolean);
    const def = String(r.defense_players || '').split(';').filter(Boolean);
    if (off.length < 9 || def.length < 9) continue;
    const dropback = p.qb_dropback === 1;
    if (!dropback && !(p.rush === 1 && p.play_type === 'run')) continue;
    const charted = r.was_pressure != null;
    plays.push({
      off: Int32Array.from(off, intern), def: Int32Array.from(def, intern), dropback, epa: p.epa,
      pressure: p.sack === 1 ? 1 : charted ? (r.was_pressure === true || r.was_pressure === 1 ? 1 : 0) : null,
      ttt: charted ? TTT(Number(r.time_to_throw) || null) : 0,
    });
  }
  return plays;
}

// Ridge regression y ~ sum of column effects, by conjugate gradients on
// (XᵀX + λI)β = Xᵀ(y - ȳ). Columns: 2·player (offense), 2·player+1
// (defense), then the time-to-throw buckets on dropbacks.
function ridge(plays, yOf, lambda, withTtt) {
  const base = names.length * 2;
  const rowStart = new Int32Array(plays.length + 1);
  for (let i = 0; i < plays.length; i++) rowStart[i + 1] = rowStart[i] + plays[i].off.length + plays[i].def.length + (withTtt ? 1 : 0);
  const X = new Int32Array(rowStart[plays.length]);
  const y = new Float64Array(plays.length);
  let mean = 0;
  plays.forEach((p, i) => {
    let k = rowStart[i];
    for (const o of p.off) X[k++] = 2 * o;
    for (const d of p.def) X[k++] = 2 * d + 1;
    if (withTtt) X[k++] = base + p.ttt;
    y[i] = yOf(p); mean += y[i];
  });
  mean /= plays.length;
  for (let i = 0; i < y.length; i++) y[i] -= mean;
  const n = base + 5;
  const count = new Float64Array(n);
  for (let k = 0; k < X.length; k++) count[X[k]]++;
  const xb = new Float64Array(plays.length);
  const A = (b, out) => { // out = (XᵀX + λI) b
    for (let i = 0; i < plays.length; i++) { let s = 0; for (let k = rowStart[i]; k < rowStart[i + 1]; k++) s += b[X[k]]; xb[i] = s; }
    out.fill(0);
    for (let i = 0; i < plays.length; i++) { const v = xb[i]; for (let k = rowStart[i]; k < rowStart[i + 1]; k++) out[X[k]] += v; }
    for (let j = 0; j < n; j++) out[j] += lambda * b[j];
  };
  const r = new Float64Array(n);
  for (let i = 0; i < plays.length; i++) for (let k = rowStart[i]; k < rowStart[i + 1]; k++) r[X[k]] += y[i];
  const beta = new Float64Array(n);
  const p = Float64Array.from(r);
  const Ap = new Float64Array(n);
  let rs = r.reduce((a, v) => a + v * v, 0);
  for (let it = 0; it < 300 && rs > 1e-12; it++) {
    A(p, Ap);
    let pAp = 0; for (let j = 0; j < n; j++) pAp += p[j] * Ap[j];
    const alpha = rs / pAp;
    let next = 0;
    for (let j = 0; j < n; j++) { beta[j] += alpha * p[j]; r[j] -= alpha * Ap[j]; next += r[j] * r[j]; }
    for (let j = 0; j < n; j++) p[j] = r[j] + (next / rs) * p[j];
    rs = next;
  }
  return { beta, count };
}

// Impact per player over the pooled plays: Map gsis → { passPro, run,
// passDef } each { off, def, offN, defN } (coefficient and plays per side).
export function pooledImpact(plays, lambda = IMPACT_LAMBDA) {
  const drops = plays.filter((p) => p.dropback);
  const charted = drops.filter((p) => p.pressure != null);
  const runs = plays.filter((p) => !p.dropback);
  const fits = {
    passPro: ridge(charted, (p) => p.pressure, lambda, true),
    run: ridge(runs, (p) => p.epa, lambda, false),
    passDef: ridge(drops, (p) => p.epa, lambda, true),
  };
  const out = new Map();
  const seen = new Set();
  for (const p of plays) { for (const o of p.off) seen.add(o); for (const d of p.def) seen.add(d); }
  for (const i of seen) {
    const e = {};
    for (const [k, f] of Object.entries(fits)) {
      e[k] = { off: f.beta[2 * i] ?? 0, def: f.beta[2 * i + 1] ?? 0, offN: f.count[2 * i] ?? 0, defN: f.count[2 * i + 1] ?? 0 };
    }
    out.set(names[i], e);
  }
  return out;
}

// Plays per season for the seasons asked for (unpublished ones skipped).
export async function fetchImpactPlays(seasons) {
  const out = {};
  for (const s of seasons) {
    try {
      const plays = await fetchSeasonPlays(s);
      if (plays?.length) out[s] = plays;
    } catch (e) {
      console.warn(`[impact] ${s} participation unavailable: ${e.message}`);
    }
  }
  return out;
}

// The seasons an offseason's impact pools: the latest IMPACT_SEASONS
// published before it (participation for the season just played can lag).
export const impactSeasonsFor = (season, published) => {
  const out = [];
  for (let s = season - 1; s >= season - IMPACT_SEASONS - 2 && out.length < IMPACT_SEASONS; s--) if (!published || published.includes(s)) out.push(s);
  return out;
};

// Impact as of an offseason, pooled over impactSeasonsFor.
export function impactAsOf(playsBySeason, season, lambda = IMPACT_LAMBDA) {
  const have = Object.keys(playsBySeason || {}).map(Number);
  const plays = [];
  for (const s of impactSeasonsFor(season, have)) plays.push(...playsBySeason[s]);
  return plays.length ? pooledImpact(plays, lambda) : null;
}
