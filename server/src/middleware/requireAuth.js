import jwt from 'jsonwebtoken';

const SECRET = () => process.env.JWT_SECRET;

// Cookie names. Access token is short-lived; refresh token is long-lived.
export const ACCESS_COOKIE = 'mds_access';
export const REFRESH_COOKIE = 'mds_refresh';

// Token lifetimes
export const ACCESS_TTL = '15m';
export const REFRESH_TTL = '7d';

// Every token carries a `type`, and every check names the type it expects,
// so a token minted for one job can't be used for another: a refresh token
// is not an access token, and the one-time sign-in code or OAuth state is
// neither.
export const TOKEN_TYPES = Object.freeze({
  access: 'access',
  refresh: 'refresh',
  exchange: 'exchange', // one-time code the sign-in callback hands the browser
  oauthState: 'oauth_state', // CSRF state for the OAuth round trip
  link: 'link', // short-lived ticket to start linking a provider
});

// Mint a signed JWT for the given user id.
export function signAccessToken(userId) {
  return jwt.sign({ sub: userId, type: TOKEN_TYPES.access }, SECRET(), { expiresIn: ACCESS_TTL });
}

export function signRefreshToken(userId) {
  return jwt.sign({ sub: userId, type: TOKEN_TYPES.refresh }, SECRET(), { expiresIn: REFRESH_TTL });
}

// Short-lived, single-purpose token (exchange code, OAuth state, link ticket).
export function signPurposeToken(payload, type, expiresIn) {
  return jwt.sign({ ...payload, type }, SECRET(), { expiresIn });
}

// Verify a token string and return the payload if it is valid and of the
// expected type; otherwise null. Access tokens minted before types were
// added carry no type; they are accepted as access tokens until they expire
// (15 minutes), and never as anything else.
export function verifyTyped(token, type) {
  if (!token || typeof token !== 'string') return null;
  const secret = SECRET();
  if (!secret) return null;
  let payload;
  try {
    payload = jwt.verify(token, secret);
  } catch {
    return null;
  }
  if (!payload || typeof payload !== 'object') return null;
  const actual = payload.type;
  if (actual === type) return payload;
  if (type === TOKEN_TYPES.access && actual === undefined) {
    // Only short-lived legacy tokens: never a long-lived untyped one.
    const life = (payload.exp ?? Infinity) - (payload.iat ?? 0);
    return life <= 15 * 60 ? payload : null;
  }
  return null;
}

// Cookie options. The frontend (Netlify) and API (Railway) are on different
// origins, so we need SameSite=None; Secure in production to allow cookies
// to be sent with cross-origin fetch requests (credentials: 'include').
// In development (localhost), SameSite=Lax is fine because both services
// share the same host, and Secure is omitted since localhost uses HTTP.
export function cookieOpts(maxAgeMs) {
  const isProd = process.env.NODE_ENV === 'production';
  return {
    httpOnly: true,
    secure: isProd,
    sameSite: isProd ? 'none' : 'lax',
    path: '/',
    maxAge: maxAgeMs,
  };
}

// Set both access and refresh cookies on the response.
export function setAuthCookies(res, userId) {
  const access = signAccessToken(userId);
  const refresh = signRefreshToken(userId);
  res.cookie(ACCESS_COOKIE, access, cookieOpts(15 * 60 * 1000));
  res.cookie(REFRESH_COOKIE, refresh, cookieOpts(7 * 24 * 60 * 60 * 1000));
  return { access, refresh };
}

// Set a fresh access cookie only (after a refresh).
export function setAccessCookie(res, access) {
  res.cookie(ACCESS_COOKIE, access, cookieOpts(15 * 60 * 1000));
}

// Clear auth cookies (sign-out).
export function clearAuthCookies(res) {
  res.clearCookie(ACCESS_COOKIE, { path: '/' });
  res.clearCookie(REFRESH_COOKIE, { path: '/' });
}

// Extract a Bearer token from the Authorization header (if present).
export function bearerToken(req) {
  const h = req.get('authorization');
  return h?.startsWith('Bearer ') ? h.slice(7) : null;
}

// Middleware: require a valid access token. Sets req.userId.
// Checks the access cookie first, then an Authorization: Bearer header, so
// mobile browsers that block cross-origin cookies (Safari ITP, private
// browsing) can still authenticate with a short-lived access token the app
// keeps in memory. Only access tokens are accepted here: a refresh token
// sent as a Bearer header is refused, and the client trades it for an access
// token at POST /api/auth/refresh instead.
// If the access token is expired but a valid refresh cookie exists, silently
// refreshes the access token and sets a new cookie.
export function requireAuth(req, res, next) {
  const candidates = [req.cookies?.[ACCESS_COOKIE], bearerToken(req)].filter(Boolean);
  for (const token of candidates) {
    const payload = verifyTyped(token, TOKEN_TYPES.access);
    if (payload?.sub) {
      req.userId = payload.sub;
      return next();
    }
  }

  // Access token expired or missing: try the refresh cookie.
  const refreshToken = req.cookies?.[REFRESH_COOKIE];
  if (refreshToken) {
    const payload = verifyTyped(refreshToken, TOKEN_TYPES.refresh);
    if (payload?.sub) {
      req.userId = payload.sub;
      // Mint a fresh access token so the next request doesn't need refresh.
      setAccessCookie(res, signAccessToken(payload.sub));
      return next();
    }
  }

  return res.status(401).json({ error: 'authentication required' });
}

// Middleware: optional auth. Populates req.userId if a valid access token
// exists, but does not reject unauthenticated requests.
export function optionalAuth(req, _res, next) {
  const candidates = [req.cookies?.[ACCESS_COOKIE], bearerToken(req)].filter(Boolean);
  for (const token of candidates) {
    const payload = verifyTyped(token, TOKEN_TYPES.access);
    if (payload?.sub) {
      req.userId = payload.sub;
      break;
    }
  }
  next();
}
