import { useCallback, useEffect, useState } from 'react';
import { TEAMS } from '../lib/teams.js';

// The franchise the user runs. Team-first product: every Front Office view is
// scoped to it. Stored per device; all mounted hooks stay in sync through a
// window event (same tab) and the storage event (other tabs).
const KEY = 'gmdesk_team';
const EVENT = 'gmdesk:team';

function read() {
  try {
    const v = localStorage.getItem(KEY);
    return v && TEAMS[v] ? v : null;
  } catch {
    return null;
  }
}

export function useMyTeam() {
  const [team, setTeamState] = useState(read);

  useEffect(() => {
    const sync = () => setTeamState(read());
    const onStorage = (e) => { if (e.key === KEY) sync(); };
    window.addEventListener(EVENT, sync);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(EVENT, sync);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  const setTeam = useCallback((abbr) => {
    try {
      if (abbr && TEAMS[abbr]) localStorage.setItem(KEY, abbr);
      else localStorage.removeItem(KEY);
    } catch { /* storage unavailable: keep in memory only */ }
    setTeamState(abbr && TEAMS[abbr] ? abbr : null);
    window.dispatchEvent(new Event(EVENT));
  }, []);

  return [team, setTeam];
}
