// Calibrates the team-needs model on what teams actually did.
//
// For each offseason, rebuild every roster as it stood before that offseason
// (each player's latest deal signed by the year before, with that season on
// it), value the players with only the data available then, and compute
// each team's needs (shared/teamNeeds.js, the same code the app runs). Then compare with where teams invested that offseason: their
// picks in rounds 1-2 and outside free agents signed at 3%+ of the cap.
//
// Fits starting spots per position and position weights on the training
// offseasons, reports the held-out one (never used in fitting) against a
// luck baseline (each team scored with another team's list) and the old
// ESPN-based list where one exists, and writes data/needs-calibration.json.
//
// Usage: node src/scripts/calibrate-needs.js   (about a minute; downloads nflverse data)
import { readFileSync, writeFileSync, existsSync } from 'fs';
import { fetchContractRows, teamIdFromOtc } from '../services/contracts.js';
import { buildValuations, calibrationPath, fetchMarketInputs, groupOf, leagueBenchmarks, STARTERS } from '../services/valuation.js';
import { rosterNeeds } from '../shared/teamNeeds.js';
import { fetchImpactPlays, impactAsOf, impactSeasonsFor } from '../services/impact.js';

const TRAIN = [2021, 2022, 2023, 2024, 2025];
const HOLDOUT = 2026;
const YEARS = [...TRAIN, HOLDOUT];
const CLIENT = { ED: 'EDGE', IDL: 'DT' };
const cg = (pos) => { const g = groupOf(pos); return g ? CLIENT[g] || g : null; };
const num = (v) => Math.round((Number(v) || 0) * 1e6);
const t0 = Date.now();

const rows = await fetchContractRows();
// Snap counts and stats from 2015 on (comparables for 2021 read back to 2017-2019).
const [a, b] = [await fetchMarketInputs(2021, { impact: false }), await fetchMarketInputs(2027, { impact: false })];
const inputs = { players: b.players, adv: b.adv, snaps: { ...a.snaps, ...b.snaps }, stats: { ...a.stats, ...b.stats } };

// On-field impact as of each offseason, from the seasons before it only.
// IMPACT_CACHE=<file> keeps the fits between runs (they take minutes).
if (process.env.IMPACT_W !== '0') {
  const cacheFile = process.env.IMPACT_CACHE;
  let cached = null;
  if (cacheFile && existsSync(cacheFile)) cached = JSON.parse(readFileSync(cacheFile, 'utf8'));
  if (!cached) {
    const need = [...new Set(YEARS.flatMap((S) => impactSeasonsFor(S)))].sort();
    const plays = await fetchImpactPlays(need);
    cached = {};
    for (const S of YEARS) { const m = impactAsOf(plays, S); cached[S] = m ? [...m] : null; console.log(`impact ${S}: ${m?.size ?? 0} players`); }
    if (cacheFile) writeFileSync(cacheFile, JSON.stringify(cached));
  }
  inputs.impact = Object.fromEntries(Object.entries(cached).map(([S, e]) => [S, e ? new Map(e) : null]));
}

function snapshot(S) {
  const latest = new Map();
  for (const r of rows) {
    if ((r.year_signed ?? 9999) > S - 1) continue;
    const h = (r.season_history || []).find((x) => Number(x?.year) === S);
    if (!h) continue;
    const k = String(r.otc_id ?? r.player);
    const prev = latest.get(k);
    if (!prev || r.year_signed > prev.r.year_signed) latest.set(k, { r, h });
  }
  const players = [];
  for (const { r, h } of latest.values()) {
    const team = teamIdFromOtc(h.team || r.team);
    if (!team) continue;
    const hist = (r.season_history || []).filter((x) => /^\d{4}$/.test(String(x?.year)));
    const paid = hist.filter((x) => Number(x.cash_paid) > 0);
    const lastYear = Math.max(...(paid.length ? paid : hist).map((x) => Number(x.year)));
    players.push({ id: r.otc_id, gsis: r.gsis_id, name: r.player, pos: r.position, team, signed: r.year_signed, apy: num(r.apy),
      draft: r.draft_year ? { year: r.draft_year, round: r.draft_round, pick: r.draft_overall } : null, lastYear, cap: { [S]: { cap: num(h.cap_number) } } });
  }
  // His free agents: deals whose last year was the season before.
  const pendLatest = new Map();
  for (const r of rows) {
    if ((r.year_signed ?? 9999) > S - 1) continue;
    const k = String(r.otc_id ?? r.player);
    const p = pendLatest.get(k);
    if (!p || r.year_signed > p.year_signed) pendLatest.set(k, r);
  }
  const pending = [];
  for (const r of pendLatest.values()) {
    if (latest.has(String(r.otc_id ?? r.player))) continue; // still under contract for S
    const hist = (r.season_history || []).filter((x) => /^\d{4}$/.test(String(x?.year)));
    const paid = hist.filter((x) => Number(x.cash_paid) > 0);
    const last = hist.length ? Math.max(...(paid.length ? paid : hist).map((x) => Number(x.year))) : null;
    if (last !== S - 1) continue;
    const h = hist.find((x) => Number(x.year) === S - 1);
    const team = teamIdFromOtc(h?.team || r.team);
    if (team) pending.push({ id: r.otc_id, gsis: r.gsis_id, name: r.player, pos: r.position, team, draft: r.draft_year ? { year: r.draft_year, round: r.draft_round, pick: r.draft_overall } : null });
  }
  const file = { players, pending_free_agents: pending };
  const vals = buildValuations(rows, inputs, file, { season: S });
  const teams = [...new Set(players.map((p) => p.team))];
  const states = teams.map((t) => ({
    team: t, season: S, tagEstimates: {},
    players: players.filter((p) => p.team === t).map((p) => {
      const v = vals.players[p.id];
      return { ...p, valuation: v ? { pct: v.pct, contract_pct: v.contract_pct, last_share: v.last_share, grade: v.grade, grade_basis: v.grade_basis } : undefined };
    }),
    pending: pending.filter((p) => p.team === t).map((p) => ({ ...p, valuation: vals.players[p.id] ? { last_share: vals.players[p.id].last_share, pct: vals.players[p.id].pct, grade: vals.players[p.id].grade } : undefined })),
  }));
  // Where teams invested that offseason.
  const picks = rows.filter((r) => r.draft_year === S && r.year_signed === S && r.draft_overall && r.draft_overall <= 64)
    .map((r) => ({ team: teamIdFromOtc(r.draft_team || r.team), g: cg(r.position), kind: 'pick' })).filter((x) => x.team && x.g);
  const priorTeam = new Map();
  for (const r of rows) {
    if ((r.year_signed ?? 0) >= S) continue;
    const k = String(r.otc_id);
    const p = priorTeam.get(k);
    if (!p || r.year_signed > p.y) priorTeam.set(k, { y: r.year_signed, team: teamIdFromOtc(r.team) });
  }
  const signings = rows.filter((r) => r.year_signed === S && r.draft_year !== S && r.apy_cap_pct >= 0.03)
    .map((r) => ({ team: teamIdFromOtc(r.team), g: cg(r.position), from: priorTeam.get(String(r.otc_id))?.team, kind: 'sign' }))
    .filter((x) => x.team && x.g && x.from && x.from !== x.team);
  return { S, file, vals, states, events: [...picks, ...signings] };
}

const snaps = {};
for (const S of YEARS) { snaps[S] = snapshot(S); console.log(`snapshot ${S}: ${snaps[S].states.length} teams, ${snaps[S].events.length} events`); }

// GRADE_CHECK=1: how well each group's grades before a season predict the
// snaps players actually got that season (coaches see the film), as a rank
// correlation, for players graded both years. Then exits.
if (process.env.GRADE_CHECK) {
  const rank = (xs) => { const o = xs.map((v, i) => [v, i]).sort((a, b) => a[0] - b[0]); const r = new Array(xs.length); o.forEach(([, i], k) => { r[i] = k; }); return r; };
  const spear = (a, b) => { const ra = rank(a); const rb = rank(b); const n = a.length; const m = (n - 1) / 2; let c = 0, va = 0, vb = 0; for (let i = 0; i < n; i++) { c += (ra[i] - m) * (rb[i] - m); va += (ra[i] - m) ** 2; vb += (rb[i] - m) ** 2; } return c / Math.sqrt(va * vb); };
  const out = {};
  for (const S of YEARS.slice(0, -1)) {
    const now = snaps[S].vals.players; const next = snaps[S + 1]?.vals.players;
    if (!next) continue;
    const grp = new Map([...snaps[S].file.players, ...snaps[S].file.pending_free_agents].map((p) => [String(p.id), groupOf(p.pos)]));
    for (const [id, v] of Object.entries(now)) {
      const g = grp.get(String(id)); const n = next[id];
      if (!g || !n || v.grade == null || n.last_share == null || v.role < 0.15) continue;
      (out[g] ||= []).push([v.grade, n.last_share, v.impact != null]);
    }
  }
  for (const [g, xs] of Object.entries(out).sort()) {
    const withImp = xs.filter((x) => x[2]);
    console.log(`grade check ${g}: n ${xs.length} rho ${spear(xs.map((x) => x[0]), xs.map((x) => x[1])).toFixed(3)} | with impact n ${withImp.length}${withImp.length > 20 ? ` rho ${spear(withImp.map((x) => x[0]), withImp.map((x) => x[1])).toFixed(3)}` : ''}`);
  }
  process.exit(0);
}

const leagueCache = new Map();
function needsFor(S, counts, weights, vacancy = 0) {
  const ck = `${S}|${JSON.stringify(counts)}`;
  if (!leagueCache.has(ck)) leagueCache.set(ck, leagueBenchmarks(snaps[S].vals.players, snaps[S].file, S, { counts }));
  const league = { ...leagueCache.get(ck), ...(weights ? { weight: weights } : {}), vacancy_weight: vacancy };
  return Object.fromEntries(snaps[S].states.map((st) => [st.team, rosterNeeds({ ...st, valuationMeta: { league } }).map((n) => n.pos)]));
}
function hits(needsBy, events, k) {
  let h = 0, n = 0;
  for (const e of events) { const l = needsBy[e.team]; if (!l) continue; n++; if (l.slice(0, k).includes(e.g)) h++; }
  return { h, n };
}
// Penalty strength for a position's share of top-3 calls drifting from its
// share of what teams actually acquired (keeps any one position from being
// named for most teams just because it's acquired often).
const BALANCE = Number(process.env.BALANCE ?? 1);
function evaluate(years, counts, weights, vacancy = 0) {
  let h3 = 0, h5 = 0, n = 0;
  const calls = {}; const acq = {}; let nc = 0; let na = 0;
  for (const S of years) {
    const nb = needsFor(S, counts, weights, vacancy);
    const a3 = hits(nb, snaps[S].events, 3); const a5 = hits(nb, snaps[S].events, 5);
    h3 += a3.h; h5 += a5.h; n += a3.n;
    for (const l of Object.values(nb)) for (const g of l.slice(0, 3)) { calls[g] = (calls[g] || 0) + 1; nc++; }
    for (const e of snaps[S].events) { acq[e.g] = (acq[e.g] || 0) + 1; na++; }
  }
  const gs = new Set([...Object.keys(calls), ...Object.keys(acq)]);
  const drift = [...gs].reduce((a, g) => a + Math.abs((calls[g] || 0) / nc - (acq[g] || 0) / na), 0);
  return { top3: h3 / n, top5: h5 / n, n, drift, score: (h3 + h5) / (2 * n) - BALANCE * drift, calls };
}
function luck(years, counts, weights, vacancy = 0) {
  let tot = 0, runs = 0;
  for (const S of years) {
    const nb = needsFor(S, counts, weights, vacancy);
    const ts = Object.keys(nb);
    for (let s = 1; s < ts.length; s += 3) {
      const rot = Object.fromEntries(ts.map((t, i) => [t, nb[ts[(i + s) % ts.length]]]));
      const a3 = hits(rot, snaps[S].events, 3);
      tot += a3.h / a3.n; runs++;
    }
  }
  return tot / runs;
}

// Starting-spot candidates: the defaults, and counts from snap data.
const COUNTS = {
  default: STARTERS,
  snaps: { QB: 1, RB: 1, WR: 3, TE: 2, OT: 2, IOL: 3, ED: 3, IDL: 2, LB: 2, CB: 3, S: 2 },
  rotation: { QB: 1, RB: 1, WR: 3, TE: 2, OT: 2, IOL: 3, ED: 3, IDL: 3, LB: 2, CB: 3, S: 3 },
};
const GROUPS = Object.keys(STARTERS);
// Weights stay within 0.7-1.5: behavior tunes the needs, roster weakness drives them.
const GRID = [0.7, 0.85, 1, 1.15, 1.3, 1.5];
const VAC_GRID = [0, 0.25, 0.5, 0.75, 1, 1.5];
// Product rule: a QB hole is never ranked below average. Teams acquire QBs
// rarely even when they need one, so behavior alone would bury it.
const GRID_FOR = { QB: [1, 1.15, 1.3, 1.5] };
const keyW = (w) => Object.fromEntries(GROUPS.map((g) => [g, w[g]]));

let best = null;
for (const [name, counts] of Object.entries(COUNTS)) {
  // Start from flat weights; coordinate search, three passes.
  let w = Object.fromEntries(GROUPS.map((g) => [g, 1]));
  let vac = 0;
  let cur = evaluate(TRAIN, counts, w, vac).score;
  for (let pass = 0; pass < 3; pass++) {
    for (const v of VAC_GRID) { const s = evaluate(TRAIN, counts, w, v).score; if (s > cur + 1e-9) { cur = s; vac = v; } }
    for (const g of GROUPS) {
      let bestV = w[g];
      for (const v of GRID_FOR[g] || GRID) {
        const s = evaluate(TRAIN, counts, { ...w, [g]: v }, vac).score;
        if (s > cur + 1e-9) { cur = s; bestV = v; }
      }
      w = { ...w, [g]: bestV };
    }
  }
  const train = evaluate(TRAIN, counts, w, vac);
  const noVac = evaluate(TRAIN, counts, w, 0);
  console.log(`counts=${name}: train top-3 ${(train.top3 * 100).toFixed(1)}% top-5 ${(train.top5 * 100).toFixed(1)}% (without vacated snaps: ${(noVac.top3 * 100).toFixed(1)}%) | vacancy ${vac} | weights ${JSON.stringify(keyW(w))}`);
  if (!best || train.score > best.train.score) best = { name, counts, weights: keyW(w), vacancy: vac, train };
}

const pct = (x) => `${(x * 100).toFixed(1)}%`;
const payDefault = evaluate([HOLDOUT], STARTERS, null);
const fitted = evaluate([HOLDOUT], best.counts, best.weights, best.vacancy);
const fittedNoVac = evaluate([HOLDOUT], best.counts, best.weights, 0);
const report = {
  holdout: HOLDOUT,
  events: fitted.n,
  previous_model: { top3: payDefault.top3, top5: payDefault.top5, luck_top3: luck([HOLDOUT], STARTERS, null) },
  calibrated: { top3: fitted.top3, top5: fitted.top5, luck_top3: luck([HOLDOUT], best.counts, best.weights, best.vacancy) },
  calibrated_without_vacated_snaps: { top3: fittedNoVac.top3, top5: fittedNoVac.top5 },
};
const oldPath = new URL('../data/team-needs-2026.json', import.meta.url);
if (existsSync(oldPath)) {
  const old = Object.fromEntries(JSON.parse(readFileSync(oldPath, 'utf8')).map((t) => [t.teamId, t.needs.map((n) => n.position)]));
  report.espn_list = { top3: hits(old, snaps[HOLDOUT].events, 3).h / fitted.n, top5: hits(old, snaps[HOLDOUT].events, 5).h / fitted.n };
}
console.log(`\nHeld-out ${HOLDOUT} (${fitted.n} events):`);
console.log(`  calibrated:       top-3 ${pct(report.calibrated.top3)}  top-5 ${pct(report.calibrated.top5)}  (luck top-3 ${pct(report.calibrated.luck_top3)}) | balance ${BALANCE} | top-3 calls ${JSON.stringify(fitted.calls)}`);
console.log(`  without vacated:  top-3 ${pct(report.calibrated_without_vacated_snaps.top3)}  top-5 ${pct(report.calibrated_without_vacated_snaps.top5)}`);
console.log(`  pay-weighted:     top-3 ${pct(report.previous_model.top3)}  top-5 ${pct(report.previous_model.top5)}  (luck top-3 ${pct(report.previous_model.luck_top3)})`);
if (report.espn_list) console.log(`  old ESPN list:    top-3 ${pct(report.espn_list.top3)}  top-5 ${pct(report.espn_list.top5)}`);

writeFileSync(calibrationPath, JSON.stringify({
  built_at: new Date().toISOString(),
  method: 'Starting spots and position weights fit to where teams invested (picks in rounds 1-2, outside signings at 3%+ of the cap)',
  trained_on: TRAIN,
  starters_per_team: best.counts,
  counts_name: best.name,
  balance: BALANCE,
  weight: best.weights,
  vacancy_weight: best.vacancy,
  train: best.train,
  holdout: report,
}, null, 2));
console.log(`\nwrote ${calibrationPath} (${Math.round((Date.now() - t0) / 1000)}s)`);
process.exit(0);
