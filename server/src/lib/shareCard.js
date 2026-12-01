// The preview image for a shared offseason (1200×630 PNG): the team's colors,
// the plan's name, cap space before and after, and the count of moves. Drawn
// with satori (layout → SVG) and resvg (SVG → PNG); no browser needed.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import satori from 'satori';
import { Resvg } from '@resvg/resvg-js';

const require = createRequire(import.meta.url);
const teams = JSON.parse(readFileSync(new URL('../data/nfl-teams.json', import.meta.url), 'utf8'));
const TEAM = Object.fromEntries(teams.map((t) => [t.id, t]));
const font = (w) => readFileSync(require.resolve(`@fontsource/archivo/files/archivo-latin-${w}-normal.woff`));
const FONTS = [
  { name: 'Archivo', data: font(400), weight: 400, style: 'normal' },
  { name: 'Archivo', data: font(700), weight: 700, style: 'normal' },
  { name: 'Archivo', data: font(800), weight: 800, style: 'normal' },
];

// Text color with enough contrast on the team color.
function lum(hex) {
  const c = String(hex).replace('#', '');
  const [r, g, b] = [0, 2, 4].map((i) => {
    const v = parseInt(c.slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

const money = (v) => {
  if (v == null || !Number.isFinite(v)) return '—';
  const a = Math.abs(v);
  const s = a >= 1e6 ? `$${(a / 1e6).toFixed(a >= 1e8 ? 0 : 1)}M` : `$${Math.round(a / 1e3)}K`;
  return v < 0 ? `${s} over` : s;
};

const KIND = { resign: 'kept', tag: 'kept', sign: 'signed', trade: 'trades', release: 'cap', restructure: 'cap', extend: 'cap' };
export function counts(s) {
  const n = { kept: 0, signed: 0, trades: 0, cap: 0 };
  for (const i of s.items || []) if (KIND[i.type]) n[KIND[i.type]]++;
  const parts = [];
  if (n.kept) parts.push(`${n.kept} kept`);
  if (n.signed) parts.push(`${n.signed} signed`);
  if (n.trades) parts.push(`${n.trades} trade${n.trades === 1 ? '' : 's'}`);
  if (n.cap) parts.push(`${n.cap} contract move${n.cap === 1 ? '' : 's'}`);
  if (s.draft) parts.push(`${s.draft.count} rookie${s.draft.count === 1 ? '' : 's'}`);
  return parts.join(' · ');
}

// Element helper in satori's object form (no JSX build step on the server).
const h = (type, style, ...children) => ({ type, props: { style: { display: 'flex', ...style }, children: children.flat().filter((c) => c != null && c !== false) } });

async function logoData(url) {
  if (!url) return null;
  try {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 2500);
    const r = await fetch(url, { signal: ctl.signal });
    clearTimeout(t);
    if (!r.ok) return null;
    return `data:image/png;base64,${Buffer.from(await r.arrayBuffer()).toString('base64')}`;
  } catch {
    return null;
  }
}

export async function renderShareCard(summary) {
  const t = TEAM[summary.team] || { city: '', name: summary.team, primaryColor: '#0c1118', secondaryColor: '#f2b705' };
  const bg = t.primaryColor;
  const ink = contrast(bg, '#ffffff') >= 4.5 ? '#ffffff' : '#0c1118';
  const stripe = lum(t.secondaryColor) >= 0.02 && contrast(bg, t.secondaryColor) >= 1.8 ? t.secondaryColor : '#ffffff';
  const logo = await logoData(t.logoUrl);
  const before = summary.before?.space;
  const after = summary.after?.space;
  const line = counts(summary) || 'Offseason plan';
  const top = (summary.items || []).slice(0, 3).map((i) => i.text);

  const figure = (label, value) => h('div', { flexDirection: 'column', marginRight: 64 },
    h('div', { fontSize: 76, fontWeight: 800, lineHeight: 1 }, value),
    h('div', { fontSize: 24, marginTop: 10, opacity: 0.85 }, label));

  const tree = h('div', { width: 1200, height: 630, flexDirection: 'column', background: bg, color: ink, fontFamily: 'Archivo' },
    h('div', { flex: 1, flexDirection: 'column', padding: '52px 64px 0 64px' },
      h('div', { alignItems: 'center' },
        logo ? h('div', { width: 108, height: 108, borderRadius: 54, background: '#ffffff', alignItems: 'center', justifyContent: 'center', marginRight: 28 },
          { type: 'img', props: { src: logo, width: 84, height: 84 } }) : null,
        h('div', { flexDirection: 'column', flex: 1 },
          h('div', { fontSize: 64, fontWeight: 800, textTransform: 'uppercase', lineHeight: 1, letterSpacing: -1 }, `${t.city} ${t.name}`.trim()),
          h('div', { fontSize: 28, marginTop: 10, opacity: 0.9 }, `${String(summary.name).slice(0, 60)} · ${summary.season} offseason`))),
      h('div', { marginTop: 48 },
        figure('Cap space at the start', money(before)),
        figure('Cap space now', money(after))),
      h('div', { fontSize: 30, fontWeight: 700, marginTop: 36 }, line),
      h('div', { flexDirection: 'column', marginTop: 12, fontSize: 22, opacity: 0.85 },
        top.map((x) => h('div', { marginTop: 4 }, x.length > 80 ? `${x.slice(0, 79)}…` : x)))),
    h('div', { height: 64, alignItems: 'center', justifyContent: 'space-between', padding: '0 64px', background: '#0c1118', color: '#ffffff', borderTop: `6px solid ${stripe}` },
      h('div', { alignItems: 'center' },
        h('div', { width: 30, height: 30, background: '#f2b705', borderRadius: 6, marginRight: 14 }),
        h('div', { fontSize: 26, fontWeight: 800, letterSpacing: 2 }, 'GM DESK')),
      h('div', { fontSize: 22, opacity: 0.8 }, 'Run your own offseason at gmdesk.net')));

  const svg = await satori(tree, { width: 1200, height: 630, fonts: FONTS });
  return new Resvg(svg, { fitTo: { mode: 'width', value: 1200 } }).render().asPng();
}
