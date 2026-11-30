// "What changed since you saved". A save replays its moves over the
// season's current contracts, so when the contract data updates (a real
// release, trade or re-signing), a plan can change without notice. Each
// write stores a snapshot: the starting roster and cap space, and the
// result. Reopening compares it with a fresh replay.
import { capTotals, initialState, playerKey } from './offseason.js';

const SPACE_NOISE = 50_000;

function baseOf(cap) {
  const s = initialState(cap);
  const players = {};
  for (const p of [...s.players, ...s.pending]) players[playerKey(p)] = p.name;
  return { space: capTotals(s).capSpace ?? 0, players };
}

export function makeSnapshot(cap, result) {
  if (!cap || !result) return null;
  return {
    at: new Date().toISOString(),
    base: baseOf(cap),
    result: {
      space: result.totals.capSpace ?? 0,
      moves: result.ledger.length,
      skipped: result.ledger.map((l, i) => (l.error ? i : -1)).filter((i) => i >= 0),
    },
  };
}

// null when nothing meaningful changed (or there's no snapshot yet).
export function diffSnapshot(snap, cap, result) {
  if (!snap?.base || !cap || !result) return null;
  const now = baseOf(cap);
  const was = snap.base.players || {};
  const gone = Object.keys(was).filter((k) => !(k in now.players)).map((k) => was[k]);
  const added = Object.keys(now.players).filter((k) => !(k in was)).map((k) => now.players[k]);
  // The plan's own result only compares if the log is the one snapshotted
  // (the draft room writes the class without a snapshot).
  const same = snap.result?.moves === result.ledger.length;
  const before = new Set(snap.result?.skipped || []);
  const skipped = !same ? [] : result.ledger
    .map((l, i) => ({ ...l, i }))
    .filter((l) => l.error && !before.has(l.i))
    .map((l) => ({ label: l.label, error: l.error }));
  const startDelta = now.space - snap.base.space;
  const endDelta = same ? (result.totals.capSpace ?? 0) - (snap.result?.space ?? 0) : 0;
  if (!gone.length && !added.length && !skipped.length && Math.abs(startDelta) < SPACE_NOISE && Math.abs(endDelta) < SPACE_NOISE) return null;
  return { at: snap.at, gone, added, skipped, startDelta, endDelta, endNow: result.totals.capSpace ?? 0 };
}
