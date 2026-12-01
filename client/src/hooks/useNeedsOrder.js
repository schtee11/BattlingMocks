import { useCallback, useEffect, useState } from 'react';

// The GM's own order of team needs for an offseason, kept with the save on
// this device: { top: ['QB', 'CB', ...], off: ['RB'] } (off = not a need),
// or null to follow the data. Every component that shows needs reads the
// same value; a change is broadcast so they stay in step.
const keyOf = (seed) => `gmdesk_needs_${seed}`;
const EVENT = 'gmdesk-needs';
const read = (seed) => {
  try {
    const v = JSON.parse(localStorage.getItem(keyOf(seed)) || 'null');
    return v && Array.isArray(v.top) ? { top: v.top, off: Array.isArray(v.off) ? v.off : [] } : null;
  } catch { return null; }
};

export function useNeedsOrder(seed) {
  const [order, setState] = useState(() => read(seed));
  useEffect(() => {
    setState(read(seed));
    const on = (e) => { if (e.detail === seed) setState(read(seed)); };
    window.addEventListener(EVENT, on);
    return () => window.removeEventListener(EVENT, on);
  }, [seed]);
  const setOrder = useCallback((next) => {
    try {
      if (next) localStorage.setItem(keyOf(seed), JSON.stringify(next));
      else localStorage.removeItem(keyOf(seed));
    } catch { /* storage full or blocked */ }
    setState(next);
    window.dispatchEvent(new CustomEvent(EVENT, { detail: seed }));
  }, [seed]);
  return [order, setOrder];
}
