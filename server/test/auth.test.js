import { test } from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';

process.env.JWT_SECRET = 'test-secret-for-auth-tests';

const {
  requireAuth,
  optionalAuth,
  signAccessToken,
  signRefreshToken,
  signPurposeToken,
  verifyTyped,
  TOKEN_TYPES,
  ACCESS_COOKIE,
  REFRESH_COOKIE,
} = await import('../src/middleware/requireAuth.js');
const { safeEqual } = await import('../src/middleware/adminAuth.js');

const USER = '11111111-2222-3333-4444-555555555555';

function fakeReq({ cookies = {}, bearer = null } = {}) {
  return {
    cookies,
    get(name) {
      return name.toLowerCase() === 'authorization' && bearer ? `Bearer ${bearer}` : undefined;
    },
  };
}

function fakeRes() {
  return {
    statusCode: 200,
    body: null,
    cookies: {},
    status(code) { this.statusCode = code; return this; },
    json(b) { this.body = b; return this; },
    cookie(name, value) { this.cookies[name] = value; return this; },
  };
}

function run(mw, req) {
  const res = fakeRes();
  let called = false;
  mw(req, res, () => { called = true; });
  return { res, called, userId: req.userId };
}

test('an access token signs in, from the cookie or a Bearer header', () => {
  const access = signAccessToken(USER);
  assert.equal(run(requireAuth, fakeReq({ cookies: { [ACCESS_COOKIE]: access } })).userId, USER);
  assert.equal(run(requireAuth, fakeReq({ bearer: access })).userId, USER);
});

test('a refresh token sent as a Bearer header is refused', () => {
  const refresh = signRefreshToken(USER);
  const { res, called } = run(requireAuth, fakeReq({ bearer: refresh }));
  assert.equal(called, false);
  assert.equal(res.statusCode, 401);
});

test('a refresh token in the access cookie is refused', () => {
  const refresh = signRefreshToken(USER);
  const { called } = run(requireAuth, fakeReq({ cookies: { [ACCESS_COOKIE]: refresh } }));
  assert.equal(called, false);
});

test('the refresh cookie still renews an expired session and sets a new access cookie', () => {
  const refresh = signRefreshToken(USER);
  const { called, userId, res } = run(requireAuth, fakeReq({ cookies: { [REFRESH_COOKIE]: refresh } }));
  assert.equal(called, true);
  assert.equal(userId, USER);
  assert.ok(verifyTyped(res.cookies[ACCESS_COOKIE], TOKEN_TYPES.access));
});

test('an access token in the refresh cookie does not renew', () => {
  const access = signAccessToken(USER);
  const { called } = run(requireAuth, fakeReq({ cookies: { [REFRESH_COOKIE]: access } }));
  assert.equal(called, false);
});

test('one-time codes, OAuth state and link tickets are not access tokens', () => {
  for (const type of [TOKEN_TYPES.exchange, TOKEN_TYPES.oauthState, TOKEN_TYPES.link]) {
    const t = signPurposeToken({ sub: USER }, type, 60);
    assert.equal(run(requireAuth, fakeReq({ bearer: t })).called, false, type);
    assert.equal(verifyTyped(t, TOKEN_TYPES.access), null, type);
    assert.ok(verifyTyped(t, type), type);
  }
});

test('short-lived untyped legacy access tokens pass; long-lived ones do not', () => {
  const short = jwt.sign({ sub: USER }, process.env.JWT_SECRET, { expiresIn: '15m' });
  const long = jwt.sign({ sub: USER }, process.env.JWT_SECRET, { expiresIn: '7d' });
  assert.ok(verifyTyped(short, TOKEN_TYPES.access));
  assert.equal(verifyTyped(long, TOKEN_TYPES.access), null);
  assert.equal(verifyTyped(short, TOKEN_TYPES.refresh), null);
});

test('tokens signed with another secret are refused', () => {
  const forged = jwt.sign({ sub: USER, type: 'access' }, 'not-the-secret', { expiresIn: '15m' });
  assert.equal(verifyTyped(forged, TOKEN_TYPES.access), null);
});

test('expired tokens are refused', () => {
  const expired = jwt.sign({ sub: USER, type: 'access', exp: Math.floor(Date.now() / 1000) - 10 }, process.env.JWT_SECRET);
  assert.equal(verifyTyped(expired, TOKEN_TYPES.access), null);
});

test('optional auth ignores refresh tokens', () => {
  const req = fakeReq({ bearer: signRefreshToken(USER) });
  const { called, userId } = run(optionalAuth, req);
  assert.equal(called, true);
  assert.equal(userId, undefined);
});

test('the admin key compare matches only the exact key', () => {
  assert.equal(safeEqual('s3cret-key', 's3cret-key'), true);
  assert.equal(safeEqual('s3cret-key', 's3cret-kez'), false);
  assert.equal(safeEqual('s3cret', 's3cret-key'), false);
  assert.equal(safeEqual('', 's3cret-key'), false);
  assert.equal(safeEqual(undefined, 's3cret-key'), false);
});
