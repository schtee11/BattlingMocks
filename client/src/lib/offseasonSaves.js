// Where offseason saves live. Signed in: the user's account
// (/api/offseasons). Guest: this device's localStorage, per season.
import { api } from './api.js';
import { CURRENT_DRAFT_YEAR } from './draftYear.js';

const LS_KEY = `gmdesk_offseasons_${CURRENT_DRAFT_YEAR}`;
const ACTIVE_KEY = (team) => `gmdesk_offseason_active_${CURRENT_DRAFT_YEAR}_${team}`;

function lsAll() {
  try { return JSON.parse(localStorage.getItem(LS_KEY) || '[]'); } catch { return []; }
}
function lsWrite(list) {
  try { localStorage.setItem(LS_KEY, JSON.stringify(list)); } catch { /* storage full or blocked */ }
}
const byRecent = (a, b) => String(b.updated_at).localeCompare(String(a.updated_at));

export async function listSaves(team, signedIn) {
  if (signedIn) return api.listOffseasons(team);
  return lsAll().filter((s) => s.team === team).sort(byRecent);
}

export async function createSave({ team, name, moves = [], snapshot }, signedIn) {
  if (signedIn) return api.createOffseason({ team, name, moves, ...(snapshot ? { snapshot } : {}) });
  const now = new Date().toISOString();
  const save = { id: `local-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, team, season: CURRENT_DRAFT_YEAR, name, moves, snapshot: snapshot || null, created_at: now, updated_at: now };
  lsWrite([save, ...lsAll()]);
  return save;
}

export async function updateSave(id, patch, signedIn) {
  if (signedIn) return api.updateOffseason(id, patch);
  let out = null;
  lsWrite(lsAll().map((s) => (s.id === id ? (out = { ...s, ...patch, updated_at: new Date().toISOString() }) : s)));
  return out;
}

export async function deleteSave(id, signedIn) {
  if (signedIn) return api.deleteOffseason(id);
  lsWrite(lsAll().filter((s) => s.id !== id));
  return null;
}

// Signs a draft class into a save, replacing any class signed before (a
// redraft replaces the old one). Returns the updated save.
export async function signDraftClass(team, id, draftMove, signedIn) {
  const list = await listSaves(team, signedIn);
  const save = list.find((s) => String(s.id) === String(id));
  if (!save) throw new Error('That offseason no longer exists');
  const moves = (save.moves || []).filter((m) => m.type !== 'draft');
  moves.push({ ...draftMove, at: new Date().toISOString() });
  const out = await updateSave(save.id, { moves }, signedIn);
  writeActive(team, save.id);
  return out;
}

export function readActive(team) {
  try { return localStorage.getItem(ACTIVE_KEY(team)); } catch { return null; }
}
export function writeActive(team, id) {
  try {
    if (id != null) localStorage.setItem(ACTIVE_KEY(team), String(id));
    else localStorage.removeItem(ACTIVE_KEY(team));
  } catch { /* ignore */ }
}
