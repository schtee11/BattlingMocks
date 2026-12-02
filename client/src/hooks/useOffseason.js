import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { brokenBy, replay } from '../lib/offseason.js';
import { diffSnapshot, makeSnapshot } from '../lib/saveSnapshot.js';
import { adoptDeviceSaves, createSave, deleteSave, listSaves, readActive, updateSave, writeActive } from '../lib/offseasonSaves.js';
import toast from 'react-hot-toast';
import { teamName } from '../lib/teams.js';

// The active offseason for a team: its saves, the move log of the one being
// worked on, and the cap state replayed from that log. The first move creates
// a save automatically. Account saves are written a moment after the last
// change; device saves are written at once. Each write stores a snapshot;
// reopening a save after the contract data changed reports what changed
// (`since`) until acknowledged.
export function useOffseason(team, cap, user) {
  const signedIn = !!user;
  const [saves, setSaves] = useState(null);
  const [activeId, setActiveId] = useState(null);
  const [moves, setMoves] = useState([]);
  const [status, setStatus] = useState('idle'); // idle | saving | saved | error
  const [error, setError] = useState(null);
  const timer = useRef(null);
  const pending = useRef(null);
  const [since, setSince] = useState(null);
  const checked = useRef(null); // the save `since` was worked out for
  const snap = useCallback((next) => (cap ? makeSnapshot(cap, replay(cap, next)) : undefined), [cap]);

  // Load the team's saves and open the last one used.
  useEffect(() => {
    if (!team) return undefined;
    let live = true;
    setSaves(null);
    // Signed in: first bring over anything made on this device signed out.
    const adopt = signedIn ? adoptDeviceSaves().then((r) => {
      if (r.moved) toast.success(`Moved ${r.moved === 1 ? 'your offseason' : `${r.moved} offseasons`} from this device into your account`, { id: 'adopted' });
      if (r.kept) toast.error(`${r.kept} offseason${r.kept === 1 ? '' : 's'} couldn’t be moved into your account and ${r.kept === 1 ? 'is' : 'are'} still on this device`, { id: 'adopt-kept' });
    }).catch(() => {}) : Promise.resolve();
    adopt.then(() => listSaves(team, signedIn))
      .then((list) => {
        if (!live) return;
        setSaves(list);
        const remembered = readActive(team);
        const pick = list.find((s) => String(s.id) === remembered) || list[0] || null;
        setActiveId(pick?.id ?? null);
        setMoves(pick?.moves || []);
        setStatus('idle');
      })
      .catch((e) => {
        if (!live) return;
        setSaves([]);
        setError(e.message || 'Saves didn’t load');
      });
    return () => { live = false; };
  }, [team, signedIn]);

  // Write any queued account save before switching away or unmounting.
  const flush = useCallback(async () => {
    clearTimeout(timer.current);
    const job = pending.current;
    pending.current = null;
    if (!job) return;
    try {
      setStatus('saving');
      const saved = await updateSave(job.id, { moves: job.moves, ...(job.snapshot ? { snapshot: job.snapshot } : {}) }, signedIn);
      setSaves((list) => list?.map((s) => (s.id === job.id ? { ...s, ...saved } : s)) || list);
      setStatus('saved');
    } catch (e) {
      setStatus('error');
      setError(e.message || 'Save failed');
    }
  }, [signedIn]);
  useEffect(() => () => { flush(); }, [flush]);

  const persist = useCallback((id, next) => {
    pending.current = { id, moves: next, snapshot: snap(next) };
    clearTimeout(timer.current);
    if (signedIn) { setStatus('saving'); timer.current = setTimeout(flush, 700); }
    else flush();
  }, [signedIn, flush, snap]);

  const commit = useCallback(async (next) => {
    setMoves(next);
    setError(null);
    if (activeId != null) { persist(activeId, next); return; }
    try {
      setStatus('saving');
      const s = snap(next);
      const save = await createSave({ team, name: `${teamName(team)} offseason`, moves: next, ...(s ? { snapshot: s } : {}) }, signedIn);
      setSaves((list) => [save, ...(list || [])]);
      setActiveId(save.id);
      writeActive(team, save.id);
      setStatus('saved');
    } catch (e) {
      setStatus('error');
      setError(e.message || 'Save failed');
    }
  }, [activeId, persist, team, signedIn, snap]);

  const addMove = useCallback((m) => commit([...moves, { ...m, at: new Date().toISOString() }]), [moves, commit]);
  const addMoves = useCallback((list) => {
    const at = new Date().toISOString();
    return commit([...moves, ...list.map((m) => ({ ...m, at }))]);
  }, [moves, commit]);
  const undo = useCallback(() => moves.length && commit(moves.slice(0, -1)), [moves, commit]);
  const removeMove = useCallback((i) => commit(moves.filter((_, k) => k !== i)), [moves, commit]);
  // Changes a move where it sits in the log (later moves keep their order).
  const replaceMove = useCallback((i, m) => commit(moves.map((x, k) => (k === i ? { ...m, at: x.at } : x))), [moves, commit]);
  const reset = useCallback(() => commit([]), [commit]);
  // Signs a draft class, replacing any signed before (a redraft).
  const signClass = useCallback((m) => commit([...moves.filter((x) => x.type !== 'draft'), { ...m, at: new Date().toISOString() }]), [moves, commit]);

  const open = useCallback(async (id) => {
    await flush();
    const s = saves?.find((x) => x.id === id);
    setActiveId(s?.id ?? null);
    setMoves(s?.moves || []);
    writeActive(team, s?.id ?? null);
    setStatus('idle');
  }, [flush, saves, team]);

  const newSave = useCallback(async (name) => {
    await flush();
    try {
      const save = await createSave({ team, name: name || `${teamName(team)} offseason ${(saves?.length || 0) + 1}` }, signedIn);
      setSaves((list) => [save, ...(list || [])]);
      setActiveId(save.id);
      setMoves([]);
      writeActive(team, save.id);
      setStatus('saved');
      return save;
    } catch (e) {
      setError(e.message || 'Couldn’t create the offseason');
      return null;
    }
  }, [flush, team, saves, signedIn]);

  // The open save, created first if there isn't one. Pending writes are
  // flushed so another page reading the save sees every move.
  const ensure = useCallback(async () => {
    await flush();
    const cur = saves?.find((s) => s.id === activeId);
    if (cur) return cur;
    return newSave(`${teamName(team)} offseason`);
  }, [flush, saves, activeId, newSave, team]);

  const rename = useCallback(async (name) => {
    if (activeId == null || !name.trim()) return;
    try {
      const saved = await updateSave(activeId, { name: name.trim() }, signedIn);
      setSaves((list) => list?.map((s) => (s.id === activeId ? { ...s, ...saved } : s)) || list);
    } catch (e) {
      setError(e.message || 'Rename failed');
    }
  }, [activeId, signedIn]);

  const remove = useCallback(async () => {
    if (activeId == null) return;
    clearTimeout(timer.current);
    pending.current = null;
    try {
      await deleteSave(activeId, signedIn);
      const rest = (saves || []).filter((s) => s.id !== activeId);
      setSaves(rest);
      setActiveId(rest[0]?.id ?? null);
      setMoves(rest[0]?.moves || []);
      writeActive(team, rest[0]?.id ?? null);
      setStatus('idle');
    } catch (e) {
      setError(e.message || 'Delete failed');
    }
  }, [activeId, saves, signedIn, team]);

  const result = useMemo(() => (cap ? replay(cap, moves) : null), [cap, moves]);

  // Once per opened save, with its contracts loaded: what changed since it
  // was last written.
  useEffect(() => {
    if (!cap || !saves || activeId == null || checked.current === activeId) return;
    checked.current = activeId;
    const s = saves.find((x) => x.id === activeId);
    setSince(s ? diffSnapshot(s.snapshot, cap, replay(cap, s.moves || [])) : null);
  }, [cap, saves, activeId]);
  // Seen: store a fresh snapshot so the same changes aren't reported again.
  const acknowledge = useCallback(async () => {
    setSince(null);
    const s = snap(moves);
    if (activeId == null || !s) return;
    try {
      const saved = await updateSave(activeId, { snapshot: s }, signedIn);
      setSaves((list) => list?.map((x) => (x.id === activeId ? { ...x, ...saved } : x)) || list);
    } catch { /* it'll be reported again next time */ }
  }, [snap, moves, activeId, signedIn]);
  const wouldBreak = useCallback((i) => (cap ? brokenBy(cap, moves, i) : []), [cap, moves]);
  const active = saves?.find((s) => s.id === activeId) || null;

  return {
    loading: saves === null,
    saves: saves || [],
    active,
    moves,
    result,
    status,
    error,
    signedIn,
    since, acknowledge,
    addMove, addMoves, signClass, undo, removeMove, replaceMove, wouldBreak, reset, open, newSave, rename, remove, ensure,
  };
}
