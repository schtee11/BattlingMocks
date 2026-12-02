// Who plays where, and who's available: each team's latest depth chart and
// each player's roster status (nflverse depth_charts and roster_weekly,
// sourced from ESPN and the league), for the season just played.
//
// The depth chart says what our grades can't: a corner who plays the slot
// (NB) versus outside (LCB/RCB), which guard is on the left, the team's own
// order at each spot. Roster status says who's out: a reserve list (injured
// reserve, PUP, non-football injury, suspension) or retired.
//
// Stamped on every player in the contracts data as `chart` ({ spot, rank })
// and `status` ('reserve' | 'retired'; absent when active).
const NFLVERSE = 'https://github.com/nflverse/nflverse-data/releases/download';
const SPECIAL = new Set(['PK', 'K', 'P', 'H', 'PR', 'KR', 'LS']);

async function readParquet(url, columns) {
  const { parquetReadObjects } = await import('hyparquet');
  let res;
  for (let attempt = 0; attempt < 4; attempt++) {
    res = await fetch(url, { redirect: 'follow' });
    if (res.ok || res.status < 500) break;
    await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
  }
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return parquetReadObjects({ file: await res.arrayBuffer(), columns });
}

// Each player's spot on his team's latest chart: the lowest-ranked
// non-special-teams listing (a nickel back who also returns kicks is a
// nickel back). Map gsis → { spot, rank }.
export function latestSpots(rows) {
  const latestByTeam = new Map();
  for (const r of rows) if (!latestByTeam.has(r.team) || r.dt > latestByTeam.get(r.team)) latestByTeam.set(r.team, r.dt);
  const out = new Map();
  for (const r of rows) {
    if (!r.gsis_id || r.dt !== latestByTeam.get(r.team) || SPECIAL.has(r.pos_abb)) continue;
    const rank = Number(r.pos_rank) || 9;
    const prev = out.get(r.gsis_id);
    if (!prev || rank < prev.rank) out.set(r.gsis_id, { spot: r.pos_abb, rank });
  }
  return out;
}

// Each player's status in the latest roster week: 'reserve' or 'retired'
// (active and practice-squad players get none). Map gsis → status.
export function latestStatus(rows) {
  const week = Math.max(...rows.map((r) => Number(r.week) || 0));
  const out = new Map();
  for (const r of rows) {
    if (!r.gsis_id || Number(r.week) !== week) continue;
    if (r.status === 'RES') out.set(r.gsis_id, 'reserve');
    else if (r.status === 'RET') out.set(r.gsis_id, 'retired');
    else out.delete(r.gsis_id);
  }
  return out;
}

export async function fetchRoles(season) {
  const year = season - 1;
  const [chart, roster] = await Promise.all([
    readParquet(`${NFLVERSE}/depth_charts/depth_charts_${year}.parquet`, ['dt', 'team', 'gsis_id', 'pos_abb', 'pos_rank']),
    readParquet(`${NFLVERSE}/weekly_rosters/roster_weekly_${year}.parquet`, ['week', 'gsis_id', 'status']),
  ]);
  return { spots: latestSpots(chart), status: latestStatus(roster), asOf: chart.reduce((a, r) => (r.dt > a ? r.dt : a), '') };
}

// Stamps chart spot and status on the contracts data's players (in place).
export function applyRoles(data, roles) {
  let stamped = 0;
  for (const p of [...data.players, ...data.pending_free_agents]) {
    delete p.chart; delete p.status;
    if (!p.gsis) continue;
    const spot = roles.spots.get(p.gsis);
    const status = roles.status.get(p.gsis);
    if (spot) { p.chart = spot; stamped++; }
    if (status) p.status = status;
  }
  data.roles_as_of = roles.asOf || null;
  return stamped;
}
