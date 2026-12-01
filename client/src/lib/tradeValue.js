// Offseason trade values and the CPU's answer (GM Desk Phase 4).
//
// Everything is in draft-chart points (pick 1 = 1000), so players and picks
// compare directly. With no performance data, a player's worth comes from
// his pay against the top of his position's market (the franchise tag
// figure, the average of the five largest cap numbers there), then age and
// years of control. A player still on his rookie deal is also valued from
// the slot he was drafted at, since his pay says little about him.
import { pickValue } from './draftCapital.js';
import { acceptanceProbability } from './tradeAcceptance.js';
import { applyMove, capTotals, partnerState, playerKey, tagGroup } from './offseason.js';
import { hash01 } from './freeAgency.js';

// What the best player at each position is worth, in chart points.
const ELITE = { QB: 1000, DE: 650, WR: 550, CB: 480, OL: 450, DT: 450, TE: 300, LB: 250, S: 250, RB: 220, KP: 30 };
const HARD_UNDERPAY = -0.25;

// Real age when the valuation has his birth date, else from the draft year.
const ageOf = (p, season) => (p?.valuation?.age ?? (p?.draft?.year ? 22 + (season - p.draft.year) : null));

function ageFactor(age, group) {
  if (age == null) return 0.8;
  const peak = group === 'QB' ? 32 : group === 'KP' ? 34 : 27;
  if (age <= peak) return 1;
  return Math.max(0.25, 1 - 0.13 * (age - peak) - 0.02 * (age - peak) ** 2);
}

function controlFactor(p, season) {
  const years = (p.lastYear ?? season) - season + 1;
  return years <= 1 ? 0.6 : years === 2 ? 0.85 : 1;
}

export function playerValue(p, season, tags = {}) {
  if (p.rookie && p.pick) return pickValue(p.pick);
  const g = tagGroup(p.pos);
  const elite = ELITE[g] ?? 200;
  const top = g ? tags[g] : null;
  // What he's worth on the market (comparable contracts, snaps, production)
  // when known, else what he's paid: a breakout player on a cheap deal is
  // valued as the player he is, not his salary.
  const worth = p.valuation?.apy ?? p.apy ?? 0;
  const r = top ? Math.min(1.3, worth / top) : 0.3;
  let v = elite * r ** 1.5;
  const age = ageOf(p, season);
  if (p.draft?.year && p.signed === p.draft.year && p.draft.pick) {
    const since = Math.max(0, season - p.draft.year);
    v = Math.max(v, pickValue(Math.min(257, p.draft.pick)) * 0.9 ** since * 1.1);
  }
  return Math.round(v * ageFactor(age, g) * controlFactor(p, season));
}

const pickPoints = (picks) => picks.reduce((a, p) => a + pickValue(p.pick), 0);

// The partner's cap space after the trade, replayed on its contracts as
// they stand after your earlier trades with it (`start`, from partnerState).
export function partnerSpaceAfter(start, move, sentPlayers) {
  if (!start) return null;
  const mirror = {
    type: 'trade',
    partner: move.team || 'YOU',
    unchecked: true,
    send: { players: move.receive.players.map(playerKey), picks: [] },
    receive: { players: sentPlayers, picks: [] },
  };
  const r = applyMove(start, mirror);
  if (r.error) return null;
  return { before: capTotals(start).capSpace, after: capTotals(r.state).capSpace };
}

// The CPU partner's view of a trade. `sentPlayers` are the full player
// records you send (from your offseason state).
export function evaluateTrade({ state, move, sentPlayers, partnerCap }) {
  const { season, tagEstimates: tags } = state;
  const give = sentPlayers.reduce((a, p) => a + playerValue(p, season, tags), 0) + pickPoints(move.send.picks);
  const get = move.receive.players.reduce((a, p) => a + playerValue(p, season, tags), 0) + pickPoints(move.receive.picks);
  const surplus = (give - get) / Math.max(get, 40);
  const space = partnerSpaceAfter(partnerCap ? partnerState(partnerCap, state) : null, { ...move, team: state.team }, sentPlayers);
  let probability;
  let reason = null;
  let blocked = false;
  if (!give && !get) probability = 0;
  else if (space && space.after < 0 && space.after < space.before) {
    // A rule, not a judgment: a team can't take on salary it has no room for.
    probability = 0;
    blocked = true;
    reason = `They can’t fit it: this would put them ${fmt(-space.after)} over the cap`;
  } else if (surplus < HARD_UNDERPAY) {
    probability = 0;
    reason = 'Not close: they want a lot more value back';
  } else probability = acceptanceProbability(Math.min(surplus, 0.3));
  return { give, get, surplus, probability, reason, blocked, space };
}

// How much each partner needs to like a deal, fixed per save: 0..1 against
// the acceptance probability. A team that would take a deal takes every
// better one, and the same offer always gets the same answer; across saves,
// a deal shown at 40% gets a yes in about 40% of them.
export const tradeBar = (seed, team, partner) => hash01(`${seed}|${team}|${partner}|trade`);

export function decideTrade({ seed, team, move, verdict }) {
  const bar = tradeBar(seed, team, move.partner);
  if (verdict.probability > 0 && verdict.probability >= bar) return { ok: true };
  if (verdict.reason) return { ok: false, reason: verdict.reason };
  return { ok: false, short: pointsShort(verdict, bar) };
}

// Points of value you'd need to add for this partner to say yes.
function pointsShort({ give, get }, bar) {
  let s = -0.25;
  while (s < 0.3 && acceptanceProbability(s) < bar) s += 0.005;
  const need = get + s * Math.max(get, 40);
  return Math.max(1, Math.ceil(need - give));
}

export function interestLabel(p) {
  if (p >= 0.9) return 'Very likely to accept';
  if (p >= 0.65) return 'Likely to accept';
  if (p >= 0.35) return 'Could go either way';
  if (p > 0.05) return 'Unlikely to accept';
  return 'Will turn it down';
}

function fmt(v) {
  const a = Math.abs(v);
  return a >= 1e6 ? `$${(a / 1e6).toFixed(1)}M` : `$${Math.round(a / 1e3)}K`;
}
