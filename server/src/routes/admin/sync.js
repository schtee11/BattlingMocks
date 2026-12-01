import { buildValuations, fetchMarketInputs, invalidateValuations, valuationMeta } from '../../services/valuation.js';
import { Router } from 'express';
import { pool } from '../../db/pool.js';
import { adminAuth } from '../../middleware/adminAuth.js';
import { CURRENT_DRAFT_YEAR } from '../../config.js';
import { fetchRoundOne, fetchAllRounds, resetLogFlag } from '../../services/espnDraft.js';
import { syncPicksOnce } from '../../services/draftSync.js';
import { startPoller, stopPoller, getStatus as getPollerStatus } from '../../services/draftPoller.js';
import { computeProjectedOrder } from '../../services/projectedOrder.js';
import { deriveTeamNeeds } from '../../services/teamNeeds.js';
import { seedDraftOrder } from '../../db/seed.js';
import { buildContractsFile, fetchContractRows, getCapSettings, invalidateContracts, loadContracts } from '../../services/contracts.js';

const router = Router();
router.use(adminAuth);

// ---------- ESPN draft sync (Phase 1, Round 1 only, manual trigger) ----------
// Both endpoints support ?dry=1 which returns what WOULD be written without
// touching the DB. Use the dry run first to verify the data looks sane.

// GET /api/admin/sync/preview?year=<year> — returns the raw parsed ESPN round-1
// data without writing anything. Useful for verifying the parser.
router.get('/sync/preview', async (req, res) => {
  const year = parseInt(req.query.year, 10) || CURRENT_DRAFT_YEAR;
  resetLogFlag();
  try {
    const picks = await fetchRoundOne(year);
    res.json({ year, count: picks.length, picks });
  } catch (e) {
    console.error('[espn preview]', e);
    res.status(500).json({ error: e.message });
  }
});

// POST /api/admin/sync/draft-order?year=<year>[&dry=1]
// Pulls the Round 1 team-per-pick order from ESPN and upserts draft_order.
// Only overwrites team + team_name. team_needs stays untouched.
router.post('/sync/draft-order', async (req, res) => {
  const year = parseInt(req.query.year, 10) || CURRENT_DRAFT_YEAR;
  const dry = req.query.dry === '1';
  resetLogFlag();

  try {
    const picks = await fetchRoundOne(year);
    if (picks.length === 0) {
      const currentYear = new Date().getFullYear();
      const future = year > currentYear || (year === currentYear && new Date().getMonth() < 3);
      const hint = future
        ? `ESPN has not published the ${year} draft order yet — it typically appears after the prior draft concludes. The /api/draft-order/future?year=${year} endpoint will keep using the synthetic fallback.`
        : 'ESPN returned no picks; check logs';
      return res.status(502).json({ error: hint, year });
    }

    const r1 = picks.filter((p) => p.round === 1 && p.pick >= 1 && p.pick <= 32 && p.team_abbr);
    const summary = {
      year,
      dry,
      fetched: picks.length,
      round1: r1.length,
      would_update: r1.length,
      samples: r1.slice(0, 5),
    };

    if (dry) return res.json(summary);

    let updated = 0;
    for (const p of r1) {
      try {
        // Upsert so new-year syncs (e.g. next year's picks) insert rows rather than no-op.
        // Existing-year rows update team/team_name only and keep team_needs.
        await pool.query(
          `INSERT INTO draft_order (pick_number, team, team_name, team_needs, round, draft_year)
           VALUES ($1, $2, $3, ARRAY[]::TEXT[], 1, $4)
           ON CONFLICT (pick_number, draft_year) DO UPDATE
             SET team = EXCLUDED.team,
                 team_name = EXCLUDED.team_name,
                 updated_at = NOW()`,
          [p.pick, p.team_abbr, p.team_name || p.team_abbr, year]
        );
        updated++;
      } catch (e) {
        console.warn('[sync draft-order] pick', p.pick, e.message);
      }
    }

    res.json({ ...summary, updated });
  } catch (e) {
    console.error('[sync draft-order]', e);
    res.status(500).json({ error: e.message });
  }
});

// POST /api/admin/sync/draft-order-all?year=<year>[&dry=1][&include_r1=1]
// Pulls ALL rounds from ESPN and upserts them into draft_order. By default
// leaves R1 alone (so hand-curated team names + annotations stay). Pass
// include_r1=1 to overwrite round 1 too.
router.post('/sync/draft-order-all', async (req, res) => {
  const year = parseInt(req.query.year, 10) || CURRENT_DRAFT_YEAR;
  const dry = req.query.dry === '1';
  const includeR1 = req.query.include_r1 === '1';
  resetLogFlag();

  try {
    const picks = await fetchAllRounds(year);
    if (picks.length === 0) {
      const currentYear = new Date().getFullYear();
      const future = year > currentYear || (year === currentYear && new Date().getMonth() < 3);
      const hint = future
        ? `ESPN has not published the ${year} draft order yet — it typically appears after the prior draft concludes. The /api/draft-order/future?year=${year} endpoint will keep using the synthetic fallback.`
        : 'ESPN returned no picks across any round; check logs';
      return res.status(502).json({ error: hint, year });
    }

    const filtered = picks.filter((p) => {
      if (!p.team_abbr) return false;
      if (!includeR1 && p.round === 1) return false;
      return p.pick >= 1 && p.pick <= 262;
    });

    // Group by round for the summary
    const byRound = {};
    for (const p of filtered) {
      byRound[p.round] = (byRound[p.round] || 0) + 1;
    }

    const summary = {
      year,
      dry,
      include_r1: includeR1,
      fetched: picks.length,
      would_update: filtered.length,
      by_round: byRound,
      samples: filtered.slice(0, 5),
    };

    if (dry) return res.json(summary);

    let inserted = 0;
    let updated = 0;
    for (const p of filtered) {
      try {
        // Use RETURNING + xmax to distinguish inserts from updates without an
        // extra SELECT. xmax = 0 means the row was freshly inserted.
        const { rows } = await pool.query(
          `INSERT INTO draft_order (pick_number, team, team_name, team_needs, round, draft_year)
           VALUES ($1, $2, $3, ARRAY[]::TEXT[], $4, $5)
           ON CONFLICT (pick_number, draft_year) DO UPDATE
             SET team = EXCLUDED.team,
                 team_name = EXCLUDED.team_name,
                 round = EXCLUDED.round,
                 updated_at = NOW()
           RETURNING (xmax = 0) AS is_insert`,
          [p.pick, p.team_abbr, p.team_name || p.team_abbr, p.round, year]
        );
        if (rows[0]?.is_insert) inserted++;
        else updated++;
      } catch (e) {
        console.warn('[sync draft-order-all] pick', p.pick, e.message);
      }
    }

    res.json({ ...summary, inserted, updated });
  } catch (e) {
    console.error('[sync draft-order-all]', e);
    res.status(500).json({ error: e.message });
  }
});

// POST /api/admin/sync/picks?year=<year>[&dry=1]
// Thin wrapper around the shared syncPicksOnce service (also used by the
// auto-poller). Matches by player name, upserts actual_picks, re-scores all
// mocks inside one transaction.
router.post('/sync/picks', async (req, res) => {
  const year = parseInt(req.query.year, 10) || CURRENT_DRAFT_YEAR;
  const dry = req.query.dry === '1';
  try {
    const summary = await syncPicksOnce({ year, dry });
    res.json(summary);
  } catch (e) {
    console.error('[sync picks]', e);
    res.status(500).json({ error: e.message });
  }
});

// ---------- Projected draft order ----------
// POST /api/admin/sync/projected-order?year=<year>[&dry=1][&trades=auto|wikipedia|file]
// ESPN only publishes the real order after the Super Bowl. Until then this
// builds all 7 rounds from live standings plus every traded pick (scanned
// from Wikipedia's draft article, falling back to pick-trades-<year>.json) —
// "if the season ended today". Re-run weekly; switch to the ESPN syncs above
// once the official order (with comp picks) is out. Rows beyond the
// projected 224 picks are removed so the order stays contiguous.
router.post('/sync/projected-order', async (req, res) => {
  const year = parseInt(req.query.year, 10) || CURRENT_DRAFT_YEAR;
  const dry = req.query.dry === '1';
  const tradeSource = ['wikipedia', 'file'].includes(req.query.trades) ? req.query.trades : 'auto';
  try {
    const { standings, order, applied, trades_source, trades_source_url, trade_warnings } =
      await computeProjectedOrder(year, { tradeSource });
    const summary = {
      year,
      dry,
      picks: order.length,
      trades_applied: applied.length,
      trades_source,
      trades_source_url,
      trade_warnings,
      round1: order.filter((r) => r.round === 1).map((r) => ({ pick: r.pick_number, team: r.team, via: r.original_team })),
      standings: standings.map((s) => `${s.team} ${s.wins}-${s.losses}${s.ties ? '-' + s.ties : ''}`),
    };
    if (dry) return res.json(summary);

    await seedDraftOrder(order, year);
    const { rowCount: removed } = await pool.query(
      'DELETE FROM draft_order WHERE draft_year = $1 AND pick_number > $2',
      [year, order.length]
    );
    res.json({ ...summary, upserted: order.length, removed });
  } catch (e) {
    console.error('[sync projected-order]', e);
    res.status(500).json({ error: e.message });
  }
});

// ---------- Roster-derived team needs ----------
// Runs the ESPN roster model (services/teamNeeds.js) and returns each team's
// suggested needs with reasons. Read-only: the admin UI drops the result into
// the Team Needs editor and the admin saves via POST /admin/team-needs.
// Cached for an hour (a run makes ~1,500 ESPN requests).
let needsCache = null;
router.post('/sync/derive-team-needs', async (req, res) => {
  const year = parseInt(req.query.year, 10) || CURRENT_DRAFT_YEAR;
  try {
    if (!needsCache || needsCache.year !== year || Date.now() - needsCache.at > 3600_000 || req.query.fresh === '1') {
      needsCache = { year, at: Date.now(), data: await deriveTeamNeeds(year) };
    }
    res.json({ year, ...needsCache.data });
  } catch (e) {
    console.error('[sync derive-team-needs]', e);
    res.status(500).json({ error: e.message });
  }
});

// ---------- Auto-poller (Phase 2) ----------
router.get('/sync/poll-status', (_req, res) => {
  res.json(getPollerStatus());
});

router.post('/sync/poll-start', (req, res) => {
  const year = parseInt(req.query.year, 10) || CURRENT_DRAFT_YEAR;
  const intervalSec = parseInt(req.query.interval, 10) || 20;
  try {
    const status = startPoller({ year, intervalSec });
    res.json(status);
  } catch (e) {
    console.error('[poller start]', e);
    res.status(500).json({ error: e.message });
  }
});

router.post('/sync/poll-stop', (_req, res) => {
  const status = stopPoller();
  res.json(status);
});

// ---------- Contracts and cap (GM Desk Phase 1) ----------
// POST /api/admin/sync/contracts — download nflverse's OverTheCap contracts
// file, rebuild the cap data for the current season and store it as a
// snapshot (the committed file stays as the fallback). ?dry=1 reports only.
router.post('/sync/contracts', async (req, res) => {
  const season = parseInt(req.query.year, 10) || CURRENT_DRAFT_YEAR;
  try {
    const rows = await fetchContractRows();
    const data = buildContractsFile(rows, { season });
    const teams = new Set(data.players.map((p) => p.team)).size;
    const summary = {
      season,
      contracts: data.players.length,
      teams,
      estimated: data.players.filter((p) => p.est).length,
      pending_free_agents: data.pending_free_agents.length,
      otc_cap_projection: data.otc_cap_projection,
      unmatched_teams: data.unmatched_teams,
    };
    if (teams < 32 || data.players.length < 900) {
      return res.status(422).json({ error: 'contract data looks incomplete; not stored', ...summary });
    }
    if (req.query.dry !== '1') {
      await pool.query('INSERT INTO contract_snapshots (season, data) VALUES ($1, $2)', [season, data]);
      await pool.query('DELETE FROM contract_snapshots WHERE season = $1 AND id NOT IN (SELECT id FROM contract_snapshots WHERE season = $1 ORDER BY fetched_at DESC LIMIT 3)', [season]);
      invalidateContracts();
    }
    // Rebuild market valuations from the same contracts plus snap counts and
    // production. A failure here doesn't undo the contracts refresh.
    try {
      const vals = buildValuations(rows, await fetchMarketInputs(season), data, { season });
      summary.valuations = { players: Object.keys(vals.players).length, backtest: valuationMeta(vals).backtest };
      if (req.query.dry !== '1') {
        await pool.query('INSERT INTO valuation_snapshots (season, data) VALUES ($1, $2)', [season, vals]);
        await pool.query('DELETE FROM valuation_snapshots WHERE season = $1 AND id NOT IN (SELECT id FROM valuation_snapshots WHERE season = $1 ORDER BY built_at DESC LIMIT 3)', [season]);
        invalidateValuations();
      }
    } catch (e) {
      console.error('[sync/contracts] valuations', e);
      summary.valuations = { error: e.message };
    }
    res.json({ stored: req.query.dry !== '1', ...summary });
  } catch (e) {
    console.error('[sync/contracts]', e);
    res.status(500).json({ error: e.message });
  }
});

// GET/PUT /api/admin/cap-settings — the admin's salary cap projection for a
// season. Until the league sets the cap (usually February) this is labeled a
// projection everywhere it shows. PUT { cap_limit: null } clears it, falling
// back to OverTheCap's projection.
router.get('/cap-settings', async (req, res) => {
  const season = parseInt(req.query.year, 10) || CURRENT_DRAFT_YEAR;
  try {
    const data = await loadContracts(season);
    res.json({ season, admin: await getCapSettings(season), otc_cap_projection: data?.otc_cap_projection?.[season] ?? null, contracts_fetched_at: data?.fetched_at ?? null });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

router.put('/cap-settings', async (req, res) => {
  const season = parseInt(req.body?.season, 10) || CURRENT_DRAFT_YEAR;
  const raw = req.body?.cap_limit;
  const capLimit = raw == null || raw === '' ? null : Number(raw);
  if (capLimit != null && !(capLimit >= 150e6 && capLimit <= 600e6)) {
    return res.status(400).json({ error: 'cap_limit must be in dollars, between 150,000,000 and 600,000,000' });
  }
  const note = typeof req.body?.note === 'string' ? req.body.note.slice(0, 200) : null;
  try {
    const value = capLimit == null ? null : { cap_limit: capLimit, note, set_at: new Date().toISOString() };
    await pool.query(
      value
        ? `UPDATE draft_settings SET cap_settings = COALESCE(cap_settings, '{}'::jsonb) || jsonb_build_object($1::text, $2::jsonb) WHERE id = 1`
        : `UPDATE draft_settings SET cap_settings = COALESCE(cap_settings, '{}'::jsonb) - $1::text WHERE id = 1`,
      value ? [String(season), JSON.stringify(value)] : [String(season)]
    );
    res.json({ season, admin: await getCapSettings(season) });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

export default router;
