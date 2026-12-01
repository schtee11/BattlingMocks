// /o/:slug: serve the app as usual, with the shared plan's own title,
// description and preview image in the meta tags, so link unfurls in chat
// apps and social sites show the plan. Any failure serves the page unchanged.
import { injectMeta, shareMetaFor } from '../shared/shareMeta.js';

const FALLBACK_API = 'https://battlingmocks-production.up.railway.app';

export default async (request, context) => {
  const res = await context.next();
  const url = new URL(request.url);
  const slug = url.pathname.split('/')[2] || '';
  if (!/^[A-Za-z0-9_-]{6,16}$/.test(slug) || !(res.headers.get('content-type') || '').includes('text/html')) return res;
  try {
    const api = (Netlify.env.get('VITE_API_URL') || FALLBACK_API).replace(/\/$/, '');
    const r = await fetch(`${api}/api/offseasons/shared/${slug}`, { signal: AbortSignal.timeout(2500) });
    if (!r.ok) return res;
    const share = await r.json();
    const html = injectMeta(await res.text(), shareMetaFor(share, { origin: url.origin, api }));
    const headers = new Headers(res.headers);
    headers.delete('content-length');
    headers.set('cache-control', 'public, max-age=0, must-revalidate');
    return new Response(html, { status: res.status, headers });
  } catch {
    return res;
  }
};

export const config = { path: '/o/*' };
