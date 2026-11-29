// Traded-pick scanner backed by Wikipedia's "YYYY NFL draft" article.
//
// The article's "Trades involving draft picks" section lists every traded
// selection for the draft, round by round, each sourced to a team press
// release and kept current by editors (deadline deals usually land within a
// day). The MediaWiki API serves the raw wikitext freely, so this is the
// most complete source we can read without scraping a site that blocks bots.
//
// Bullet shapes handled:
//   *'''Green Bay → Dallas (PD).''' ...                 plain: GB's pick now DAL's
//   *'''Baltimore → San Francisco → Indianapolis.''' ... chain: BAL's pick now IND's
//   *'''Dallas → NY Jets (PD).''' ... whichever is earlier ...  pick swap: NYJ gets
//        the earlier of DAL's own pick and the one DAL acquired that round
//   *'''Pittsburgh → Dallas (PD).''' See Round 3 ...    cross-reference (still a move)
//
// Output entries match pick-trades-YYYY.json so buildProjectedOrder() can
// apply them directly: {round, from, to} or {round, earlier_of, earlier_to,
// later_to}. Anything the parser can't place lands in `warnings` for review.

import { readFileSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const TEAMS = JSON.parse(readFileSync(join(__dirname, '..', 'data', 'nfl-teams.json'), 'utf8'));

// Wikipedia writes teams by city ("Green Bay"), with NY/LA shorthands for the
// shared markets. Nicknames are accepted too in case an editor uses them.
const NAME_TO_ID = (() => {
  const m = new Map();
  const add = (k, id) => m.set(k.toLowerCase().replace(/\./g, '').trim(), id);
  for (const t of TEAMS) {
    add(`${t.city} ${t.name}`, t.id);
    add(t.name, t.id);
    if (!['New York', 'Los Angeles'].includes(t.city)) add(t.city, t.id);
  }
  for (const [k, id] of Object.entries({
    'NY Jets': 'NYJ', 'New York Jets': 'NYJ', 'NY Giants': 'NYG', 'New York Giants': 'NYG',
    'LA Rams': 'LAR', 'Los Angeles Rams': 'LAR', 'LA Chargers': 'LAC', 'Los Angeles Chargers': 'LAC',
    'Washington': 'WAS', 'Oakland': 'LV', 'St Louis': 'LAR', 'San Diego': 'LAC',
  })) add(k, id);
  return m;
})();

export function teamIdFromWikiName(raw) {
  const key = String(raw || '')
    .replace(/^the\s+/i, '')
    .replace(/\./g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
  return NAME_TO_ID.get(key) || null;
}

// Strip wiki markup down to readable text for the audit note.
function plain(text) {
  return text
    .replace(/<ref[^>]*\/>/g, '')
    .replace(/<ref[^>]*>[\s\S]*?<\/ref>/g, '')
    .replace(/\{\{[^{}]*\}\}/g, '')
    .replace(/\[\[(?:[^|\]]*\|)?([^\]]*)\]\]/g, '$1')
    .replace(/'''?/g, '')
    .replace(/<br\s*\/?>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const ROUND_WORDS = { first: 1, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6, seventh: 7 };

/**
 * Parse the wikitext of a "YYYY NFL draft" article into pick-ownership moves.
 * Pure function (exported for tests).
 */
export function parseWikiTrades(wikitext) {
  const warnings = [];
  const start = wikitext.search(/==\s*Trades involving draft picks\s*==/i);
  if (start < 0) return { trades: [], warnings: ['no "Trades involving draft picks" section found'] };
  // Section ends at the next level-2 heading.
  const rest = wikitext.slice(start).replace(/^==[^\n]*\n/, '');
  const endIdx = rest.search(/\n==[^=]/);
  const section = endIdx >= 0 ? rest.slice(0, endIdx) : rest;

  const raw = [];
  let round = null;
  for (const line of section.split('\n')) {
    const h = line.match(/^===\s*Round\s+(\d+)\s*===/i);
    if (h) { round = Number(h[1]); continue; }
    if (!round || !line.startsWith('*')) continue;

    // Header is the first bold run, optionally preceded by an {{Anchor}}.
    const m = line.match(/^\*\s*(?:\{\{[Aa]nchor\|[^}]*\}\}\s*)?'''(.+?)'''/);
    if (!m) { warnings.push(`R${round}: unrecognised bullet: ${plain(line).slice(0, 120)}`); continue; }
    const header = m[1].replace(/\((?:PD|D)\)\.?\s*$/, '').replace(/\.\s*$/, '').trim();
    const names = header.split(/\s*(?:→|&rarr;|->)\s*/).map((s) => s.trim()).filter(Boolean);
    const ids = names.map(teamIdFromWikiName);
    if (names.length < 2 || ids.some((x) => !x)) {
      warnings.push(`R${round}: couldn't map teams in "${header}"`);
      continue;
    }
    const body = line.slice(m[0].length);
    const text = plain(body);
    const entry = {
      round,
      from: ids[0],
      to: ids[ids.length - 1],
      note: (ids.length > 2 ? `${ids.join(' → ')}. ` : '') + text.slice(0, 160),
    };
    if (ids.length > 2) entry.chain = true;
    if (/\bconditional\b/i.test(body)) entry.conditional = true;
    const swap = body.match(/whichever is (?:the )?(earlier|later)/i);
    if (swap) entry.swap = swap[1].toLowerCase();
    if (/^see round/i.test(text)) entry.cross_ref = true;
    raw.push(entry);
  }

  // Dedupe (cross-references and duplicate listings repeat the same move).
  const seen = new Map();
  for (const e of raw) {
    const k = `${e.round}|${e.from}|${e.to}`;
    const prev = seen.get(k);
    if (!prev) seen.set(k, e);
    else {
      // Prefer the descriptive entry over the "See Round N" pointer, and keep
      // any swap/conditional flag either listing carried.
      if (prev.cross_ref && !e.cross_ref) seen.set(k, { ...e, swap: e.swap || prev.swap, conditional: e.conditional || prev.conditional });
      else if (e.swap && !prev.swap) prev.swap = e.swap;
    }
  }
  let list = [...seen.values()];

  // Resolve pick swaps ("whichever is earlier of X's own pick or the one X
  // acquired from Y") into the {earlier_of} shape.
  const out = [];
  const consumed = new Set();
  for (const e of list) {
    if (!e.swap) continue;
    const acquired = list.filter((o) => o !== e && !o.swap && o.round === e.round && o.to === e.from);
    if (acquired.length !== 1) {
      warnings.push(`R${e.round}: ${e.from}→${e.to} is a pick swap but ${acquired.length} matching acquired picks were found; treated as a straight trade`);
      delete e.swap;
      continue;
    }
    const other = acquired[0];
    consumed.add(other);
    const winner = e.to;
    const loser = e.from;
    out.push({
      round: e.round,
      earlier_of: [e.from, other.from],
      earlier_to: e.swap === 'earlier' ? winner : loser,
      later_to: e.swap === 'earlier' ? loser : winner,
      note: e.note,
    });
    e._done = true;
  }
  // Sanity check on the round words in descriptions (cheap guard against a
  // bullet filed under the wrong round heading).
  for (const e of list) {
    if (!e.note || e.cross_ref || e.from === e.to) continue;
    const words = [...e.note.matchAll(/\b(first|second|third|fourth|fifth|sixth|seventh)-/gi)].map((x) => ROUND_WORDS[x[1].toLowerCase()]);
    if (words.length && !words.includes(e.round)) {
      warnings.push(`R${e.round}: ${e.from}→${e.to} description doesn't mention a round-${e.round} pick; double-check`);
    }
  }

  const rest2 = list.filter((e) => !e._done && !consumed.has(e));
  const rounds = [...new Set(rest2.map((e) => e.round))].sort((a, b) => a - b);
  for (const r of rounds) {
    out.push(...resolveRound(r, rest2.filter((e) => e.round === r), warnings));
  }
  out.sort((a, b) => a.round - b.round);
  return { trades: out, warnings };
}

// Wikipedia says "Houston → Dallas" even when the 7th Houston sends is one it
// acquired, not its own. Track holdings per round: each outgoing move uses
// the sender's own pick if it still has it, otherwise a pick it picked up
// earlier in the list. Moves whose sender holds nothing yet are retried after
// the others (the acquisition may be listed further down). Output is keyed by
// ORIGINAL team, which is what buildProjectedOrder() expects.
function resolveRound(round, entries, warnings) {
  const owner = new Map(); // original team → current holder
  const notes = new Map();
  const conditional = new Set();
  const held = (team) => {
    const own = (owner.get(team) ?? team) === team ? [team] : [];
    const acquired = [...owner.entries()].filter(([orig, h]) => h === team && orig !== team).map(([o]) => o);
    return [...own, ...acquired];
  };
  const move = (orig, to, note, cond) => {
    owner.set(orig, to);
    if (cond) conditional.add(orig);
    if (note) notes.set(orig, [...(notes.get(orig) || []), note]);
  };

  // Chains ("A → B → C") name the original pick explicitly.
  const chains = entries.filter((e) => e.chain);
  for (const e of chains) move(e.from, e.to, e.note, e.conditional);

  let pending = entries.filter((e) => !chains.includes(e));
  let progress = true;
  while (pending.length && progress) {
    progress = false;
    const next = [];
    for (const e of pending) {
      const [pick] = held(e.from);
      if (pick) { move(pick, e.to, e.note, e.conditional); progress = true; }
      else next.push(e);
    }
    pending = next;
  }
  for (const e of pending) {
    warnings.push(`R${round}: ${e.from}→${e.to}: ${e.from} has no pick left to send in round ${round}; skipped`);
  }

  const out = [];
  for (const [orig, to] of owner) {
    if (orig === to) continue; // traded away and back
    const entry = { round, from: orig, to, note: (notes.get(orig) || []).join(' | ').slice(0, 240) };
    if (conditional.has(orig)) entry.conditional = true;
    out.push(entry);
  }
  return out;
}

/**
 * Fetch and parse the live article. Throws on network / missing-page errors
 * so callers can fall back to the committed pick-trades-YYYY.json.
 */
export async function fetchWikiTrades(year) {
  const page = `${year}_NFL_draft`;
  const url = `https://en.wikipedia.org/w/api.php?action=parse&page=${encodeURIComponent(page)}&prop=wikitext%7Crevid&format=json&formatversion=2`;
  const r = await fetch(url, {
    headers: { 'User-Agent': 'BattlingMocks/1.0 (NFL mock draft site; draft-order sync)', Accept: 'application/json' },
  });
  if (!r.ok) throw new Error(`Wikipedia HTTP ${r.status}`);
  const j = await r.json();
  if (j.error) throw new Error(`Wikipedia: ${j.error.info || j.error.code}`);
  const { trades, warnings } = parseWikiTrades(j.parse?.wikitext || '');
  if (!trades.length) throw new Error('Wikipedia article has no parseable trades');
  return {
    trades,
    warnings,
    source: `https://en.wikipedia.org/w/index.php?title=${page}&oldid=${j.parse?.revid}`,
    revid: j.parse?.revid,
  };
}
