import { useEffect, useRef } from 'react';
import { FreeAgencyTab } from './FreeAgencyTab.jsx';

// Free agents at a position, in a drawer over whatever view the user is on,
// so filling a hole doesn't mean leaving the depth chart (or the overview):
// sign here and watch the view behind update. Esc or the backdrop closes it.
export function FreeAgentDrawer({ pos, onClose, cap, off, scoutNeeds, onFullMarket }) {
  const panel = useRef(null);
  const open = !!pos;
  useEffect(() => {
    if (!open) return;
    const onKey = (e) => { if (e.key === 'Escape' && !document.querySelector('[role="dialog"][aria-modal="true"]:not([data-drawer])')) onClose(); };
    window.addEventListener('keydown', onKey);
    // Search first with a mouse; on touch, the drawer itself (no keyboard popping up over the list).
    const fine = window.matchMedia?.('(pointer: fine)').matches;
    const t = setTimeout(() => (fine ? panel.current?.querySelector('input[type="search"]') : panel.current)?.focus({ preventScroll: true }), 50);
    return () => { window.removeEventListener('keydown', onKey); clearTimeout(t); };
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-40" role="dialog" aria-modal="true" data-drawer aria-label={`Free agents at ${pos}`}>
      <button type="button" aria-label="Close free agents" onClick={onClose} className="absolute inset-0 bg-black/45 animate-[fade-in_160ms_ease-out]" />
      <div ref={panel} tabIndex={-1} className="outline-none absolute right-0 top-0 bottom-0 w-full sm:w-[min(640px,92vw)] bg-bg-deep border-l border-border-subtle shadow-[-16px_0_40px_-16px_rgb(0_0_0/0.5)] flex flex-col animate-[drawer-in_220ms_cubic-bezier(0.16,1,0.3,1)]">
        <div className="flex items-center gap-3 px-4 h-14 border-b border-border-subtle shrink-0">
          <h2 className="flex-1 text-[17px] font-bold font-semi text-text-primary">Free agents</h2>
          {onFullMarket && <button type="button" onClick={onFullMarket} className="text-[13px] text-text-secondary hover:text-text-primary underline underline-offset-2">Open the full market</button>}
          <button type="button" onClick={onClose} aria-label="Close" className="w-9 h-9 grid place-items-center rounded-md hover:bg-text-primary/[0.06] text-text-secondary">
            <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 3.5l9 9M12.5 3.5l-9 9" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
          </button>
        </div>
        <div className="flex-1 overflow-y-auto overscroll-contain p-3 sm:p-4">
          <FreeAgencyTab key={pos} variant="drawer" initialPos={pos} cap={cap} off={off} scoutNeeds={scoutNeeds} />
        </div>
      </div>
    </div>
  );
}
