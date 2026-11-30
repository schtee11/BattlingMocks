import { useCallback, useEffect, useState } from 'react';

// How many lowballs each player has turned down in an offseason, kept with
// the save on this device so a reload doesn't reset him. Shared by the
// contract desk and free agency. { [playerKey]: count }
const keyOf = (seed) => `gmdesk_firm_${seed}`;
const read = (seed) => {
  try { return JSON.parse(localStorage.getItem(keyOf(seed)) || '{}') || {}; } catch { return {}; }
};

export function useFirmness(seed) {
  const [firm, setFirm] = useState(() => read(seed));
  useEffect(() => { setFirm(read(seed)); }, [seed]);
  const lowball = useCallback((key) => {
    setFirm((f) => {
      const next = { ...f, [key]: (f[key] || 0) + 1 };
      try { localStorage.setItem(keyOf(seed), JSON.stringify(next)); } catch { /* storage full or blocked */ }
      return next;
    });
  }, [seed]);
  return [firm, lowball];
}
