import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import { api } from '../lib/api.js';
import { summarize, summaryText } from '../lib/offseasonSummary.js';
import { OffseasonSummary } from './OffseasonSummary.jsx';
import { Button } from './ui/Button.jsx';
import { Skeleton } from './ui/Skeleton.jsx';

// Signed-out links made on this device: save id → { slug, key, updated_at }.
// The key is the link's edit key, needed to update or take it down.
const ANON_KEY = 'gmdesk_anon_shares';
function readAnon() {
  try { return JSON.parse(localStorage.getItem(ANON_KEY) || '{}') || {}; } catch { return {}; }
}
function writeAnon(saveId, entry) {
  try {
    const all = readAnon();
    if (entry) all[saveId] = entry; else delete all[saveId];
    localStorage.setItem(ANON_KEY, JSON.stringify(all));
  } catch { /* storage blocked: the link still works, it just can't be edited later */ }
}

// The open offseason as a summary, with ways to pass it on: copy as text,
// or a public link (the link holds a fixed copy until it's updated). Signed
// in, the link belongs to the account; signed out, this device keeps the key
// that can update or take it down.
export function SummaryTab({ cap, off, onStart }) {
  const navigate = useNavigate();
  const save = off.active;
  const summary = useMemo(() => (cap && save ? summarize(cap, { name: save.name, moves: off.moves }) : null), [cap, save, off.moves]);
  const [share, setShare] = useState(null); // { slug, updated_at, key? } | null
  const [busy, setBusy] = useState(false);
  const accountLink = off.signedIn && save && typeof save.id === 'number';
  const anonLink = !off.signedIn && !!save;
  const canLink = accountLink || anonLink;

  useEffect(() => {
    setShare(null);
    if (!save) return undefined;
    if (anonLink) { setShare(readAnon()[String(save.id)] || null); return undefined; }
    if (!accountLink) return undefined;
    let live = true;
    api.getOffseasonShare(save.id).then((r) => live && setShare(r)).catch(() => {});
    return () => { live = false; };
  }, [accountLink, anonLink, save?.id]);

  if (!cap || off.loading) return <div className="max-w-[1680px] mx-auto px-4 sm:px-6 mt-6"><Skeleton className="h-64" /></div>;
  if (!save) {
    return (
      <div className="max-w-[1680px] mx-auto px-4 sm:px-6 mt-6">
        <p className="text-[15px] text-text-secondary max-w-[60ch]">Start an offseason to see its summary here: every move, the draft class and where the cap ends up.</p>
        <div className="mt-3"><Button onClick={onStart}>Go to the offseason</Button></div>
      </div>
    );
  }

  const url = share ? `${window.location.origin}/o/${share.slug}` : null;
  // The save was written after the link's copy was taken.
  const stale = !!share && !!save.updated_at && new Date(save.updated_at) - new Date(share.updated_at) > 2000;
  const copy = async (text, ok) => {
    try { await navigator.clipboard.writeText(text); toast.success(ok); } catch { toast.error('Couldn’t copy. Select and copy it by hand.'); }
  };
  const makeLink = async () => {
    setBusy(true);
    try {
      let r;
      if (accountLink) {
        r = await api.shareOffseason(save.id, summary);
      } else {
        try {
          r = await api.shareOffseasonAnon(summary, share?.key ? { slug: share.slug, key: share.key } : {});
        } catch (e) {
          // The old link is gone (taken down elsewhere): make a new one.
          if (e.status !== 404 || !share) throw e;
          r = await api.shareOffseasonAnon(summary);
        }
        writeAnon(String(save.id), { slug: r.slug, key: r.key, updated_at: r.updated_at });
      }
      setShare(r);
      await copy(`${window.location.origin}/o/${r.slug}`, share ? 'Link updated and copied' : 'Link created and copied');
    } catch (e) {
      toast.error(e.message || 'Couldn’t create the link');
    } finally {
      setBusy(false);
    }
  };
  const stop = async () => {
    setBusy(true);
    try {
      if (accountLink) await api.unshareOffseason(save.id);
      else if (share?.key) {
        try { await api.unshareOffseasonAnon(share.slug, share.key); } catch (e) { if (e.status !== 404) throw e; }
        writeAnon(String(save.id), null);
      }
      setShare(null);
      toast.success('Link taken down');
    } catch (e) {
      toast.error(e.message || 'Couldn’t take the link down');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="max-w-[1680px] mx-auto px-4 sm:px-6 mt-6 grid gap-5">
      <section aria-label="Share this offseason" className="flex flex-wrap items-center gap-x-4 gap-y-2 bg-panel border border-border-subtle rounded-lg px-4 py-3">
        <div className="flex-1 min-w-[220px]">
          <h2 className="text-[16px] font-bold font-semi text-text-primary">{save.name}</h2>
          <p className="text-[13px] text-text-secondary">
            {url
              ? <>Shared at <a href={url} target="_blank" rel="noreferrer" className="text-accent underline break-all">{url.replace(/^https?:\/\//, '')}</a>, as of {new Date(share.updated_at).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}.{' '}
                {stale ? <b className="text-text-primary">You’ve made moves since. Update the link to show them.</b> : 'Update the link after more moves.'}</>
              : accountLink ? 'A link shows this summary as it is when you share it.'
                : anonLink ? 'A link shows this summary as it is when you share it. No account needed; you can update or take it down from this browser.'
                  : 'Anyone can copy the summary as text.'}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="secondary" onClick={() => copy(summaryText(summary, url), 'Summary copied')}>Copy as text</Button>
          {canLink ? (
            <>
              {url && <Button size="sm" variant="secondary" onClick={() => copy(url, 'Link copied')}>Copy link</Button>}
              <Button size="sm" onClick={makeLink} disabled={busy}>{url ? 'Update the link' : 'Share a link'}</Button>
              {url && (accountLink || share?.key) && <Button size="sm" variant="ghost" onClick={stop} disabled={busy}>Stop sharing</Button>}
              {anonLink && <Button size="sm" variant="ghost" onClick={() => navigate('/join')}>Sign in to keep it</Button>}
            </>
          ) : null}
        </div>
      </section>
      <OffseasonSummary summary={summary} />
    </div>
  );
}
