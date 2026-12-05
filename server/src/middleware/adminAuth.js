import { createHash, timingSafeEqual } from 'node:crypto';
import rateLimit from 'express-rate-limit';
import { pool } from '../db/pool.js';
import { ACCESS_COOKIE, REFRESH_COOKIE, TOKEN_TYPES, bearerToken, verifyTyped } from './requireAuth.js';

// Admin authentication middleware. Supports two mechanisms:
//
// 1. JWT — the authenticated user must have is_admin=TRUE in the DB.
//    Preferred for browser-based admin sessions. Accepts an access token
//    (cookie or Bearer) or the refresh cookie, each checked for its type.
//
// 2. X-Admin-Key header — must match process.env.ADMIN_KEY. Kept as a
//    fallback for programmatic/CI access and backward compatibility. The
//    compare runs in constant time so the key can't be guessed byte by byte
//    from response timing.
//
// Either mechanism is sufficient; if both are present the key takes priority
// (cheaper — no DB lookup).

// Constant-time string compare. Hashing first gives both sides the same
// length, which timingSafeEqual requires, without leaking the key's length.
export function safeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const ha = createHash('sha256').update(a).digest();
  const hb = createHash('sha256').update(b).digest();
  return timingSafeEqual(ha, hb);
}

// Wrong keys and failed admin sign-ins are limited per IP: 20 failures in 15
// minutes, then a 15-minute wait. Successful requests don't count, so normal
// admin work is never slowed.
export const adminFailureLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  skipSuccessfulRequests: true,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'too many failed admin attempts, please wait 15 minutes' },
});

export async function adminAuth(req, res, next) {
  // Path 1: admin key (fast, no DB lookup)
  const headerKey = req.header('X-Admin-Key');
  if (headerKey && process.env.ADMIN_KEY && safeEqual(headerKey, process.env.ADMIN_KEY)) {
    return next();
  }

  // Path 2: JWT with is_admin check. Each token is checked for the type its
  // place calls for, so a refresh token can't pose as an access token.
  const candidates = [
    [req.cookies?.[ACCESS_COOKIE], TOKEN_TYPES.access],
    [bearerToken(req), TOKEN_TYPES.access],
    [req.cookies?.[REFRESH_COOKIE], TOKEN_TYPES.refresh],
  ];
  for (const [token, type] of candidates) {
    const payload = token ? verifyTyped(token, type) : null;
    if (!payload?.sub) continue;
    try {
      const { rows } = await pool.query('SELECT is_admin FROM users WHERE id = $1', [payload.sub]);
      if (rows[0]?.is_admin === true) {
        req.userId = payload.sub;
        return next();
      }
    } catch (e) {
      console.error('[adminAuth]', e);
      return res.status(500).json({ error: 'server error' });
    }
    break; // a valid token for a non-admin: no need to try the others
  }

  return res.status(401).json({ error: 'unauthorized' });
}
