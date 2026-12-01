// Every team's needs from the same model the app shows the user
// (shared/teamNeeds.js): the roster under contract next season, graded on
// performance against the league, with starters leaving in free agency.
// The draft room's CPU teams draft by these.
import { CURRENT_DRAFT_YEAR } from '../config.js';
import { getCapSettings, loadContracts } from './contracts.js';
import { loadValuations, withValuations } from './valuation.js';
import { needNames, rosterNeeds } from '../shared/teamNeeds.js';

let cache = { season: null, at: 0, data: null };
export function invalidateLeagueNeeds() { cache = { season: null, at: 0, data: null }; }

// { [team]: ['QB', 'CB', ...] } (best first), or null without the data.
export async function leagueNeeds(season = CURRENT_DRAFT_YEAR, n = 5) {
  if (cache.season === season && cache.data && Date.now() - cache.at < 10 * 60_000) return cache.data;
  const [data, vals, admin] = await Promise.all([loadContracts(season), loadValuations(season), getCapSettings(season)]);
  if (!data || !vals?.league) return null;
  const capLimit = admin?.cap_limit ?? data.otc_cap_projection?.[season] ?? null;
  const teams = [...new Set(data.players.map((p) => p.team))];
  const out = {};
  for (const team of teams) {
    const state = {
      team, season,
      players: withValuations(data.players.filter((p) => p.team === team && p.cap?.[season]), vals, capLimit),
      pending: withValuations(data.pending_free_agents.filter((p) => p.team === team), vals, capLimit),
      valuationMeta: { league: vals.league },
    };
    out[team] = needNames(rosterNeeds(state), n);
  }
  cache = { season, at: Date.now(), data: out };
  return out;
}
