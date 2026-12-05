import { API_BASE } from './api.js';

// First-party usage counts and error reports, sent to GM Desk's own server.
// No cookies, no third-party scripts, no user ids. A page view sends only
// the path and the referring site; the server reduces paths to their route
// (a shared link's slug is never stored) and keeps the referrer's host only.
// Browsers that send Do Not Track or Global Privacy Control are not counted.
//
// Reports go as text/plain with keepalive so they skip the CORS preflight
// and survive the page closing. Failures are ignored: telemetry must never
// break the app.

const RELEASE = import.meta.env.VITE_RELEASE || null;
const MAX_ERRORS_PER_PAGE_LOAD = 10;
const sentErrors = new Set();

function enabled() {
  if (typeof window === 'undefined' || typeof fetch === 'undefined') return false;
  if (import.meta.env.MODE === 'test') return false;
  // Local development doesn't count.
  if (/^(localhost|127\.0\.0\.1)$/.test(window.location.hostname)) return false;
  return true;
}

function privacySignal() {
  try {
    return navigator.doNotTrack === '1' || window.doNotTrack === '1' || navigator.globalPrivacyControl === true;
  } catch {
    return false;
  }
}

function send(path, payload) {
  try {
    fetch(`${API_BASE}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain' },
      body: JSON.stringify(payload),
      keepalive: true,
      credentials: 'omit',
    }).catch(() => {});
  } catch {
    // ignore
  }
}

let lastPath = null;

// Count one page view. Call on every route change.
export function trackPageView(pathname) {
  if (!enabled() || privacySignal()) return;
  if (pathname === lastPath) return;
  // The first view carries the referring site; later in-app moves don't.
  const ref = lastPath == null ? document.referrer || '' : '';
  lastPath = pathname;
  send('/api/t/view', { path: pathname, ref });
}

// Report an error once per page load (by message), up to a small cap.
export function reportError(error, { source } = {}) {
  if (!enabled()) return;
  const message = String(error?.message || error || 'Unknown error').slice(0, 500);
  if (sentErrors.has(message) || sentErrors.size >= MAX_ERRORS_PER_PAGE_LOAD) return;
  sentErrors.add(message);
  send('/api/t/error', {
    message,
    source: source ? String(source).slice(0, 300) : null,
    stack: error?.stack ? String(error.stack).slice(0, 4000) : null,
    path: window.location.pathname,
    release: RELEASE,
  });
}

let installed = false;

// Catch errors nothing else handled: script errors and rejected promises.
export function installErrorReporting() {
  if (installed || typeof window === 'undefined') return;
  installed = true;
  window.addEventListener('error', (e) => {
    // Resource load failures (a broken image) have no error object; skip them.
    if (!e.error && !e.message) return;
    reportError(e.error || e.message, { source: e.filename ? `${e.filename}:${e.lineno}:${e.colno}` : null });
  });
  window.addEventListener('unhandledrejection', (e) => {
    reportError(e.reason instanceof Error ? e.reason : String(e.reason), { source: 'unhandledrejection' });
  });
}
