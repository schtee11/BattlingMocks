import { Router } from 'express';
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import { pool } from '../db/pool.js';
import { CURRENT_DRAFT_YEAR } from '../config.js';
import { getCapSettings, loadContracts, tagEstimates, teamCapSummary } from '../services/contracts.js';
import { loadValuations, valuationMeta, withValuations } from '../services/valuation.js';

const router = Router();

const __dirname = dirname(fileURLToPath(import.meta.url));
const NFL_TEAMS_PATH = join(__dirname, '..', 'data', 'nfl-teams.json');

// Lazy-loaded / cached static team list. Reads the JSON on first hit and
// keeps it in memory afterwards (small, changes rarely).
let teamsCache = null;
function loadTeams() {
  if (teamsCache) return teamsCache;
  try {
    teamsCache = JSON.parse(readFileSync(NFL_TEAMS_PATH, 'utf8'));
  } catch (e) {
    console.warn('[teams] nfl-teams.json read failed:', e.message);
    teamsCache = [];
  }
  return teamsCache;
}

// GET /api/teams — all 32 NFL teams with colors, logos, and current draft
// needs from the team_needs table. Needs are sorted by priority asc so the
// top-priority position comes first.
router.get('/', async (_req, res) => {
  try {
    const teams = loadTeams();
    const [{ rows: needs }, { rows: posScores }] = await Promise.all([
      pool.query(
        `SELECT team_id, position, priority
         FROM team_needs
         WHERE draft_year = $1
         ORDER BY team_id, priority ASC`,
        [CURRENT_DRAFT_YEAR]
      ),
      pool.query(
        `SELECT team_id, position, score
         FROM position_scores
         WHERE draft_year = $1`,
        [CURRENT_DRAFT_YEAR]
      ),
    ]);
    const needsByTeam = new Map();
    for (const n of needs) {
      if (!needsByTeam.has(n.team_id)) needsByTeam.set(n.team_id, []);
      needsByTeam.get(n.team_id).push({ position: n.position, priority: n.priority });
    }
    const scoresByTeam = new Map();
    for (const s of posScores) {
      if (!scoresByTeam.has(s.team_id)) scoresByTeam.set(s.team_id, {});
      scoresByTeam.get(s.team_id)[s.position] = s.score;
    }
    const enriched = teams.map((t) => ({
      ...t,
      needs: needsByTeam.get(t.id) || [],
      position_scores: scoresByTeam.get(t.id) || {},
    }));
    res.set('Cache-Control', 'public, max-age=300');
    res.json(enriched);
  } catch (e) {
    console.error('[teams]', e);
    res.status(500).json({ error: 'server error' });
  }
});

// GET /api/teams/free-agents — every team's pending free agents (contracts
// that ended the season before), the pool the free-agency market is built
// from. Trimmed to what the market reads.
router.get('/free-agents', async (req, res) => {
  try {
    const season = CURRENT_DRAFT_YEAR;
    const data = await loadContracts(season);
    if (!data) return res.status(503).json({ error: `no contract data for ${season} yet` });
    const admin = await getCapSettings(season);
    const capLimit = admin?.cap_limit ?? data.otc_cap_projection?.[season] ?? null;
    const vals = await loadValuations(season);
    // The list carries each ask; comparables load per player (/valuation/:id).
    const players = withValuations(data.pending_free_agents.map((p) => ({
      id: p.id, name: p.name, pos: p.pos, team: p.team, apy: p.apy, capLast: p.capLast,
      signed: p.signed, years: p.years, draft: p.draft, chart: p.chart, status: p.status,
    })), vals, capLimit).map((p) => (p.valuation ? { ...p, valuation: { ...p.valuation, comps: undefined, spread: undefined } } : p));
    res.set('Cache-Control', 'public, max-age=300');
    res.json({ season, cap_limit: capLimit, valuation_meta: valuationMeta(vals), players });
  } catch (e) {
    console.error('[teams/free-agents]', e);
    res.status(500).json({ error: 'server error' });
  }
});

// GET /api/teams/valuation/:otcId — one player's valuation with its
// comparable deals, priced at the cap limit.
router.get('/valuation/:otcId', async (req, res) => {
  try {
    const id = String(req.params.otcId || '');
    if (!/^\d{1,9}$/.test(id)) return res.status(400).json({ error: 'bad id' });
    const season = CURRENT_DRAFT_YEAR;
    const data = await loadContracts(season);
    const admin = await getCapSettings(season);
    const capLimit = admin?.cap_limit ?? data?.otc_cap_projection?.[season] ?? null;
    const vals = await loadValuations(season);
    const [p] = withValuations([{ id: Number(id) }], vals, capLimit);
    if (!p?.valuation) return res.status(404).json({ error: 'no valuation' });
    res.set('Cache-Control', 'public, max-age=300');
    res.json({ valuation: p.valuation, meta: valuationMeta(vals) });
  } catch (e) {
    console.error('[teams/valuation]', e);
    res.status(500).json({ error: 'server error' });
  }
});

// GET /api/teams/:id/cap — the team's contracts for the cap season, cap
// commitments (top 51), cap space against the cap limit, and its pending
// free agents. The cap limit is the admin's projection when one is set,
// otherwise OverTheCap's projection carried in the contracts data.
router.get('/:id/cap', async (req, res) => {
  try {
    const team = String(req.params.id || '').toUpperCase();
    if (!loadTeams().some((t) => t.id === team)) return res.status(404).json({ error: 'unknown team' });
    const season = CURRENT_DRAFT_YEAR;
    const data = await loadContracts(season);
    if (!data) return res.status(503).json({ error: `no contract data for ${season} yet` });
    const admin = await getCapSettings(season);
    const otc = data.otc_cap_projection?.[season] ?? null;
    const capLimit = admin?.cap_limit ?? otc;
    const capSource = admin ? 'admin' : otc ? 'otc' : null;
    const summary = teamCapSummary(data, team, { season, capLimit, capSource });
    // Market valuations from comparable contracts (asks, re-signs, extensions).
    const vals = await loadValuations(season);
    summary.players = withValuations(summary.players, vals, capLimit);
    summary.pending_free_agents = withValuations(summary.pending_free_agents, vals, capLimit);
    res.set('Cache-Control', 'public, max-age=300');
    res.json({
      ...summary,
      cap_note: admin?.note || null,
      otc_cap_projection: otc,
      tag_estimates: tagEstimates(data.tag_shares, capLimit),
      valuation_meta: valuationMeta(vals),
      source: data.source,
      source_url: data.source_url,
      fetched_at: data.fetched_at,
    });
  } catch (e) {
    console.error('[teams/cap]', e);
    res.status(500).json({ error: 'server error' });
  }
});

export default router;
