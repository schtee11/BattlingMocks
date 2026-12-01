import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../db/pool.js';
import { CURRENT_DRAFT_YEAR } from '../config.js';
import { requireAuth } from '../middleware/requireAuth.js';
import { validate } from '../middleware/validate.js';

// Offseason saves (GM Desk Phase 2). The server stores each save's move log
// as-is; the cap math runs in the client by replaying the log over the
// season's contracts. Validation here keeps the log well formed and bounded.

const router = Router();
const MAX_SAVES = 30;
const MAX_MOVES = 300;

const money = z.number().finite().min(0).max(1_000_000_000);
const key = z.union([z.string().max(120), z.number().int()]);
const tradePick = z.object({ pick: z.number().int().min(1).max(300), round: z.number().int().min(1).max(7) });
// A player traded for is stored with his contract, so the log replays
// without the other team's data.
const tradedPlayer = z.looseObject({
  id: key.nullable().optional(),
  name: z.string().trim().min(1).max(80),
  pos: z.string().max(8),
  lastYear: z.number().int().min(2000).max(2100),
  cap: z.record(z.string().regex(/^\d{4}$/), z.record(z.string(), z.number().finite())),
});
const move = z.discriminatedUnion('type', [
  z.object({ type: z.literal('release'), player: key, postJune1: z.boolean().optional() }),
  z.object({ type: z.literal('restructure'), player: key, amount: money }),
  z.object({ type: z.literal('extend'), player: key, years: z.number().int().min(1).max(6), apy: money, bonus: money, gtd: money.optional(), convert: z.boolean().optional() }),
  z.object({ type: z.literal('resign'), player: key, years: z.number().int().min(1).max(6), apy: money, bonus: money, gtd: money.optional() }),
  z.object({ type: z.literal('tag'), player: key }),
  z.object({
    type: z.literal('draft'),
    picks: z.array(z.object({
      pick: z.number().int().min(1).max(300),
      round: z.number().int().min(1).max(7),
      name: z.string().trim().min(1).max(80),
      pos: z.string().max(8),
      prospect: key.optional(),
    })).min(1).max(40),
    future: z.object({
      got: z.array(z.object({ year: z.number().int().min(2000).max(2100), round: z.number().int().min(1).max(7), from: z.string().max(4) })).max(30),
      gave: z.array(z.object({ year: z.number().int().min(2000).max(2100), round: z.number().int().min(1).max(7), to: z.string().max(4) })).max(30),
    }).optional(),
  }),
  z.object({
    type: z.literal('sign'),
    player: z.looseObject({ id: key.nullable().optional(), name: z.string().trim().min(1).max(80), pos: z.string().max(8) }),
    years: z.number().int().min(1).max(6), apy: money, bonus: money, gtd: money.optional(),
    day: z.number().int().min(0).max(30).optional(),
  }),
  z.object({ type: z.literal('fa_day'), day: z.number().int().min(1).max(30) }),
  z.object({
    type: z.literal('trade'),
    partner: z.string().regex(/^[A-Z]{2,3}$/),
    send: z.object({ players: z.array(key).max(12), picks: z.array(tradePick).max(20) }),
    receive: z.object({ players: z.array(tradedPlayer).max(12), picks: z.array(tradePick).max(20) }),
  }),
]).and(z.object({ at: z.string().max(40).optional() }).passthrough());

// What the save looked like when last written, so reopening it after a
// contract data update can show what changed: the starting roster (key →
// name) and cap space, and the result (cap space, moves skipped).
const snapshot = z.object({
  at: z.string().max(40),
  base: z.object({ space: z.number().finite(), players: z.record(z.string().max(120), z.string().max(80)) }),
  result: z.object({ space: z.number().finite(), moves: z.number().int().min(0).max(MAX_MOVES).optional(), skipped: z.array(z.number().int().min(0)).max(MAX_MOVES) }),
}).refine((s) => Object.keys(s.base.players).length <= 200, 'too many players');

const team = z.string().regex(/^[A-Z]{2,3}$/);
const name = z.string().trim().min(1).max(80);
const idParam = validate({ params: z.object({ id: z.coerce.number().int().positive() }) });

const COLS = 'id, team, season, name, moves, snapshot, created_at, updated_at';
const SELECT = `SELECT ${COLS} FROM offseason_saves`;

// GET /api/offseasons?team=NYJ — the user's saves for the current season.
router.get('/', requireAuth, async (req, res) => {
  try {
    const t = typeof req.query.team === 'string' ? req.query.team.toUpperCase() : null;
    const params = [req.userId, CURRENT_DRAFT_YEAR];
    if (t) params.push(t);
    const { rows } = await pool.query(
      `${SELECT} WHERE user_id = $1 AND season = $2 ${t ? 'AND team = $3' : ''} ORDER BY updated_at DESC`,
      params
    );
    res.json(rows);
  } catch (e) {
    console.error('[offseasons:list]', e);
    res.status(500).json({ error: 'server error' });
  }
});

// POST /api/offseasons — create a save.
router.post('/', requireAuth, validate({ body: z.object({ team, name, moves: z.array(move).max(MAX_MOVES).optional(), snapshot: snapshot.optional() }) }), async (req, res) => {
  try {
    const { rows: [{ n }] } = await pool.query(
      'SELECT COUNT(*)::int AS n FROM offseason_saves WHERE user_id = $1 AND season = $2',
      [req.userId, CURRENT_DRAFT_YEAR]
    );
    if (n >= MAX_SAVES) return res.status(409).json({ error: `you can keep up to ${MAX_SAVES} offseasons; delete one first` });
    const { rows } = await pool.query(
      `INSERT INTO offseason_saves (user_id, team, season, name, moves, snapshot) VALUES ($1, $2, $3, $4, $5::jsonb, $6::jsonb)
       RETURNING ${COLS}`,
      [req.userId, req.body.team, CURRENT_DRAFT_YEAR, req.body.name, JSON.stringify(req.body.moves || []), req.body.snapshot ? JSON.stringify(req.body.snapshot) : null]
    );
    res.status(201).json(rows[0]);
  } catch (e) {
    console.error('[offseasons:create]', e);
    res.status(500).json({ error: 'server error' });
  }
});

// PUT /api/offseasons/:id — rename, replace the move log, and/or store a snapshot.
router.put('/:id', requireAuth, idParam, validate({ body: z.object({ name: name.optional(), moves: z.array(move).max(MAX_MOVES).optional(), snapshot: snapshot.optional() }) }), async (req, res) => {
  try {
    const { name: n, moves, snapshot: snap } = req.body;
    if (n === undefined && moves === undefined && snap === undefined) return res.status(400).json({ error: 'nothing to update' });
    const { rows } = await pool.query(
      `UPDATE offseason_saves
          SET name = COALESCE($3, name),
              moves = COALESCE($4::jsonb, moves),
              snapshot = COALESCE($5::jsonb, snapshot),
              updated_at = NOW()
        WHERE id = $1 AND user_id = $2
        RETURNING ${COLS}`,
      [req.params.id, req.userId, n ?? null, moves ? JSON.stringify(moves) : null, snap ? JSON.stringify(snap) : null]
    );
    if (!rows[0]) return res.status(404).json({ error: 'not found' });
    res.json(rows[0]);
  } catch (e) {
    console.error('[offseasons:update]', e);
    res.status(500).json({ error: 'server error' });
  }
});

// DELETE /api/offseasons/:id
router.delete('/:id', requireAuth, idParam, async (req, res) => {
  try {
    const { rowCount } = await pool.query('DELETE FROM offseason_saves WHERE id = $1 AND user_id = $2', [req.params.id, req.userId]);
    if (!rowCount) return res.status(404).json({ error: 'not found' });
    res.status(204).end();
  } catch (e) {
    console.error('[offseasons:delete]', e);
    res.status(500).json({ error: 'server error' });
  }
});

export default router;
