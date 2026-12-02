// Team needs from the live offseason roster, measured against the league.
//
// Every player gets a grade (0..1): his market value (from comparable
// contracts, snaps and production; server/src/services/valuation.js) as a
// percentile among everyone at his position. Rookies drafted in this
// offseason are graded by what last year's picks at that range looked like
// as rookies. Each position's starters are its best-graded players under
// contract next season, and each is compared with the league's median
// starter at the position (the grades of every team's snap leaders).
//
// A position's need: how far its starters fall short of that median (an
// empty spot counts as fully short), plus a little for starters whose deals
// end after next season and for no capable backup, weighted by what teams
// pay starters at the position. Every need carries its slots and a
// plain-English reason. Because it reads the offseason state, needs move
// with every signing, release, trade and draft pick.
//
// Without league data (an old cached cap response) it falls back to the
// earlier pay-and-draft-round estimate, labeled as such.
// Shared by the app (client/src/lib/teamNeeds.js re-exports this file) and
// the server (CPU teams' needs in the draft, calibration). No dependencies,
// so both can load it.

// OverTheCap position codes -> GM Desk positions.
const OTC_POS = {
  LT: 'OT', RT: 'OT', T: 'OT', OT: 'OT',
  LG: 'IOL', RG: 'IOL', G: 'IOL', C: 'IOL', OL: 'IOL',
  IDL: 'DT', DT: 'DT', NT: 'DT', DL: 'DT',
  ED: 'EDGE', EDGE: 'EDGE', DE: 'EDGE', OLB: 'EDGE',
  ILB: 'LB', LB: 'LB',
  FS: 'S', SS: 'S', SAF: 'S', S: 'S',
  FB: 'RB', RB: 'RB', HB: 'RB',
  QB: 'QB', WR: 'WR', TE: 'TE', CB: 'CB',
  K: 'K', P: 'P', LS: 'LS',
};
const capPos = (p) => OTC_POS[String(p || '').toUpperCase()] || String(p || '').toUpperCase();

export const STARTERS = { QB: 1, RB: 1, WR: 3, TE: 1, OT: 2, IOL: 3, EDGE: 2, DT: 2, LB: 2, CB: 3, S: 2 };
const LEAGUE_KEY = { EDGE: 'ED', DT: 'IDL' };
const lk = (g) => LEAGUE_KEY[g] || g;
const NAMES = { QB: 'QB', RB: 'RB', WR: 'WR', TE: 'TE', OT: 'tackle', IOL: 'interior lineman', EDGE: 'edge rusher', DT: 'interior D-lineman', LB: 'linebacker', CB: 'corner', S: 'safety' };
// What a performance grade measures, per position.
const PERF_WHAT = { QB: 'EPA per play and snaps', RB: 'yards, EPA and snaps', WR: 'receiving EPA and snaps', TE: 'receiving EPA and snaps', EDGE: 'pressures, sacks and snaps', DT: 'pressures, sacks, run stops and snaps', LB: 'tackles, impact plays and snaps', CB: 'coverage, plays on the ball and snaps', S: 'coverage, plays on the ball, tackles and snaps' };
// What to call each starting spot in a reason ("a typical No. 2 tackle").
const SLOT_NAME = { 1: ['starter'], 2: ['No. 1 starter', 'No. 2 starter'], 3: ['No. 1 starter', 'No. 2 starter', 'No. 3 starter'] };
const PLURAL = { QB: 'QBs', RB: 'RBs', WR: 'WRs', TE: 'TEs', OT: 'tackles', IOL: 'interior linemen', EDGE: 'edge rushers', DT: 'interior D-linemen', LB: 'linebackers', CB: 'corners', S: 'safeties' };
const EXPIRING = 0.15; // an expiring starter, scaled by how far below the median starter he is
const EXPIRING_GOOD = 0.02; // even a good starter's expiring deal is something to handle
const THIN = 0.05; // weight for no capable backup

export function gradeFromPct(league, g, pct) {
  const q = league?.quantiles?.[lk(g)];
  if (!q || pct == null) return null;
  let i = 0;
  while (i < 20 && q[i + 1] <= pct) i++;
  const lo = q[i]; const hi = q[Math.min(20, i + 1)];
  const frac = hi > lo ? Math.min(1, Math.max(0, (pct - lo) / (hi - lo))) : 0;
  return Math.min(1, (i + frac) / 20);
}

const rookieGrade = (league, pick) => {
  const r = (league?.rookies || []).find((b) => pick <= b.maxPick);
  return r?.grade ?? 0.05;
};

// Grade and its basis, for one player in group g. Last year's rookies get
// the better of their market grade (one partial season) and their draft slot.
// A young player whose grade would rest on a handful of snaps: entering
// his second or third season with under this many full games of snaps on
// record. He's graded on his draft slot (or his play, if better) and
// called developing rather than judged as a backup.
export const DEVELOPING_GAMES = 5;
const ROUND_WORD = ['', 'first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh'];
export const roundWord = (r) => ROUND_WORD[r] || null;

export function playerGrade(p, g, league, season) {
  if (p.rookie && p.pick) return { grade: rookieGrade(league, p.pick), basis: 'rookie' };
  // Performance grade from the server (production and snaps; the offensive
  // line on snaps and worth). Older data without one: market worth.
  const v = p.valuation;
  const pct = v?.pct != null ? (v.contract_pct != null ? (v.pct + v.contract_pct) / 2 : v.pct) : null;
  const market = v?.grade != null ? v.grade : pct != null ? gradeFromPct(league, g, pct) : null;
  const marketBasis = v?.grade != null ? (v.grade_basis || 'performance') : 'market';
  const exp = p.draft?.year ? season - p.draft.year : null;
  const played = (v?.last_share || 0) * (v?.last_games || 0) + (v?.prior_share || 0) * (v?.prior_games || 0);
  if (exp != null && exp >= 1 && exp <= 2 && played < DEVELOPING_GAMES) {
    const slot = rookieGrade(league, p.draft.pick || 260);
    return {
      grade: Math.max(market ?? 0, slot), basis: 'developing', developing: true,
      pick: p.draft.pick || null, round: p.draft.round || null, draftYear: p.draft.year, played,
    };
  }
  const lastClass = p.draft?.year === season - 1 && p.draft?.pick;
  if (lastClass) {
    const slot = rookieGrade(league, p.draft.pick);
    if (market == null || slot > market) return { grade: slot, basis: 'second-year', pick: p.draft.pick };
  }
  if (market != null) return { grade: market, basis: marketBasis };
  // Under contract with no recent snaps on record.
  return { grade: 0.05, basis: 'none' };
}

const ordinal = (n) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th'}`;
const pctile = (x) => `${ordinal(Math.round(x * 100))} percentile`;

// state: offseason state. scouting: the server's needs list (fallback only).
export function rosterNeeds(state, scouting = []) {
  if (!state) return [];
  const league = state.valuationMeta?.league;
  if (!league?.quantiles || !league?.starters) return legacyNeeds(state, scouting);
  const { season } = state;
  const byGroup = new Map(Object.keys(STARTERS).map((g) => [g, []]));
  for (const p of state.players) {
    if (!p.cap?.[season]) continue;
    const g = capPos(p.pos);
    if (!byGroup.has(g)) continue;
    const { grade, basis } = playerGrade(p, g, league, season);
    byGroup.get(g).push({ p, grade: grade ?? 0.05, basis });
  }
  // Snaps walking out the door: last season's snap share of his unsigned
  // free agents at each position (counted below only for those who would
  // start on this roster, so a backup who filled in doesn't count).
  const vacated = new Map();
  for (const fa of state.pending || []) {
    const g = capPos(fa.pos);
    const share = fa.valuation?.last_share;
    if (!byGroup.has(g) || !share) continue;
    const grade = fa.valuation?.grade ?? (fa.valuation?.pct != null ? gradeFromPct(league, g, fa.valuation.pct) ?? 0 : 0);
    vacated.set(g, [...(vacated.get(g) || []), { name: fa.name, share, grade }]);
  }
  const vacWeight = league.vacancy_weight ?? 0;
  const out = [];
  for (const [g, list] of byGroup) {
    // Starting spots per position: calibrated on what teams play, when the
    // league data carries them.
    const n = league.starters_per_team?.[lk(g)] ?? STARTERS[g];
    const bench = league.starters[lk(g)]?.median ?? 0.8;
    const p25 = league.starters[lk(g)]?.p25 ?? 0.6;
    const weight = league.weight?.[lk(g)] ?? 1;
    list.sort((a, b) => b.grade - a.grade);
    const top = list.slice(0, n);
    const backup = list[n];
    // Each spot against the league's typical player in that spot (best vs
    // best, third vs third); the overall median where slots aren't known.
    const slotBench = (i) => league.starters[lk(g)]?.slots?.[i] ?? bench;
    const gaps = Array.from({ length: n }, (_, i) => (top[i] ? Math.max(0, slotBench(i) - top[i].grade) / slotBench(i) : 1));
    const gap = gaps.reduce((a, b) => a + b, 0) / n;
    const expiring = top.filter((x) => x.p.lastYear === season);
    const thin = !backup || backup.grade < p25 * 0.6;
    // An expiring deal matters as much as the starter falls short: a good
    // starter whose deal ends is an extension to sign, not a hole.
    const expiringGap = expiring.reduce((a, x) => a + EXPIRING_GOOD + EXPIRING * Math.max(0, 1 - x.grade / bench), 0) / n;
    const nth = top.length >= n ? top[n - 1].grade : 0;
    const leaving = (vacated.get(g) || []).filter((x) => x.grade > nth);
    const vac = Math.min(1, leaving.reduce((a, x) => a + x.share, 0) / n);
    const raw = gap + expiringGap + (thin ? THIN : 0) + vacWeight * vac;
    // Ranked on the full score; the bar caps at a clear hole.
    const score = raw * weight;
    const filled = top.reduce((a, x, i) => a + Math.min(1, x.grade / slotBench(i)), 0) / n;

    // The reason: the emptiest or weakest spot first.
    const missing = n - top.length;
    // The spot furthest below its slot's typical player.
    const short = (x, i) => slotBench(i) - x.grade;
    let wi = -1;
    top.forEach((x, i) => { if (wi < 0 || short(x, i) > short(top[wi], wi)) wi = i; });
    const weakest = wi >= 0 ? top[wi] : null;
    const weakBench = wi >= 0 ? slotBench(wi) : bench;
    let note;
    if (missing) note = `${missing === n ? 'No' : `${top.length} of ${n}`} ${n > 1 ? PLURAL[g] : NAMES[g]} under contract for ${season}`;
    else if (weakest && weakest.grade < weakBench - 0.05) {
      note = weakest.basis === 'rookie'
        ? `${weakest.p.name} is a rookie (pick ${weakest.p.pick}); picks there play like a ${pctile(weakest.grade)} ${NAMES[g]} in year one`
        : weakest.basis === 'second-year'
          ? `${weakest.p.name} is in year two (pick ${weakest.p.draft.pick}); graded on his draft slot, ${pctile(weakest.grade)}`
        : weakest.basis === 'none'
          ? `${weakest.p.name} has no recent snaps on record`
          : weakest.basis === 'performance'
            ? `${weakest.p.name}'s play ranks ${pctile(weakest.grade)} among ${PLURAL[g]} (${PERF_WHAT[g]}); a typical ${SLOT_NAME[n]?.[wi] || 'starter'} is ${ordinal(Math.round(weakBench * 100))}`
            : weakest.basis === 'snaps-worth'
              ? `${weakest.p.name} ranks ${pctile(weakest.grade)} among ${PLURAL[g]} on snaps and contract (no public line stats); a typical ${SLOT_NAME[n]?.[wi] || 'starter'} is ${ordinal(Math.round(weakBench * 100))}`
              : `${weakest.p.name} grades ${pctile(weakest.grade)} at ${NAMES[g]}; a typical ${SLOT_NAME[n]?.[wi] || 'starter'} is ${ordinal(Math.round(weakBench * 100))}`;
    } else if (expiring.length) note = `Set; ${expiring.map((x) => x.p.name).join(' and ')} ${expiring.length > 1 ? 'are' : 'is'} signed through ${season}, an extension to plan`;
    else if (thin) note = 'Starters are set; no capable backup';
    else note = 'Starters at or above the league’s median starter';

    out.push({
      pos: g, score: Math.round(score * 100) / 100, filled, have: top.length, of: n, note,
      starters: top.map((x) => x.p.name),
      slots: top.map((x, i) => ({ name: x.p.name, grade: Math.round(x.grade * 100) / 100, bench: Math.round(slotBench(i) * 100) / 100, basis: x.basis, lastYear: x.p.lastYear ?? null, role: x.p.valuation?.last_share ?? null, pick: x.p.pick ?? null })),
      backup: backup ? { name: backup.p.name, grade: Math.round(backup.grade * 100) / 100 } : null,
      leaving: leaving.filter((x) => x.share >= 0.25).map((x) => x.name),
      bench, weight, basis: 'league',
    });
  }
  return out.sort((a, b) => b.score - a.score);
}

// Never list a position the GM marked "not a need".
export const needNames = (needs, n = 5) => needs.filter((x) => !x.dismissed).slice(0, n).map((x) => x.pos);

// The GM's order over the data's: positions he ranked come first, in his
// order; the rest follow in the data's order; positions he marked "not a
// need" go last, flagged. Each keeps its data (score, note, slots).
export function applyNeedsOrder(needs, order) {
  if (!order?.top?.length && !order?.off?.length) return needs;
  const by = new Map(needs.map((n) => [n.pos, n]));
  const off = new Set(order.off || []);
  const top = (order.top || []).filter((p) => by.has(p) && !off.has(p));
  const seen = new Set(top);
  return [
    ...top.map((p) => ({ ...by.get(p), custom: true })),
    ...needs.filter((n) => !seen.has(n.pos) && !off.has(n.pos)),
    ...needs.filter((n) => off.has(n.pos)).map((n) => ({ ...n, dismissed: true, custom: true })),
  ];
}

// ---------------------------------------------------------------------------
// Fallback without league data: pay against a solid starter's pay (about 45%
// of the franchise tag), rookie deals by round, discounted past 30.
const TAG_KEY = { QB: 'QB', RB: 'RB', WR: 'WR', TE: 'TE', OT: 'OL', IOL: 'OL', EDGE: 'DE', DT: 'DT', LB: 'LB', CB: 'CB', S: 'S' };
const ROOKIE_Q = [0, 0.8, 0.6, 0.45, 0.3, 0.2, 0.15, 0.1];
function legacyQuality(p, group, season, tags) {
  const tag = tags?.[TAG_KEY[group]];
  let q = tag ? Math.min(1, (p.apy || 0) / (0.45 * tag)) ** 0.7 : 0.5;
  const round = p.rookie ? p.round : p.draft?.year && p.signed === p.draft.year ? p.draft.round : null;
  if (round) q = Math.max(q, ROOKIE_Q[round] ?? 0.1);
  const age = p.rookie ? 22 : p.draft?.year ? 22 + (season - p.draft.year) : null;
  const peak = group === 'QB' ? 34 : 30;
  if (age != null && age > peak) q *= Math.max(0.5, 1 - 0.1 * (age - peak));
  return q;
}
function legacyNeeds(state, scouting) {
  const { season, tagEstimates: tags } = state;
  const byGroup = new Map(Object.keys(STARTERS).map((g) => [g, []]));
  for (const p of state.players) {
    if (!p.cap?.[season]) continue;
    const g = capPos(p.pos);
    if (byGroup.has(g)) byGroup.get(g).push({ p, q: legacyQuality(p, g, season, tags) });
  }
  const scout = scouting.map((n) => capPos(n));
  const out = [];
  for (const [g, list] of byGroup) {
    const n = STARTERS[g];
    const top = list.sort((a, b) => b.q - a.q).slice(0, n);
    const filled = top.reduce((a, x) => a + x.q, 0) / n;
    const expiring = top.filter((x) => x.p.lastYear === season).length / n;
    const idx = scout.indexOf(g);
    const score = (1 - filled) + 0.1 * expiring + (idx >= 0 && idx < 5 ? 0.12 * (1 - idx / 5) : 0);
    const weak = top.filter((x) => x.q < 0.45).length;
    const note = top.length < n ? `${top.length} of ${n} starting spots filled`
      : weak ? (n === 1 ? 'Starter is low-cost or aging' : `${weak} of ${n} starters are low-cost or aging`)
        : expiring ? `Starter${expiring * n > 1 ? 's' : ''} out of contract after ${season}` : 'Set';
    out.push({ pos: g, score: Math.round(score * 100) / 100, filled, have: top.length, of: n, note, starters: top.map((x) => x.p.name), basis: 'estimate' });
  }
  return out.sort((a, b) => b.score - a.score);
}

// ---------------------------------------------------------------------------
// Depth chart: every starting spot with its starter and the next men up,
// graded the same way as needs, flagged where depth is missing.
//
// Spots by unit. Offensive line spots read the exact contract position (LT,
// LG, C, RG, RT) first, then any lineman left in the group; other spots
// take a position group's players best first, then the next in line as
// backups. A spot is 'empty' with no one, 'thin' when the next man up isn't
// a capable backup (well below the league's typical starters), else 'set'.
const DEPTH_SPOTS = {
  offense: [
    { key: 'WR1', label: 'WR', group: 'WR', i: 0 }, { key: 'LT', label: 'LT', group: 'OT', exact: 'LT' },
    { key: 'LG', label: 'LG', group: 'IOL', exact: 'LG' }, { key: 'C', label: 'C', group: 'IOL', exact: 'C' },
    { key: 'RG', label: 'RG', group: 'IOL', exact: 'RG' }, { key: 'RT', label: 'RT', group: 'OT', exact: 'RT' },
    { key: 'TE', label: 'TE', group: 'TE', i: 0 }, { key: 'WR2', label: 'WR', group: 'WR', i: 1 },
    { key: 'WR3', label: 'Slot WR', group: 'WR', i: 2 }, { key: 'QB', label: 'QB', group: 'QB', i: 0 },
    { key: 'RB', label: 'RB', group: 'RB', i: 0 },
  ],
  defense: [
    { key: 'EDGE1', label: 'EDGE', group: 'EDGE', i: 0 }, { key: 'DT1', label: 'DT', group: 'DT', i: 0 },
    { key: 'DT2', label: 'DT', group: 'DT', i: 1 }, { key: 'EDGE2', label: 'EDGE', group: 'EDGE', i: 1 },
    { key: 'LB1', label: 'LB', group: 'LB', i: 0 }, { key: 'LB2', label: 'LB', group: 'LB', i: 1 },
    { key: 'CB1', label: 'CB', group: 'CB', i: 0, role: 'outside' }, { key: 'NCB', label: 'Nickel', group: 'CB', i: 2, role: 'nickel' },
    { key: 'S1', label: 'S', group: 'S', i: 0 }, { key: 'S2', label: 'S', group: 'S', i: 1 },
    { key: 'CB2', label: 'CB', group: 'CB', i: 1, role: 'outside' },
  ],
};
const DEPTH = 3; // starter + two backups shown
// The team's own depth chart (services/roles.js: p.chart.spot) says where a
// player lines up. Defensive backs and linemen are grouped by it (a safety
// who plays nickel is a corner here; a tackle listed at guard is interior
// line); front-seven labels differ between 3-4 and 4-3 fronts, so those keep
// the contract position. ROLE: which spot a chart listing fills.
const CHART_GROUP = { LCB: 'CB', RCB: 'CB', NB: 'CB', FS: 'S', SS: 'S', LT: 'OT', RT: 'OT', LG: 'IOL', C: 'IOL', RG: 'IOL' };
const ROLE = { LCB: 'outside', RCB: 'outside', NB: 'nickel' };
// The team's order first (its starter at a spot starts here too), then grade.
const byChart = (a, b) => (a.out - b.out) || ((a.spotRank ?? 9) - (b.spotRank ?? 9)) || ((b.grade ?? 0) - (a.grade ?? 0));
const firstBy = (list, keep) => list.filter(keep).sort(byChart)[0];
// Capable backups a team typically carries per group (active-roster norms).
const BACKUPS_NEEDED = { QB: 1, RB: 1, WR: 2, TE: 1, OT: 1, IOL: 1, EDGE: 1, DT: 1, LB: 1, CB: 2, S: 1 };
const GROUP_LABEL = { QB: 'QB', RB: 'RB', WR: 'WR', TE: 'TE', OT: 'Tackle', IOL: 'Interior line', EDGE: 'Edge', DT: 'Interior D-line', LB: 'LB', CB: 'CB', S: 'Safety' };

// The 53-man roster. How many players teams keep at each position, from
// Week 1 rosters 2023-2026 (active plus inactive, ~128 team-seasons, by
// contract position): [10th percentile, median, 90th percentile]. The
// medians add up to 53.
export const ROSTER_SIZE = 53;
export const ROSTER_COUNTS = {
  QB: [2, 2, 3], RB: [3, 4, 5], WR: [5, 6, 7], TE: [3, 3, 5], OT: [3, 4, 5], IOL: [4, 5, 6],
  EDGE: [4, 5, 7], DT: [4, 5, 6], LB: [4, 5, 6], CB: [5, 6, 7], S: [4, 5, 6], K: [1, 1, 1], P: [1, 1, 1], LS: [1, 1, 1],
};
export const ROSTER_ORDER = ['QB', 'RB', 'WR', 'TE', 'OT', 'IOL', 'EDGE', 'DT', 'LB', 'CB', 'S', 'K', 'P', 'LS'];

// Who makes the 53, the way a cut-down works: everyone a team can't
// sensibly cut is kept (this year's picks from the first three rounds, and
// anyone whose release would save less than a quarter of his cap number),
// every position gets at least the fewest teams carry, then the best
// players left fill the rest, never more at a position than teams carry.
// Players on a reserve list don't count against the 53.
export function activeRoster(state) {
  if (!state) return null;
  const league = state.valuationMeta?.league;
  const { season } = state;
  const deadIfCut = (p) => Object.entries(p.cap || {}).filter(([y]) => Number(y) >= season)
    .reduce((a, [, r]) => a + (r.bonus || 0) + (r.option || 0) + Math.min(r.gtd || 0, (r.base || 0) + (r.roster || 0)), 0) + (p.void || 0);
  const cands = [];
  const reserve = [];
  for (const p of state.players || []) {
    const capNow = p.cap?.[season]?.cap;
    if (!capNow || p.status === 'retired') continue;
    const g = capPos(p.pos);
    if (p.status === 'reserve') { reserve.push({ p, group: g }); continue; }
    if (!ROSTER_COUNTS[g]) continue;
    const grade = league?.quantiles && STARTERS[g] ? playerGrade(p, g, league, season).grade : (p.valuation?.grade ?? null);
    const locked = (p.rookie && p.pick && p.pick <= 100) || (!p.est && capNow - deadIfCut(p) < capNow * 0.25);
    cands.push({ p, group: g, grade: grade ?? 0, capNow, locked });
  }
  // Locked players first, then grade; cap number breaks ties (specialists).
  cands.sort((a, b) => (b.locked - a.locked) || (b.grade - a.grade) || (b.capNow - a.capNow));
  const count = {};
  const kept = new Set();
  const keep = (c) => { kept.add(c); count[c.group] = (count[c.group] || 0) + 1; };
  for (const c of cands) if (c.locked && kept.size < ROSTER_SIZE) keep(c);
  for (const g of ROSTER_ORDER) {
    for (const c of cands) {
      if ((count[g] || 0) >= ROSTER_COUNTS[g][0] || kept.size >= ROSTER_SIZE) break;
      if (c.group === g && !kept.has(c)) keep(c);
    }
  }
  for (const c of cands) {
    if (kept.size >= ROSTER_SIZE) break;
    if (!kept.has(c) && (count[c.group] || 0) < ROSTER_COUNTS[c.group][2]) keep(c);
  }
  const groups = ROSTER_ORDER.map((g) => {
    const [low, typical, high] = ROSTER_COUNTS[g];
    const n = count[g] || 0;
    return { group: g, count: n, low, typical, high, status: n < low ? 'short' : n < typical ? 'light' : n > typical ? 'deep' : 'set' };
  });
  const outside = cands.filter((c) => !kept.has(c)).map((c) => ({
    name: c.p.name, group: c.group, grade: c.grade,
    reason: (count[c.group] || 0) >= ROSTER_COUNTS[c.group][2] ? 'position' : 'roster',
  }));
  return {
    size: kept.size, open: Math.max(0, ROSTER_SIZE - kept.size),
    players: new Set([...kept].map((c) => c.p)), groups, outside,
    reserve: reserve.map((r) => ({ name: r.p.name, group: r.group })),
  };
}

export function depthChart(state) {
  if (!state) return null;
  const league = state.valuationMeta?.league;
  const { season } = state;
  const pool = new Map();
  const roster = activeRoster(state);
  const entry = (p, g) => {
    const gr = league?.quantiles ? playerGrade(p, g, league, season) : { grade: null, basis: 'none' };
    const spot = p.chart?.spot || null;
    return {
      name: p.name, pos: String(p.pos || '').toUpperCase(), grade: gr.grade, basis: gr.basis, lastYear: p.lastYear ?? null,
      rookie: !!p.rookie, pick: p.pick ?? gr.pick ?? null, snaps: p.valuation?.last_share ?? null, games: p.valuation?.last_games ?? null, capHit: p.cap?.[season]?.cap ?? null,
      developing: !!gr.developing, round: gr.round ?? null, draftYear: gr.draftYear ?? null,
      // Where his team lines him up, its order there, and whether he's out
      // (on a reserve list: injured reserve, PUP, NFI, suspension).
      spot, spotRank: p.chart?.rank ?? null, role: ROLE[spot] || null, out: p.status === 'reserve',
    };
  };
  for (const p of state.players || []) {
    if (!p.cap?.[season] || p.status === 'retired') continue;
    // The depth chart is the 53 (plus anyone on a reserve list, shown out).
    if (p.status !== 'reserve' && !roster.players.has(p)) continue;
    const g = CHART_GROUP[p.chart?.spot] || capPos(p.pos);
    if (!STARTERS[g]) continue;
    if (!pool.has(g)) pool.set(g, []);
    pool.get(g).push(entry(p, g));
  }
  // Available players first, then by grade.
  for (const list of pool.values()) list.sort((a, b) => (a.out - b.out) || ((b.grade ?? 0) - (a.grade ?? 0)));
  // Unsigned free agents who'd start: shown in their spot as leaving.
  const leaving = new Map();
  for (const fa of state.pending || []) {
    const g = capPos(fa.pos);
    if (!STARTERS[g] || !(fa.valuation?.last_share >= 0.4)) continue;
    if (!leaving.has(g)) leaving.set(g, []);
    leaving.get(g).push(fa.name);
  }
  const bench = (g, i) => league?.starters?.[lk(g)]?.slots?.[i] ?? league?.starters?.[lk(g)]?.median ?? 0.75;
  // A capable backup: at least as good as the bottom quarter of the league's
  // backups at that group (backups measured against backups, not starters).
  const capable = (g) => league?.backups?.[lk(g)]?.p25 ?? (league?.starters?.[lk(g)]?.p25 ?? 0.6) * 0.6;

  const build = (spots) => {
    const used = new Set();
    // Exact line positions first, so the left tackle goes to LT.
    const assigned = new Map();
    for (const s of spots.filter((x) => x.exact)) {
      const avail = (pool.get(s.group) || []).filter((x) => !used.has(x) && !x.out);
      const c = firstBy(avail, (x) => x.spot === s.exact) || avail.find((x) => !x.spot && x.pos === s.exact);
      if (c) { used.add(c); assigned.set(s.key, [c]); }
    }
    for (const s of spots.filter((x) => x.exact && !assigned.has(x.key))) {
      const c = (pool.get(s.group) || []).find((x) => !used.has(x));
      if (c) { used.add(c); assigned.set(s.key, [c]); }
    }
    // Other starters in rank order within each group (CB1, CB2, then the
    // nickel), whatever order the spots are drawn in.
    // A spot with a role (outside corner, nickel) takes the best available
    // player his team lines up there, then anyone his team doesn't line up
    // in the group's other role, then anyone.
    for (const s of spots.filter((x) => !x.exact).sort((a, b) => a.i - b.i)) {
      const avail = (pool.get(s.group) || []).filter((x) => !used.has(x));
      const c = s.role
        ? firstBy(avail, (x) => !x.out && x.role === s.role) || avail.find((x) => !x.out && !x.role) || avail.find((x) => !x.out) || avail[0]
        : avail[0];
      if (c) { used.add(c); assigned.set(s.key, [c]); }
    }
    // Backups: the rest of each group, dealt across its spots in order.
    const byGroup = new Map();
    for (const s of spots) { if (!byGroup.has(s.group)) byGroup.set(s.group, []); byGroup.get(s.group).push(s); }
    for (const [g, gs] of byGroup) {
      const rest = (pool.get(g) || []).filter((x) => !used.has(x));
      const ranked = [...gs].sort((a, b) => (a.i ?? 0) - (b.i ?? 0)).filter((s) => assigned.has(s.key));
      const room = (s) => assigned.get(s.key).length < DEPTH;
      // Backups go behind the spot their team lines them up at (a backup
      // nickel behind the nickel, a backup left tackle behind the left
      // tackle), else dealt across the group's spots in order.
      const left = [];
      for (const x of rest) {
        const home = ranked.filter((s) => room(s) && ((s.role && x.role === s.role) || (s.exact && x.spot === s.exact)))
          .sort((a, b2) => assigned.get(a.key).length - assigned.get(b2.key).length)[0];
        if (home) assigned.get(home.key).push(x); else left.push(x);
      }
      let k = 0;
      for (let depth = 1; depth < DEPTH && k < left.length; depth++) {
        for (const s of ranked) {
          if (k >= left.length) break;
          if (assigned.get(s.key).length > depth) continue;
          assigned.get(s.key).push(left[k++]);
        }
      }
      // Each spot: available players first, in grade order behind the starter.
      for (const s of ranked) {
        const [first, ...back] = assigned.get(s.key);
        back.sort(byChart);
        assigned.set(s.key, [first, ...back]);
      }
    }
    return spots.map((s) => {
      const players = assigned.get(s.key) || [];
      const groupSpots = spots.filter((x) => x.group === s.group);
      const slotIdx = s.i ?? Math.max(0, groupSpots.indexOf(s));
      const status = !players.length ? 'empty' : 'set';
      return { key: s.key, label: s.label, group: s.group, players, bench: bench(s.group, slotIdx), status, leaving: slotIdx === 0 ? (leaving.get(s.group) || []) : [] };
    });
  };
  // Depth by group: capable backups (beyond the starters) against what
  // teams carry. Thin = fewer than that; the spots stay as they are.
  const spotsByGroup = {};
  for (const s of [...DEPTH_SPOTS.offense, ...DEPTH_SPOTS.defense]) spotsByGroup[s.group] = (spotsByGroup[s.group] || 0) + 1;
  const groups = Object.entries(spotsByGroup).map(([g, n]) => {
    const list = pool.get(g) || [];
    const backups = list.slice(n);
    // A developing day-one or day-two pick counts as capable depth: teams
    // carry him as their next man up while he grows.
    const capableBackups = backups.filter((x) => !x.out && ((x.grade ?? 0) >= capable(g) || (x.developing && x.round != null && x.round <= 3)));
    const need = league?.backups?.[lk(g)]?.carried ?? BACKUPS_NEEDED[g] ?? 1;
    return {
      group: g, label: GROUP_LABEL[g] || g, starters: Math.min(n, list.length), spots: n,
      backups: backups.length, capable: capableBackups.length, need,
      // empty: a starting spot with no one; thin: no capable backup at all;
      // light: some, but fewer than teams carry; set.
      status: list.length < n ? 'empty' : capableBackups.length === 0 ? 'thin' : capableBackups.length < need ? 'light' : 'set',
      weight: league?.weight?.[lk(g)] ?? 1,
      next: backups[0] ? { name: backups[0].name, grade: backups[0].grade } : null,
      // Everyone in the group for the depth strip, and the two lines it's read against.
      players: list.map((x, i) => ({ name: x.name, grade: x.grade, starter: i < n, rookie: x.rookie, out: x.out, developing: x.developing })),
      typical: league?.starters?.[lk(g)]?.median ?? null,
      capableLine: capable(g),
    };
  });
  return { offense: build(DEPTH_SPOTS.offense), defense: build(DEPTH_SPOTS.defense), groups, roster };
}
