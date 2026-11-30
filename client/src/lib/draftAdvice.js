// Advice for the pick on the clock, and the reaction to a pick once made.
//
// Suggestions weigh the consensus board against the team's needs: a need
// at the top of the list is worth climbing a few spots on the board for,
// less so later in the draft where boards are noisier anyway. Each one
// says why (value, need, who's already on the roster at the position), and
// in an offseason, what the slot costs on the cap.
import { normalizePos } from './botPicker.js';
import { capPos } from './cap.js';
import { rookieContract } from './rookieScale.js';

const NEED_BOOST = [10, 6, 4]; // board spots a top-three need is worth
const POOL = 15;

const rankOf = (p, i) => (Number.isFinite(p.rank) ? p.rank : i + 1);
// Needs as position groups: "OL" means any offensive lineman.
const groups = (needs) => needs.map((t) => (String(t).toUpperCase() === 'OL' ? ['OT', 'IOL'] : [normalizePos(t)]));
const needIndex = (order, pos) => order.findIndex((g) => g.includes(normalizePos(pos)));
const needName = (needs, n) => String(needs[n]).toUpperCase();

// Who's already at a prospect's position on the offseason roster, best
// paid first. roster: [{ name, pos, cap, lastYear }]
export function roomAt(pos, roster, season) {
  if (!roster?.length) return null;
  const g = normalizePos(pos);
  const at = roster.filter((r) => normalizePos(capPos(r.pos)) === g).sort((a, b) => (b.cap || 0) - (a.cap || 0));
  const expiring = at.filter((r) => r.lastYear != null && r.lastYear <= season).length;
  return { count: at.length, top: at[0] || null, expiring };
}

// Up to three suggestions for the slot. available: board order, best first.
export function pickAdvice({ available, slot, needs = [], roster = null, season }) {
  if (!slot || !available?.length) return [];
  const pick = slot.pick_number;
  const order = groups(needs);
  const late = Math.max(0.4, 1 - pick / 160);
  const scored = available.slice(0, POOL).map((p, i) => {
    const rank = rankOf(p, i);
    const n = needIndex(order, p.position);
    const boost = n >= 0 && n < NEED_BOOST.length ? NEED_BOOST[n] * late : 0;
    return { p, rank, need: n >= 0 && n < NEED_BOOST.length ? n : -1, score: rank - boost };
  });
  scored.sort((a, b) => a.score - b.score || a.rank - b.rank);
  const best = scored.reduce((a, b) => (b.rank < a.rank ? b : a), scored[0]);
  const top = scored.slice(0, 3);
  // Always show the best player on the board, even if fit ranks others ahead.
  if (!top.includes(best)) top[2] = best;
  return top.map((s) => ({
    player: s.p,
    rank: s.rank,
    tags: tagsFor(s, pick, best, needs),
    room: roomAt(s.p.position, roster, season),
  }));
}

function tagsFor(s, pick, best, needs) {
  const tags = [];
  if (s === best) tags.push({ tone: 'good', text: 'Best on the board' });
  const delta = pick - s.rank;
  // Same lines as the reaction once the pick is in (pickReaction).
  if (delta >= 3 && s !== best) tags.push({ tone: 'good', text: `Value: ranked #${s.rank}` });
  else if (delta <= -6) tags.push({ tone: 'bad', text: `Reach: ranked #${s.rank}` });
  if (s.need >= 0) tags.push({ tone: 'accent', text: s.need === 0 ? `Top need: ${needName(needs, 0)}` : `Need: ${needName(needs, s.need)}` });
  return tags;
}

// The rookie deal a slot signs, for the on-the-clock card.
export function slotCost(slot, season, capLimit) {
  if (!slot || !season) return null;
  const c = rookieContract(slot.pick_number, slot.round || 1, season, capLimit);
  return { years: c.years, apy: c.apy, firstYear: c.cap[season].cap };
}

// How a pick reads once made: board value against the slot, and need.
export function pickReaction(player, pick, needs = [], rank = player?.rank) {
  if (!player) return null;
  const n = needIndex(groups(needs), player.position);
  const delta = Number.isFinite(rank) ? pick - rank : 0;
  const value = delta >= 10 ? 'Steal' : delta >= 3 ? 'Value' : delta <= -15 ? 'Big reach' : delta <= -6 ? 'Reach' : 'Fair';
  return {
    value,
    delta,
    tone: delta >= 3 ? 'good' : delta <= -6 ? 'bad' : 'muted',
    need: n >= 0 && n < 3 ? needName(needs, n) : null,
    text: `${value}${Number.isFinite(rank) ? ` (ranked #${rank}, pick ${pick})` : ''}${n >= 0 && n < 3 ? ` · fills ${needName(needs, n)}` : ''}`,
  };
}
