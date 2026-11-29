#!/usr/bin/env node
// Post-build SEO prerender.
//
// Why: the site is a Vite SPA. First response from Netlify is the same
// index.html for every route, which means non-JS crawlers (Twitter,
// Facebook, LinkedIn, Slack, Discord, Bing, Pinterest, etc.) see the
// HOMEPAGE meta tags no matter what URL they fetch. That kills rich
// social previews and hurts search indexing.
//
// This script takes the built dist/index.html and, for each public route,
// writes dist/<route>/index.html with route-specific:
//   - <title>
//   - <meta name="description">
//   - <meta property="og:title" / og:description / og:url>
//   - <meta name="twitter:title" / twitter:description>
//   - <link rel="canonical">
//   - a BreadcrumbList JSON-LD block (appended for non-root routes)
//   - a <noscript> SEO fallback block inside #root so crawlers without
//     JS execution see real, keyword-rich content.
//
// Netlify serves existing static files before applying the SPA catch-all
// redirect, so /draft will resolve to /draft/index.html automatically.
// Client-side React Router takes over after hydration.

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const DIST = resolve(__dirname, '..', 'dist');
const ORIGIN = 'https://gmdesk.net';

// Route-to-SEO config. Every route indexed in the sitemap should appear
// here. Keep the keyword-targeted titles in sync with client/src/pages
// usePageMeta() calls; this config wins for non-JS crawlers, and the
// hook wins for JS-rendered users.
const ROUTES = [
  {
    path: '/',
    title: 'NFL Mock Draft Simulator and Offseason GM · GM Desk',
    description:
      'Run an NFL front office through the 2027 offseason: draft capital, team needs, the projected order with every traded pick, and a free 7-round mock draft simulator with trades.',
    h1: 'Run an NFL front office',
    body:
      'GM Desk is a free NFL front-office simulator for the 2027 offseason. Pick a franchise to see its draft capital, positional needs and the projected draft order with every traded pick, then run all seven rounds of its draft against CPU teams that draft for their own needs, with trades up and down.',
    breadcrumbs: null,
  },
  {
    path: '/team-mock',
    title: '7-Round NFL Mock Draft Simulator with Trades · GM Desk',
    description:
      'Free 7-round NFL mock draft simulator. Draft for any NFL team through all 7 rounds of the 2027 Draft, trade up or down with the Rich Hill value chart, and get a post-draft grade.',
    h1: '7-Round NFL Mock Draft Simulator with Trades',
    body:
      'Run a full 7-round NFL mock draft as any team on the live projected 2027 order. CPU teams weigh the consensus board against their own needs, positional value and position runs. Propose trades up or down at any pick, field offers when you are on the clock, and get a grade on value and need fit when the draft ends. Unlimited saves, no paywall.',
    breadcrumbs: [
      { name: 'Home', path: '/' },
      { name: 'Draft room', path: '/team-mock' },
    ],
  },
  {
    path: '/league',
    title: '2027 NFL Draft Order: Projected, All 7 Rounds · GM Desk',
    description:
      'Projected 2027 NFL draft order for all seven rounds, updated from current standings with every traded pick applied, plus each team’s needs and the consensus big board.',
    h1: '2027 NFL Draft Order',
    body:
      'The projected 2027 NFL draft order for all seven rounds, built from current standings with every traded pick applied. See which teams own multiple first-round picks, each team’s top needs, and the consensus big board. The official order, including compensatory picks, follows the Super Bowl.',
    breadcrumbs: [
      { name: 'Home', path: '/' },
      { name: 'Draft order', path: '/league' },
    ],
  },
  {
    path: '/my-board',
    title: 'My NFL Draft Big Board: 2027 Prospect Rankings · GM Desk',
    description:
      'Build your own 2027 NFL Draft big board. Start from the consensus rankings, reorder prospects your way, and draft from your board in the mock draft simulator.',
    h1: 'Build Your 2027 NFL Draft Big Board',
    body:
      'Rank 2027 NFL Draft prospects on your own big board. Start from the consensus board of more than 1,000 prospects, drag players into your preferred order, save your rankings to your account, and draft from your board in the draft room.',
    breadcrumbs: [
      { name: 'Home', path: '/' },
      { name: 'Big board', path: '/my-board' },
    ],
  },
  {
    path: '/guide',
    title: 'How to Run a 2027 NFL Mock Draft · GM Desk',
    description:
      'A guide to running a 2027 NFL mock draft for your team: reading draft capital and needs, trading up and down with the value chart, and using your own big board.',
    h1: 'How to run a 2027 NFL mock draft',
    body:
      'How to run a 2027 NFL team mock draft: start from your franchise’s draft capital and needs, draft for need while respecting positional value and position runs, trade with the Rich Hill value chart, and read the projected draft order correctly.',
    breadcrumbs: [
      { name: 'Home', path: '/' },
      { name: 'Mock draft guide', path: '/guide' },
    ],
  },
  {
    path: '/about',
    title: 'About GM Desk · NFL Front Office Simulator',
    description:
      'GM Desk is a free NFL front-office simulator: run any team’s 2027 draft on a live projected order, with trades, needs-aware CPU teams and your own big board.',
    h1: 'About GM Desk',
    body:
      'GM Desk puts you in an NFL front office. Pick a franchise, see its draft capital and needs, and run its draft against CPU teams that draft for their own rosters. Draft order comes from ESPN standings and traded picks recorded on Wikipedia; prospects from the NFL Mock Draft Database consensus board; team needs from ESPN depth charts. Free, no paywall, no data sold.',
    breadcrumbs: [
      { name: 'Home', path: '/' },
      { name: 'About', path: '/about' },
    ],
  },
  {
    path: '/join',
    title: 'Sign In · GM Desk',
    description:
      'Sign in to GM Desk with Discord or Google to save your mock drafts and big boards across devices.',
    h1: 'Sign in to GM Desk',
    body:
      'Sign in with Discord or Google to save your mock drafts and big boards across devices. Accounts are free and you can delete yours any time from settings.',
    breadcrumbs: [
      { name: 'Home', path: '/' },
      { name: 'Sign in', path: '/join' },
    ],
  },
];

function replaceTag(html, regex, replacement) {
  if (!regex.test(html)) {
    console.warn(`[seo-prerender] warning: pattern ${regex} not found`);
    return html;
  }
  return html.replace(regex, replacement);
}

function escapeAttr(s) {
  return String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
}

function escapeHtml(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function buildBreadcrumbJsonLd(breadcrumbs) {
  if (!breadcrumbs || breadcrumbs.length === 0) return '';
  const itemListElement = breadcrumbs.map((b, i) => ({
    '@type': 'ListItem',
    position: i + 1,
    name: b.name,
    item: `${ORIGIN}${b.path}`,
  }));
  const data = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement,
  };
  return `<script type="application/ld+json">${JSON.stringify(data)}</script>`;
}

function buildSeoFallbackBlock({ h1, body, breadcrumbs }) {
  // Visible crawler content. Hidden from sighted users once React hydrates
  // (it overwrites #root's children). Kept accessible and keyword-dense.
  const crumbs = (breadcrumbs || [])
    .map((b, i, arr) => {
      const isLast = i === arr.length - 1;
      return isLast
        ? `<span aria-current="page">${escapeHtml(b.name)}</span>`
        : `<a href="${escapeAttr(b.path)}">${escapeHtml(b.name)}</a>`;
    })
    .join(' › ');
  return `
    <div class="seo-fallback" style="max-width:72ch;margin:0 auto;padding:2rem 1rem;color:#e9eef5;font-family:Archivo,system-ui,sans-serif;line-height:1.6">
      ${crumbs ? `<nav aria-label="Breadcrumb" style="font-size:.85rem;opacity:.7;margin-bottom:1rem">${crumbs}</nav>` : ''}
      <h1 style="font-size:1.75rem;margin:0 0 1rem">${escapeHtml(h1)}</h1>
      <p>${escapeHtml(body)}</p>
      <p><a href="/team-mock">7-round mock draft simulator</a> · <a href="/league">2027 draft order</a> · <a href="/my-board">Big board</a> · <a href="/guide">Mock draft guide</a></p>
    </div>
  `.trim();
}

function prerender(route, template) {
  const url = `${ORIGIN}${route.path === '/' ? '/' : route.path}`;
  let html = template;

  html = replaceTag(html, /<title>[^<]*<\/title>/i, `<title>${escapeHtml(route.title)}</title>`);
  html = replaceTag(
    html,
    /<meta name="description"[^>]*>/i,
    `<meta name="description" content="${escapeAttr(route.description)}" />`,
  );
  html = replaceTag(
    html,
    /<link rel="canonical"[^>]*>/i,
    `<link rel="canonical" href="${escapeAttr(url)}" />`,
  );
  html = replaceTag(
    html,
    /<meta property="og:title"[^>]*>/i,
    `<meta property="og:title" content="${escapeAttr(route.title)}" />`,
  );
  html = replaceTag(
    html,
    /<meta property="og:description"[^>]*>/i,
    `<meta property="og:description" content="${escapeAttr(route.description)}" />`,
  );
  html = replaceTag(
    html,
    /<meta property="og:url"[^>]*>/i,
    `<meta property="og:url" content="${escapeAttr(url)}" />`,
  );
  html = replaceTag(
    html,
    /<meta name="twitter:title"[^>]*>/i,
    `<meta name="twitter:title" content="${escapeAttr(route.title)}" />`,
  );
  html = replaceTag(
    html,
    /<meta name="twitter:description"[^>]*>/i,
    `<meta name="twitter:description" content="${escapeAttr(route.description)}" />`,
  );

  // BreadcrumbList JSON-LD injected just before </head>
  const breadcrumbLd = buildBreadcrumbJsonLd(route.breadcrumbs);
  if (breadcrumbLd) {
    html = html.replace('</head>', `${breadcrumbLd}\n  </head>`);
  }

  // SEO fallback inside #root — React will replace this on hydrate
  const fallback = buildSeoFallbackBlock(route);
  html = html.replace('<div id="root"></div>', `<div id="root">${fallback}</div>`);

  return html;
}

function writeRoute(route, html) {
  const outDir = route.path === '/' ? DIST : resolve(DIST, route.path.replace(/^\//, ''));
  mkdirSync(outDir, { recursive: true });
  const outFile = resolve(outDir, 'index.html');
  writeFileSync(outFile, html, 'utf8');
  return outFile.replace(DIST, 'dist');
}

function main() {
  const templatePath = resolve(DIST, 'index.html');
  const template = readFileSync(templatePath, 'utf8');

  let rootOutput = '';
  for (const route of ROUTES) {
    const html = prerender(route, template);
    if (route.path === '/') {
      rootOutput = html;
      continue;
    }
    const written = writeRoute(route, html);
    console.log(`[seo-prerender] wrote ${written}`);
  }
  // Root overwrites the vite-produced dist/index.html so the SPA fallback
  // (and any unmatched route) still gets the homepage SEO block.
  writeFileSync(templatePath, rootOutput, 'utf8');
  console.log(`[seo-prerender] rewrote dist/index.html (root)`);
  console.log(`[seo-prerender] prerendered ${ROUTES.length} routes`);
}

main();
