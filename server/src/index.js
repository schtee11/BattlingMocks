import express from 'express';
import { startRefreshSchedule } from './services/refresh.js';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import rateLimit from 'express-rate-limit';
import dotenv from 'dotenv';
import players from './routes/players.js';
import users from './routes/users.js';
import mocks from './routes/mocks.js';
import leaderboard from './routes/leaderboard.js';
import admin from './routes/admin/index.js';
import draftOrder from './routes/draftOrder.js';
import stats from './routes/stats.js';
import actuals from './routes/actuals.js';
import auth from './routes/auth.js';
import teamMocks from './routes/teamMocks.js';
import draftSessions from './routes/draftSessions.js';
import tradeValues from './routes/tradeValues.js';
import imageProxy from './routes/imageProxy.js';
import teams from './routes/teams.js';
import predictive from './routes/predictive.js';
import analytics from './routes/analytics.js';
import boards from './routes/boards.js';
import predictionMocks from './routes/predictionMocks.js';
import offseasons from './routes/offseasons.js';
import telemetry from './routes/telemetry.js';
import { adminFailureLimit } from './middleware/adminAuth.js';
import { pool } from './db/pool.js';
import { CURRENT_DRAFT_YEAR } from './config.js';

dotenv.config();

const app = express();

// Trust the first reverse proxy (Railway / Render / etc.) so that
// express-rate-limit reads the real client IP from X-Forwarded-For
// instead of always seeing the proxy's IP. Without this, rate-limit
// throws ERR_ERL_UNEXPECTED_X_FORWARDED_FOR on every request.
app.set('trust proxy', 1);

app.use(express.json({ limit: '1mb' }));
app.use(cookieParser());

// Global rate limiter: 100 requests per minute per IP.
// Excludes the image proxy — loading a page with 50 board rows can easily
// issue 50+ proxy GETs, and they're cheap (served with long-lived
// Cache-Control, whitelisted to ESPN CDN only). Counting them toward the
// 100/min budget would starve the real API calls and surface as the
// "Load failed" fetch error on mobile.
app.use(
  rateLimit({
    windowMs: 60 * 1000,
    max: 100,
    standardHeaders: true,
    legacyHeaders: false,
    skip: (req) => req.path.startsWith('/api/proxy/image'),
    message: { error: 'too many requests, please try again later' },
  })
);

// CORS: accept FRONTEND_URL as a comma-separated list. Local dev + prod can
// coexist. In production, CORS rejects all origins if FRONTEND_URL is not set.
const allowedOrigins = (process.env.FRONTEND_URL || '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

const isProd = process.env.NODE_ENV === 'production';
if (isProd && allowedOrigins.length === 0) {
  console.warn('[cors] WARNING: FRONTEND_URL is not set in production — all cross-origin requests will be rejected');
}

app.use(
  cors({
    origin(origin, cb) {
      // Allow curl/Postman (no origin) and anything in the allow-list
      if (!origin) return cb(null, true);
      if (allowedOrigins.length === 0) {
        // In production, reject unknown origins. In dev, allow all.
        if (isProd) return cb(new Error(`Origin ${origin} not allowed by CORS (FRONTEND_URL not configured)`));
        return cb(null, true);
      }
      if (allowedOrigins.includes(origin)) return cb(null, true);
      return cb(new Error(`Origin ${origin} not allowed by CORS`));
    },
    credentials: true,
  })
);

app.get('/health', async (_req, res) => {
  try {
    await pool.query('SELECT 1');
    res.json({ ok: true });
  } catch {
    res.status(500).json({ ok: false });
  }
});

// Build stamp — lets us verify which revision is live by hitting /version
const BUILD_STAMP = {
  started_at: new Date().toISOString(),
  git_sha: process.env.RAILWAY_GIT_COMMIT_SHA || process.env.GIT_COMMIT || 'unknown',
};
app.get('/version', (_req, res) => res.json(BUILD_STAMP));

// Request-level log for production diagnostics. Writes to stdout which
// Railway tails into the deployment logs, so every hit (including the
// failing POST /api/team-mocks) should surface here.
// Sign-in URLs carry one-time codes and tickets in the query string, so
// they're logged without it.
app.use((req, _res, next) => {
  const url = req.originalUrl.startsWith('/api/auth') ? req.originalUrl.split('?')[0] : req.originalUrl;
  console.log(`[req] ${req.method} ${url}`);
  next();
});

// Public read of the algo-config blob. Returns the stored overrides only —
// the client merges with its own ALGO_DEFAULTS so old fields always have a
// fallback value even before an admin has touched the panel.
app.get('/api/algo-config', async (_req, res) => {
  try {
    const { rows } = await pool.query(
      'SELECT COALESCE(algo_config, \'{}\'::jsonb) AS algo_config FROM draft_settings WHERE id = 1'
    );
    res.json(rows[0]?.algo_config ?? {});
  } catch (e) {
    console.error('[algo-config]', e);
    res.status(500).json({ error: 'server error' });
  }
});

app.get('/api/settings', async (_req, res) => {
  try {
    const { rows } = await pool.query('SELECT * FROM draft_settings WHERE id = 1');
    const { rows: countRows } = await pool.query(
      "SELECT COUNT(*)::int AS c FROM mocks WHERE mock_type = 'round1' AND draft_year = $1",
      [CURRENT_DRAFT_YEAR]
    );
    // draft_year comes from config (the deploy's source of truth) rather than
    // the settings row, so the client never shows a stale season mid-deploy.
    res.json({ ...rows[0], draft_year: CURRENT_DRAFT_YEAR, mock_count: countRows[0].c });
  } catch (e) {
    console.error('[settings]', e);
    res.status(500).json({ error: 'server error' });
  }
});

app.use('/api/players', players);
app.use('/api/users', users);
app.use('/api/mocks', mocks);
app.use('/api/leaderboard', leaderboard);
app.use('/api/admin', adminFailureLimit, admin);
app.use('/api/draft-order', draftOrder);
app.use('/api/stats', stats);
app.use('/api/actual-picks', actuals);
app.use('/api/auth', auth);
app.use('/api/team-mocks', teamMocks);
app.use('/api/draft-sessions', draftSessions);
app.use('/api/trade-values', tradeValues);
app.use('/api/proxy/image', imageProxy);
app.use('/api/teams', teams);
app.use('/api/predictive', predictive);
app.use('/api/analytics', analytics);
app.use('/api/boards', boards);
app.use('/api/prediction-mocks', predictionMocks);
app.use('/api/offseasons', offseasons);
app.use('/api/t', telemetry);

// Catch-all 404 — log the path so Railway deploy logs show exactly what
// route missed. Critical for debugging the "POST /api/team-mocks 404"
// deployment issue.
app.use((req, res) => {
  console.warn(`[404] ${req.method} ${req.originalUrl}`);
  res.status(404).json({ error: 'not found', path: req.originalUrl });
});

// Consistent error fallback
app.use((err, _req, res, _next) => {
  console.error('[error]', err);
  res.status(err.status || 500).json({ error: err.message || 'server error' });
});

const PORT = process.env.PORT || 3001;
app.listen(PORT, () => {
  // Weekly contracts + valuations refresh (services/refresh.js).
  startRefreshSchedule();
  console.log(`[server] ══════════════════════════════════════════`);
  console.log(`[server] listening on :${PORT}`);
  console.log(`[server] started at ${BUILD_STAMP.started_at}`);
  console.log(`[server] git sha    ${BUILD_STAMP.git_sha}`);
  // Dump registered routes. Wrapped in try/catch so a route-dump bug can
  // never crash the listen callback.
  try {
    const registered = [];
    for (const layer of app._router?.stack || []) {
      if (layer.name === 'router' && layer.regexp) {
        const base = layer.regexp.toString()
          .replace('/^\\', '')
          .replace('\\/?(?=\\/|$)/i', '')
          .replace(/\\\//g, '/');
        for (const r of layer.handle.stack || []) {
          if (r.route) {
            const method = Object.keys(r.route.methods)[0]?.toUpperCase();
            registered.push(`${method} ${base}${r.route.path}`);
          }
        }
      }
    }
    console.log(`[server] ${registered.length} routes registered`);
    for (const r of registered.sort()) console.log(`  ${r}`);
  } catch (e) {
    console.warn('[server] route dump failed:', e.message);
  }
  console.log(`[server] ══════════════════════════════════════════`);
});
