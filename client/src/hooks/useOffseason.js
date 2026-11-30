import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { brokenBy, replay } from '../lib/offseason.js';
import { createSave, deleteSave, listSaves, readActive, updateSave, writeActive } from '../lib/offseasonSaves.js';
import { teamName } from '../lib/teams.js';

// The active offseason for a team: its saves, the move log of the one being
// worked on, and the cap state replayed from that log. The first move creates
// a save automatically. Account saves are written a moment after the last
// change; device saves are written at once.
export function useOffseason(team, cap, user) {
  const signedIn = !!user;
  const [saves, setSaves] = useState(null);
  const [activeId, setActiveId] = useState(null);
  const [moves, setMoves] = useState([]);
  const [status, setStatus] = useState('idle'); // idle | saving | saved | error
  const [error, setError] = useState(null);
  const timer = useRef(null);
  const pending = useRef(null);

  // Load the team's saves and open the last one used.
  useEffect(() => {
    if (!team) return undefined;
    let live = true;
    setSaves(null);
    listSaves(team, signedIn)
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
      const saved = await updateSave(job.id, { moves: job.moves }, signedIn);
      setSaves((list) => list?.map((s) => (s.id === job.id ? { ...s, ...saved } : s)) || list);
      setStatus('saved');
    } catch (e) {
      setStatus('error');
      setError(e.message || 'Save failed');
    }
  }, [signedIn]);
  useEffect(() => () => { flush(); }, [flush]);

  const persist = useCallback((id, next) => {
    pending.current = { id, moves: next };
    clearTimeout(timer.current);
    if (signedIn) { setStatus('saving'); timer.current = setTimeout(flush, 700); }
    else flush();
  }, [signedIn, flush]);

  const commit = useCallback(async (next) => {
    setMoves(next);
    setError(null);
    if (activeId != null) { persist(activeId, next); return; }
    try {
      setStatus('saving');
      const save = await createSave({ team, name: `${teamName(team)} offseason`, moves: next }, signedIn);
      setSaves((list) => [save, ...(list || [])]);
      setActiveId(save.id);
      writeActive(team, save.id);
      setStatus('saved');
    } catch (e) {
      setStatus('error');
      setError(e.message || 'Save failed');
    }
  }, [activeId, persist, team, signedIn]);

  const addMove = useCallback((m) => commit([...moves, { ...m, at: new Date().toISOString() }]), [moves, commit]);
  const addMoves = useCallback((list) => {
    const at = new Date().toISOString();
    return commit([...moves, ...list.map((m) => ({ ...m, at }))]);
  }, [moves, commit]);
  const undo = useCallback(() => moves.length && commit(moves.slice(0, -1)), [moves, commit]);
  const removeMove = useCallback((i) => commit(moves.filter((_, k) => k !== i)), [moves, commit]);
  const reset = useCallback(() => commit([]), [commit]);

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
    addMove, addMoves, undo, removeMove, wouldBreak, reset, open, newSave, rename, remove, ensure,
  };
}
