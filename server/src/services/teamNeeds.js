// Roster-derived team needs.
//
// For every team we read ESPN's current depth chart, look up each starter's
// age, draft pedigree and contract, and score how likely the team is to want
// a replacement at that spot next season. Position groups are ranked by that
// score and the top five become the team's needs.
//
// Per starter, "replacement need" (0 = set for years, 1 = hole):
//   55%  quality gap    rookie deals: draft round (R1 ≈ good starter);
//                        veterans: pay percentile among veteran starters at
//                        the same position league-wide (teams pay who's good)
//   25%  contract       deal ends after this season (re-sign or replace)
//   20%  age            past the position's typical decline age
// No one listed at a starting spot counts as a full hole.
//
// Groups blend their worst slot with the slot average, then get a small
// positional-value weight so a QB hole outranks a RB hole. Every need comes
// with a plain-English reason so an admin can sanity-check before saving.
//
// Data: sports.core.api.espn.com (public, no key). ~1,500 requests per run,
// throttled; expect 30-90s.

const ESPN = 'https://sports.core.api.espn.com/v2/sports/football/leagues/nfl';
const HEADERS = { 'User-Agent': 'BattlingMocks/1.0 (team-needs)', Accept: 'application/json' };
const ESPN_TO_APP = { WSH: 'WAS', JAC: 'JAX', LA: 'LAR' };

// Depth-chart slot → [group, weight]. 3-4 and 4-3 fronts label the same
// players differently: a 3-4 "DE" is an interior lineman, a 3-4 OLB is the
// edge rusher.
const SLOTS_43 = {
  lde: ['EDGE', 1], rde: ['EDGE', 1], ldt: ['DT', 1], rdt: ['DT', 1],
  wlb: ['LB', 0.8], mlb: ['LB', 1], slb: ['LB', 0.5],
};
const SLOTS_34 = {
  wlb: ['EDGE', 1], slb: ['EDGE', 1], lde: ['DT', 1], rde: ['DT', 1], nt: ['DT', 0.6],
  lilb: ['LB', 1], rilb: ['LB', 0.8],
};
const SLOTS_SHARED = {
  lcb: ['CB', 1], rcb: ['CB', 1], nb: ['CB', 0.5], ss: ['S', 1], fs: ['S', 1],
  qb: ['QB', 1], rb: ['RB', 1], te: ['TE', 1],
  lt: ['OT', 1], rt: ['OT', 1], lg: ['IOL', 1], c: ['IOL', 1], rg: ['IOL', 1],
};
const WR_WEIGHTS = [1, 1, 0.6]; // WR1, WR2, slot

// Age at which decline typically starts.
const PEAK_END = { QB: 34, RB: 27, WR: 29, TE: 30, OT: 31, IOL: 31, EDGE: 30, DT: 30, LB: 29, CB: 29, S: 30 };
// Positional value: how much a hole at this spot pushes it up the list.
const GROUP_WEIGHT = { QB: 1.3, OT: 1.12, EDGE: 1.12, WR: 1.08, CB: 1.06, DT: 1.0, IOL: 0.95, S: 0.92, LB: 0.85, TE: 0.85, RB: 0.8 };
const ROUND_QUALITY = { 1: 0.85, 2: 0.68, 3: 0.55, 4: 0.45, 5: 0.4, 6: 0.35, 7: 0.33 };

const clamp = (x, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, x));

async function getJson(url, tries = 3) {
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetch(url.replace(/^http:/, 'https:'), { headers: HEADERS });
      if (r.status === 404) return null;
      if (r.ok) return await r.json();
    } catch { /* retry */ }
    await new Promise((res) => setTimeout(res, 400 * (i + 1)));
  }
  return null;
}

async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (i < items.length) {
      const idx = i++;
      out[idx] = await fn(items[idx], idx);
    }
  }));
  return out;
}

async function fetchTeamIds(season) {
  const j = await getJson(`${ESPN}/seasons/${season}/teams?limit=40`);
  const refs = (j?.items || []).map((x) => x.$ref);
  const teams = await mapLimit(refs, 8, async (ref) => {
    const t = await getJson(ref);
    return t ? { espnId: t.id, team: ESPN_TO_APP[t.abbreviation] || t.abbreviation } : null;
  });
  return teams.filter(Boolean);
}

// Starter slots for one team: [{group, weight, slot, athleteRef}]
async function fetchStarters(season, espnId) {
  const j = await getJson(`${ESPN}/seasons/${season}/teams/${espnId}/depthcharts`);
  const out = [];
  for (const chart of j?.items || []) {
    const name = String(chart.name || '');
    if (/special/i.test(name)) continue;
    const front = /3-4/.test(name) ? SLOTS_34 : /4-3/.test(name) ? SLOTS_43 : {};
    for (const [key, pos] of Object.entries(chart.positions || {})) {
      const athletes = [...(pos.athletes || [])].sort((a, b) => (a.rank ?? 99) - (b.rank ?? 99));
      if (key === 'wr') {
        WR_WEIGHTS.forEach((w, i) => out.push({ group: 'WR', weight: w, slot: `WR${i + 1}`, athleteRef: athletes[i]?.athlete?.$ref }));
        continue;
      }
      const map = front[key] || SLOTS_SHARED[key];
      if (!map) continue;
      out.push({ group: map[0], weight: map[1], slot: key.toUpperCase(), athleteRef: athletes[0]?.athlete?.$ref });
    }
  }
  return out;
}

async function fetchAthlete(ref) {
  const a = await getJson(ref);
  if (!a) return null;
  const c = a.contract?.$ref ? await getJson(a.contract.$ref) : null;
  return {
    id: a.id,
    name: a.displayName || a.fullName,
    age: a.age ?? null,
    experience: a.experience?.years ?? null,
    draftRound: a.draft?.round ?? null,
    draftYear: a.draft?.year ?? null,
    signedThrough: c?.signedThrough ?? null,
    // Base salary swings with bonus structure; salaryRemaining spread over the
    // remaining years is steadier. Take the larger as an APY-ish signal.
    pay: c ? Math.max(Number(c.salary) || 0, (Number(c.salaryRemaining) || 0) / ((Number(c.yearsRemaining) || 0) + 1)) : null,
  };
}

function scoreStarter(s, season, payPct) {
  if (!s.player) return { need: 1, why: 'no starter listed' };
  const p = s.player;
  const yearsIn = p.draftYear ? season - p.draftYear : p.experience ?? 5;
  const rookieDeal = p.draftRound != null && yearsIn <= 3;

  let quality;
  if (rookieDeal) {
    quality = ROUND_QUALITY[p.draftRound] ?? 0.3;
    if (s.group === 'QB' && p.draftRound === 1) quality = 0.95; // young franchise QB
    if (yearsIn >= 2 && quality < 0.8) quality += 0.05; // still starting in year 3-4: proven
  } else if (payPct != null) {
    quality = 0.3 + 0.65 * payPct;
  } else {
    quality = p.draftRound == null ? 0.35 : 0.5;
  }

  let contract = 0;
  if (p.signedThrough != null) {
    if (p.signedThrough <= season) contract = rookieDeal && p.draftRound === 1 ? 0.3 : 1; // R1s get the 5th-year option
    else if (p.signedThrough === season + 1) contract = 0.3;
  }
  const ageRisk = p.age != null ? clamp((p.age - PEAK_END[s.group]) / 4) : 0;
  const need = clamp(0.55 * (1 - quality) + 0.25 * contract + 0.2 * ageRisk);

  const bits = [];
  if (p.age != null) bits.push(`${p.age}`);
  if (contract >= 1) bits.push(`contract ends ${p.signedThrough}`);
  else if (contract > 0 && p.signedThrough === season + 1) bits.push(`signed thru ${p.signedThrough}`);
  if (rookieDeal) bits.push(p.draftRound ? `R${p.draftRound} pick` : 'UDFA');
  else if (quality < 0.5) bits.push('low-paid vet');
  return { need, why: `${p.name} (${bits.join(', ')})` };
}

/**
 * Derive needs for every team. Returns
 *   { season, teams: [{ team, needs: ['QB','OT',...], detail: [{position, score, reason}] }] }
 */
export async function deriveTeamNeeds(draftYear, { top = 5, onProgress } = {}) {
  const season = draftYear - 1;
  const teams = await fetchTeamIds(season);
  if (teams.length < 32) throw new Error(`ESPN returned ${teams.length} teams for ${season}`);

  const starters = await mapLimit(teams, 6, async (t) => ({ ...t, slots: await fetchStarters(season, t.espnId) }));
  const refs = [...new Set(starters.flatMap((t) => t.slots.map((s) => s.athleteRef)).filter(Boolean))];
  let done = 0;
  const athletes = new Map();
  await mapLimit(refs, 16, async (ref) => {
    athletes.set(ref, await fetchAthlete(ref));
    if (onProgress && ++done % 100 === 0) onProgress(done, refs.length);
  });
  for (const t of starters) for (const s of t.slots) s.player = s.athleteRef ? athletes.get(s.athleteRef) : null;

  // Veteran pay percentile per position group, league-wide.
  const vetPay = {};
  for (const t of starters) for (const s of t.slots) {
    const p = s.player;
    if (!p?.pay) continue;
    const yearsIn = p.draftYear ? season - p.draftYear : p.experience ?? 5;
    if (p.draftRound != null && yearsIn <= 3) continue;
    (vetPay[s.group] ||= []).push(p.pay);
  }
  for (const g of Object.keys(vetPay)) vetPay[g].sort((a, b) => a - b);
  const pct = (g, pay) => {
    const arr = vetPay[g];
    if (!arr?.length || !pay) return null;
    let lo = 0;
    while (lo < arr.length && arr[lo] < pay) lo++;
    return arr.length > 1 ? lo / (arr.length - 1) : 0.5;
  };

  const result = [];
  for (const t of starters) {
    const groups = {};
    for (const s of t.slots) {
      const sc = scoreStarter(s, season, s.player ? pct(s.group, s.player.pay) : null);
      (groups[s.group] ||= []).push({ ...sc, weight: s.weight });
    }
    const detail = Object.entries(groups).map(([position, arr]) => {
      const totalW = arr.reduce((a, x) => a + x.weight, 0) || 1;
      const mean = arr.reduce((a, x) => a + x.need * x.weight, 0) / totalW;
      const worst = arr.reduce((a, x) => (x.need * Math.min(1, x.weight + 0.3) > a.need * Math.min(1, a.weight + 0.3) ? x : a));
      const raw = 0.6 * worst.need * Math.min(1, worst.weight + 0.3) + 0.4 * mean;
      return { position, score: Math.round(raw * (GROUP_WEIGHT[position] || 1) * 100) / 100, reason: worst.why };
    }).sort((a, b) => b.score - a.score);
    result.push({ team: t.team, needs: detail.slice(0, top).map((d) => d.position), detail });
  }
  result.sort((a, b) => a.team.localeCompare(b.team));
  return { season, generated_at: new Date().toISOString(), teams: result };
}

// Shape used by team-needs-YYYY.json / seedTeamNeeds(): top two needs are
// priority 1, next two priority 2, the rest priority 3.
export function toTeamNeedsFile(derived, teamNames = new Map()) {
  return derived.teams.map((t) => ({
    teamId: t.team,
    teamName: teamNames.get(t.team) || t.team,
    needs: t.needs.map((position, i) => ({ position, priority: i < 2 ? 1 : i < 4 ? 2 : 3 })),
    reasons: Object.fromEntries(t.detail.slice(0, t.needs.length).map((d) => [d.position, d.reason])),
  }));
}
