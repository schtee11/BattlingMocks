import { Router } from 'express';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { pool } from '../db/pool.js';
import { CURRENT_DRAFT_YEAR } from '../config.js';
import { requireAuth } from '../middleware/requireAuth.js';
import { validate } from '../middleware/validate.js';
import { renderShareCard } from '../lib/shareCard.js';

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

// ── Shared summaries ────────────────────────────────────────────────────
// The client computes the summary (the cap engine runs there); the server
// bounds it and serves it read-only. One link per save: sharing again
// refreshes the summary behind the same link.
const str = (n) => z.string().max(n);
const finite = z.number().finite();
const summary = z.object({
  v: z.literal(1),
  team,
  season: z.number().int().min(2000).max(2100),
  name: str(80),
  at: str(40),
  capLimit: finite.nullable(),
  before: z.object({ space: finite.nullable(), roster: z.number().int().min(0).max(200) }),
  after: z.object({ space: finite.nullable(), roster: z.number().int().min(0).max(200), dead: finite, nextYear: z.number().int(), nextCommitted: finite }),
  items: z.array(z.object({
    type: z.enum(['resign', 'tag', 'sign', 'release', 'restructure', 'extend', 'trade']),
    text: str(300),
    delta: finite,
  })).max(MAX_MOVES),
  draft: z.object({
    count: z.number().int().min(0).max(40),
    firstYear: finite,
    picks: z.array(z.object({ pick: z.number().int().min(1).max(300), round: z.number().int().min(1).max(7), name: str(80), pos: str(8) })).max(40),
    future: z.object({
      got: z.array(z.object({ year: z.number().int(), round: z.number().int().min(1).max(7), from: str(4) })).max(30),
      gave: z.array(z.object({ year: z.number().int(), round: z.number().int().min(1).max(7), to: str(4) })).max(30),
    }),
  }).nullable(),
  top: z.array(z.object({ name: str(80), pos: str(8), cap: finite })).max(8),
});

const shareLimit = rateLimit({
  windowMs: 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'too many requests, please wait a minute' },
});
const slugParam = validate({ params: z.object({ slug: z.string().regex(/^[A-Za-z0-9_-]{6,16}$/) }) });
const newSlug = () => randomBytes(6).toString('base64url');

// GET /api/offseasons/shared/:slug — public, read-only.
router.get('/shared/:slug', slugParam, async (req, res) => {
  try {
    const { rows } = await pool.query(
      'SELECT slug, team, season, summary, created_at, updated_at FROM offseason_shares WHERE slug = $1',
      [req.params.slug]
    );
    if (!rows[0]) return res.status(404).json({ error: 'not found' });
    res.json(rows[0]);
  } catch (e) {
    console.error('[offseasons:shared]', e);
    res.status(500).json({ error: 'server error' });
  }
});

// GET /api/offseasons/shared/:slug/card.png — the link's preview image.
// Cached per slug and version; an updated link gets a new image.
const cards = new Map(); // `${slug}:${updated_at}` → PNG buffer
const cardLimit = rateLimit({ windowMs: 60 * 1000, max: 30, standardHeaders: true, legacyHeaders: false, message: { error: 'too many requests' } });
router.get('/shared/:slug/card.png', cardLimit, slugParam, async (req, res) => {
  try {
    const { rows } = await pool.query('SELECT summary, updated_at FROM offseason_shares WHERE slug = $1', [req.params.slug]);
    if (!rows[0]) return res.status(404).json({ error: 'not found' });
    const k = `${req.params.slug}:${new Date(rows[0].updated_at).getTime()}`;
    let png = cards.get(k);
    if (!png) {
      png = await renderShareCard(rows[0].summary);
      cards.set(k, png);
      if (cards.size > 200) cards.delete(cards.keys().next().value);
    }
    res.set('Content-Type', 'image/png');
    res.set('Cache-Control', 'public, max-age=3600');
    res.set('Cross-Origin-Resource-Policy', 'cross-origin');
    res.send(png);
  } catch (e) {
    console.error('[offseasons:card]', e);
    res.status(500).json({ error: 'server error' });
  }
});

// ── Signed-out sharing ──────────────────────────────────────────────────
// Anyone can share a link without an account. The link holds the same fixed
// summary; there's no save or user behind it. Whoever made it gets a secret
// edit key (kept in their browser) to update or take it down; the server
// stores only the key's hash. Abuse limits: 5 links a minute and 20 a day
// per network, counted by a keyed hash of the IP address that is cleared
// after two days.
const anonShareLimit = rateLimit({
  windowMs: 60 * 1000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'too many links at once, please wait a minute' },
});
const ANON_DAILY_MAX = 20;
const sha256 = (v) => createHash('sha256').update(v).digest('hex');
const ipHash = (req) => sha256(`${req.ip || ''}|${process.env.JWT_SECRET || 'gmdesk'}`);
const newEditKey = () => randomBytes(18).toString('base64url');
function keyMatches(key, hash) {
  if (typeof key !== 'string' || !key || typeof hash !== 'string' || hash.length !== 64) return false;
  return timingSafeEqual(Buffer.from(sha256(key), 'hex'), Buffer.from(hash, 'hex'));
}
const editKey = z.string().min(10).max(64).regex(/^[A-Za-z0-9_-]+$/);

// POST /api/offseasons/shared { summary, slug?, key? } — create a signed-out
// link, or (with its slug and edit key) refresh its summary.
router.post('/shared', anonShareLimit, validate({ body: z.object({ summary, slug: z.string().regex(/^[A-Za-z0-9_-]{6,16}$/).optional(), key: editKey.optional() }) }), async (req, res) => {
  try {
    const body = JSON.stringify(req.body.summary);
    const { slug, key } = req.body;
    if (slug && key) {
      const { rows: [row] } = await pool.query('SELECT edit_key_hash FROM offseason_shares WHERE slug = $1 AND user_id IS NULL', [slug]);
      if (!row || !keyMatches(key, row.edit_key_hash)) return res.status(404).json({ error: 'not found' });
      const { rows } = await pool.query(
        'UPDATE offseason_shares SET summary = $2::jsonb, team = $3, season = $4, updated_at = NOW() WHERE slug = $1 RETURNING slug, updated_at',
        [slug, body, req.body.summary.team, req.body.summary.season]
      );
      return res.json({ ...rows[0], key });
    }

    const ip = ipHash(req);
    if (Math.random() < 0.05) {
      pool.query("UPDATE offseason_shares SET creator_ip_hash = NULL WHERE creator_ip_hash IS NOT NULL AND created_at < NOW() - INTERVAL '2 days'").catch(() => {});
    }
    const { rows: [{ n }] } = await pool.query(
      "SELECT COUNT(*)::int AS n FROM offseason_shares WHERE user_id IS NULL AND creator_ip_hash = $1 AND created_at > NOW() - INTERVAL '1 day'",
      [ip]
    );
    if (n >= ANON_DAILY_MAX) return res.status(429).json({ error: 'daily limit for links reached; sign in to share more' });

    const newKey = newEditKey();
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const { rows } = await pool.query(
          `INSERT INTO offseason_shares (slug, save_id, user_id, team, season, summary, edit_key_hash, creator_ip_hash)
           VALUES ($1, NULL, NULL, $2, $3, $4::jsonb, $5, $6)
           RETURNING slug, updated_at`,
          [newSlug(), req.body.summary.team, req.body.summary.season, body, sha256(newKey), ip]
        );
        return res.status(201).json({ ...rows[0], key: newKey });
      } catch (e) {
        if (e.code === '23505' && /pkey/.test(e.constraint || '')) continue; // slug collision: try another
        throw e;
      }
    }
    res.status(500).json({ error: 'could not create a link' });
  } catch (e) {
    console.error('[offseasons:anon-share]', e);
    res.status(500).json({ error: 'server error' });
  }
});

// DELETE /api/offseasons/shared/:slug (header X-Share-Key) — take a
// signed-out link down.
router.delete('/shared/:slug', anonShareLimit, slugParam, async (req, res) => {
  try {
    const key = req.get('x-share-key');
    const { rows: [row] } = await pool.query('SELECT edit_key_hash FROM offseason_shares WHERE slug = $1 AND user_id IS NULL', [req.params.slug]);
    if (!row || !keyMatches(key, row.edit_key_hash)) return res.status(404).json({ error: 'not found' });
    await pool.query('DELETE FROM offseason_shares WHERE slug = $1 AND user_id IS NULL', [req.params.slug]);
    res.status(204).end();
  } catch (e) {
    console.error('[offseasons:anon-unshare]', e);
    res.status(500).json({ error: 'server error' });
  }
});

// GET /api/offseasons/:id/share — the save's link, if it has one.
router.get('/:id/share', requireAuth, idParam, async (req, res) => {
  try {
    const { rows } = await pool.query('SELECT slug, updated_at FROM offseason_shares WHERE save_id = $1 AND user_id = $2', [req.params.id, req.userId]);
    res.json(rows[0] || null);
  } catch (e) {
    console.error('[offseasons:share-get]', e);
    res.status(500).json({ error: 'server error' });
  }
});

// POST /api/offseasons/:id/share — create the link, or refresh its summary.
router.post('/:id/share', shareLimit, requireAuth, idParam, validate({ body: z.object({ summary }) }), async (req, res) => {
  try {
    const { rows: [save] } = await pool.query('SELECT id, team, season FROM offseason_saves WHERE id = $1 AND user_id = $2', [req.params.id, req.userId]);
    if (!save) return res.status(404).json({ error: 'not found' });
    if (req.body.summary.team !== save.team) return res.status(400).json({ error: 'summary is for a different team' });
    const body = JSON.stringify(req.body.summary);
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const { rows } = await pool.query(
          `INSERT INTO offseason_shares (slug, save_id, user_id, team, season, summary) VALUES ($1, $2, $3, $4, $5, $6::jsonb)
           ON CONFLICT (save_id) DO UPDATE SET summary = EXCLUDED.summary, updated_at = NOW()
           RETURNING slug, updated_at`,
          [newSlug(), save.id, req.userId, save.team, save.season, body]
        );
        return res.json(rows[0]);
      } catch (e) {
        if (e.code === '23505' && /pkey/.test(e.constraint || '')) continue; // slug collision: try another
        throw e;
      }
    }
    res.status(500).json({ error: 'could not create a link' });
  } catch (e) {
    console.error('[offseasons:share]', e);
    res.status(500).json({ error: 'server error' });
  }
});

// DELETE /api/offseasons/:id/share — take the link down.
router.delete('/:id/share', requireAuth, idParam, async (req, res) => {
  try {
    await pool.query('DELETE FROM offseason_shares WHERE save_id = $1 AND user_id = $2', [req.params.id, req.userId]);
    res.status(204).end();
  } catch (e) {
    console.error('[offseasons:share-delete]', e);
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
