// Ways to make cap room, ranked, for one-click moves.
//
// Looks at every contract for the releases and restructures that free the
// most space this season, with what each costs (dead money now, or cap moved
// into later years) and whether the player is a starter. Rough math picks
// the candidates; previewMove gives the exact figure for the ones shown.
import { playerKey, previewMove, releaseImpact, restructureRoom } from './offseason.js';

const MIN_GAIN = 1_000_000;

export function capIdeas(state, { starters = new Set(), limit = 6 } = {}) {
  if (!state) return [];
  const { season } = state;
  const rough = [];
  for (const p of state.players) {
    const capNow = p.cap?.[season]?.cap || 0;
    if (!capNow) continue;
    const key = playerKey(p);
    const room = restructureRoom(p, season);
    if (room.max) {
      const gain = room.max - room.max / room.years;
      if (gain >= MIN_GAIN) rough.push({ kind: 'restructure', p, key, gain, move: { type: 'restructure', player: key, amount: room.max } });
    }
    if (p.rookie) continue; // just drafted
    const dead = releaseImpact(p, season, false).now;
    const gain = capNow - dead;
    // Only releases that save more than they leave behind.
    if (gain >= MIN_GAIN && dead <= gain) rough.push({ kind: 'release', p, key, gain, dead, move: { type: 'release', player: key, postJune1: false } });
  }
  // Starters' releases rank lower: they free room but open a hole.
  const rank = (x) => x.gain * (x.kind === 'release' && starters.has(x.p.name) ? 0.5 : 1);
  return rough
    .sort((a, b) => rank(b) - rank(a))
    .slice(0, limit * 2)
    .map((x) => {
      const pv = previewMove(state, x.move);
      if (pv.error || pv.delta < MIN_GAIN) return null;
      const later = x.kind === 'restructure' ? x.move.amount - pv.delta : 0;
      return {
        id: `${x.kind}-${x.key}`, kind: x.kind, player: x.p, move: x.move, gain: pv.delta,
        starter: starters.has(x.p.name),
        cost: x.kind === 'release'
          ? (x.dead ? `${money(x.dead)} dead money` : 'No dead money')
          : `Adds ${money(later)} to later years`,
      };
    })
    .filter(Boolean)
    .sort((a, b) => (b.gain * (b.kind === 'release' && b.starter ? 0.5 : 1)) - (a.gain * (a.kind === 'release' && a.starter ? 0.5 : 1)))
    .slice(0, limit);
}

function money(v) {
  const a = Math.abs(v);
  return a >= 1e6 ? `$${(a / 1e6).toFixed(1)}M` : `$${Math.round(a / 1e3)}K`;
}
