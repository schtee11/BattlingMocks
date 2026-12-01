// Meta tags for a shared offseason link, so a pasted /o/:slug link unfurls
// with the plan (title, counts, preview image) instead of the site default.
// Pure string work: used by the edge function and by the client tests.

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const KIND = { resign: 'kept', tag: 'kept', sign: 'signed', trade: 'trades', release: 'cap', restructure: 'cap', extend: 'cap' };
const money = (v) => {
  if (v == null || !Number.isFinite(v)) return '—';
  const a = Math.abs(v);
  const s = a >= 1e6 ? `$${(a / 1e6).toFixed(a >= 1e8 ? 0 : 1)}M` : `$${Math.round(a / 1e3)}K`;
  return v < 0 ? `${s} over` : s;
};

export function shareMetaFor(share, { origin, api }) {
  const s = share.summary;
  const n = { kept: 0, signed: 0, trades: 0, cap: 0 };
  for (const i of s.items || []) if (KIND[i.type]) n[KIND[i.type]]++;
  const parts = [];
  if (n.kept) parts.push(`${n.kept} kept`);
  if (n.signed) parts.push(`${n.signed} signed`);
  if (n.trades) parts.push(`${n.trades} trade${n.trades === 1 ? '' : 's'}`);
  if (n.cap) parts.push(`${n.cap} contract move${n.cap === 1 ? '' : 's'}`);
  if (s.draft) parts.push(`${s.draft.count} rookie${s.draft.count === 1 ? '' : 's'}`);
  const v = new Date(share.updated_at || s.at).getTime() || 0;
  return {
    title: `${s.name} · ${s.season} ${share.team || s.team} offseason · GM Desk`,
    description: `Cap space ${money(s.before?.space)} → ${money(s.after?.space)}${parts.length ? `. ${parts.join(', ')}` : ''}. Built on GM Desk, the NFL offseason simulator.`,
    url: `${origin}/o/${share.slug}`,
    image: `${api}/api/offseasons/shared/${share.slug}/card.png?v=${v}`,
    alt: `${s.name}: ${s.season} offseason summary`,
  };
}

// Swaps the site-default tags in index.html for the link's own.
export function injectMeta(html, m) {
  const sets = [
    [/<title>[^<]*<\/title>/, `<title>${esc(m.title)}</title>`],
    [/(<meta name="description" content=")[^"]*(")/, `$1${esc(m.description)}$2`],
    [/(<link rel="canonical" href=")[^"]*(")/, `$1${esc(m.url)}$2`],
    [/(<meta property="og:title" content=")[^"]*(")/, `$1${esc(m.title)}$2`],
    [/(<meta property="og:description" content=")[^"]*(")/, `$1${esc(m.description)}$2`],
    [/(<meta property="og:url" content=")[^"]*(")/, `$1${esc(m.url)}$2`],
    [/(<meta property="og:image" content=")[^"]*(")/, `$1${esc(m.image)}$2`],
    [/(<meta property="og:image:alt" content=")[^"]*(")/, `$1${esc(m.alt)}$2`],
    [/(<meta name="twitter:title" content=")[^"]*(")/, `$1${esc(m.title)}$2`],
    [/(<meta name="twitter:description" content=")[^"]*(")/, `$1${esc(m.description)}$2`],
    [/(<meta name="twitter:image" content=")[^"]*(")/, `$1${esc(m.image)}$2`],
    [/(<meta name="twitter:image:alt" content=")[^"]*(")/, `$1${esc(m.alt)}$2`],
  ];
  // Replacement strings use $1/$2 only; escape any "$" coming from the data.
  return sets.reduce((h, [re, rep]) => h.replace(re, rep.replace(/\$(?![12])/g, '$$$$')), html);
}
