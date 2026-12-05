import express, { Router } from 'express';
import { createHash } from 'node:crypto';
import rateLimit from 'express-rate-limit';
import { pool } from '../db/pool.js';

// First-party usage counts and error reports. Nothing here identifies a
// person: no cookies, no user ids, no IP addresses stored. A page view is a
// count per day, path and referring site; an error is grouped by its message
// and where it happened. Read them from the admin panel or with SQL:
//   SELECT path, SUM(views) FROM page_views WHERE day > NOW() - INTERVAL '7 days' GROUP BY 1 ORDER BY 2 DESC;
//   SELECT message, path, count, last_seen FROM client_errors ORDER BY last_seen DESC LIMIT 50;

const router = Router();

// The app sends reports as text/plain so the browser skips the CORS
// preflight (one request per report instead of two). Parse that here.
router.use(express.text({ type: 'text/plain', limit: '16kb' }));
router.use((req, _res, next) => {
  if (typeof req.body === 'string') {
    try { req.body = JSON.parse(req.body); } catch { req.body = {}; }
  }
  next();
});

const viewLimit = rateLimit({ windowMs: 60 * 1000, max: 60, standardHeaders: true, legacyHeaders: false, message: { error: 'too many requests' } });
const errorLimit = rateLimit({ windowMs: 60 * 1000, max: 20, standardHeaders: true, legacyHeaders: false, message: { error: 'too many requests' } });

// Paths are reduced to their route shape so a shared link's slug or a query
// string never lands in the table: /o/abc123 → /o/:slug.
export function normalizePath(raw) {
  if (typeof raw !== 'string') return null;
  let p = raw.split(/[?#]/)[0].trim();
  if (!p.startsWith('/')) return null;
  p = p.replace(/\/+$/, '') || '/';
  if (/^\/o\/[^/]+/.test(p)) return '/o/:slug';
  if (p.length > 120) return null;
  if (!/^[A-Za-z0-9/_-]*$/.test(p)) return null;
  return p;
}

// Only the referring site's host is kept, never the full address. Visits
// from our own site count as direct.
export function referrerHost(raw, ownHosts = []) {
  if (typeof raw !== 'string' || !raw) return '';
  try {
    const host = new URL(raw).hostname.toLowerCase().replace(/^www\./, '');
    if (!host || ownHosts.includes(host)) return '';
    return host.slice(0, 120);
  } catch {
    return '';
  }
}

function ownHosts() {
  return (process.env.FRONTEND_URL || '')
    .split(',')
    .map((s) => { try { return new URL(s.trim()).hostname.toLowerCase().replace(/^www\./, ''); } catch { return null; } })
    .filter(Boolean);
}

const BOT_UA = /bot|crawl|spider|slurp|preview|facebookexternalhit|embedly|headless|lighthouse/i;

// POST /api/t/view { path, ref }
router.post('/view', viewLimit, async (req, res) => {
  res.status(204).end();
  try {
    if (BOT_UA.test(req.get('user-agent') || '')) return;
    if (req.get('dnt') === '1' || req.get('sec-gpc') === '1') return;
    const path = normalizePath(req.body?.path);
    if (!path) return;
    const ref = referrerHost(req.body?.ref, ownHosts());
    await pool.query(
      `INSERT INTO page_views (day, path, referrer_host, views) VALUES (CURRENT_DATE, $1, $2, 1)
       ON CONFLICT (day, path, referrer_host) DO UPDATE SET views = page_views.views + 1`,
      [path, ref]
    );
  } catch (e) {
    console.error('[telemetry:view]', e.message);
  }
});

const clip = (v, n) => (typeof v === 'string' ? v.slice(0, n) : null);

// POST /api/t/error { message, source, stack, path, release }
router.post('/error', errorLimit, async (req, res) => {
  res.status(204).end();
  try {
    const message = clip(req.body?.message, 500);
    if (!message) return;
    const source = clip(req.body?.source, 300);
    const stack = clip(req.body?.stack, 4000);
    const path = normalizePath(req.body?.path) || null;
    const release = clip(req.body?.release, 40);
    const fingerprint = createHash('sha256').update(`${message}|${source || ''}|${(stack || '').split('\n')[1] || ''}`).digest('hex');
    await pool.query(
      `INSERT INTO client_errors (fingerprint, message, source, stack, path, release) VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (fingerprint) DO UPDATE SET count = client_errors.count + 1, last_seen = NOW(),
         path = EXCLUDED.path, release = COALESCE(EXCLUDED.release, client_errors.release)`,
      [fingerprint, message, source, stack, path, release]
    );
  } catch (e) {
    console.error('[telemetry:error]', e.message);
  }
});

export default router;
