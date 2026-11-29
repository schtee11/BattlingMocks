// Cap helpers for the Roster and cap tab. Amounts arrive in whole dollars.

// $23.3M, $950K, -$4.2M
export function money(v, { sign = false } = {}) {
  if (v == null || Number.isNaN(v)) return '—';
  const neg = v < 0;
  const a = Math.abs(v);
  const s = a >= 1e6 ? `$${(a / 1e6).toFixed(a >= 1e8 ? 0 : 1)}M` : a >= 1e3 ? `$${Math.round(a / 1e3)}K` : `$${a}`;
  return neg ? `-${s}` : sign && v > 0 ? `+${s}` : s;
}

export const pct = (v, of) => (of ? `${((v / of) * 100).toFixed(1)}%` : '—');

// OverTheCap position codes -> GM Desk positions (the ones PositionBadge and
// team needs use).
const OTC_POS = {
  LT: 'OT', RT: 'OT', T: 'OT', OT: 'OT',
  LG: 'IOL', RG: 'IOL', G: 'IOL', C: 'IOL', OL: 'IOL',
  IDL: 'DT', DT: 'DT', NT: 'DT', DL: 'DT',
  ED: 'EDGE', EDGE: 'EDGE', DE: 'EDGE', OLB: 'EDGE',
  ILB: 'LB', LB: 'LB',
  FS: 'S', SS: 'S', SAF: 'S', S: 'S',
  FB: 'RB', RB: 'RB', HB: 'RB',
  QB: 'QB', WR: 'WR', TE: 'TE', CB: 'CB',
  K: 'K', P: 'P', LS: 'LS',
};
export const capPos = (p) => OTC_POS[String(p || '').toUpperCase()] || String(p || '').toUpperCase();

const GROUP_ORDER = ['QB', 'RB', 'WR', 'TE', 'OT', 'IOL', 'EDGE', 'DT', 'LB', 'CB', 'S', 'K', 'P', 'LS'];

// Cap spend per position for a season, largest first.
export function spendByPosition(players, season) {
  const m = new Map();
  for (const p of players || []) {
    const k = capPos(p.pos);
    const v = p.cap?.[season]?.cap || 0;
    const g = m.get(k) || { pos: k, total: 0, count: 0 };
    g.total += v;
    g.count += 1;
    m.set(k, g);
  }
  return [...m.values()].sort((a, b) => b.total - a.total || GROUP_ORDER.indexOf(a.pos) - GROUP_ORDER.indexOf(b.pos));
}

// The last season a contract covers (its free-agency year is the one after).
export const lastContractYear = (p) => Math.max(...Object.keys(p.cap || {}).map(Number));

const SORTS = {
  cap: (p, s) => p.cap?.[s]?.cap || 0,
  gtd: (p, s) => p.cap?.[s]?.gtd || 0,
  apy: (p) => p.apy || 0,
  through: (p) => lastContractYear(p),
  name: (p) => p.name,
  pos: (p) => GROUP_ORDER.indexOf(capPos(p.pos)),
};

export function sortContracts(players, season, key = 'cap', dir = 'desc') {
  const f = SORTS[key] || SORTS.cap;
  const mul = dir === 'asc' ? 1 : -1;
  return [...(players || [])].sort((a, b) => {
    const x = f(a, season);
    const y = f(b, season);
    if (typeof x === 'string') return x.localeCompare(y) * mul;
    return (x - y) * mul || (b.cap?.[season]?.cap || 0) - (a.cap?.[season]?.cap || 0);
  });
}
