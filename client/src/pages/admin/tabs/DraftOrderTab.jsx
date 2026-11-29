import { useCallback, useEffect, useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { api, invalidateCache } from '../../../lib/api.js';
import { Card } from '../../../components/ui/Card.jsx';
import { Button } from '../../../components/ui/Button.jsx';
import { TeamLogo } from '../../../components/ui/TeamLogo.jsx';
import { CURRENT_DRAFT_YEAR as DRAFT_YEAR } from '../../../lib/draftYear.js';

export default function DraftOrderTab({ adminKey, syncYear, setSyncYear, refresh }) {
  // Scope selector that drives which sync handler runs.
  // 'r1' → Round 1 overwrite (hand-curated teams). 'r2r7' → rounds 2-7 only.
  const [orderSyncScope, setOrderSyncScope] = useState('projected');
  const [syncing, setSyncing] = useState(false);

  async function syncDraftOrderFromEspn(dry) {
    if (syncing) return;
    setSyncing(true);
    const id = toast.loading(dry ? 'Previewing from ESPN…' : 'Syncing draft order from ESPN…');
    try {
      const r = await api.syncDraftOrderFromEspn(adminKey, { year: syncYear, dry });
      toast.dismiss(id);
      // eslint-disable-next-line no-console
      console.log('[sync draft-order] result', r);
      if (dry) {
        toast(`Preview: ${r.round1} R1 picks fetched (${r.fetched} total)`, { duration: 8000 });
        if (r.samples?.[0]) {
          toast(`Sample: Pick ${r.samples[0].pick} → ${r.samples[0].team_abbr}`, { duration: 8000 });
        }
      } else {
        toast.success(`Updated ${r.updated}/${r.round1} picks`);
        invalidateCache('draft-order');
        refresh?.();
      }
    } catch (e) {
      toast.dismiss(id);
      toast.error(e.message);
    } finally {
      setSyncing(false);
    }
  }

  async function syncAllRoundsFromEspn(dry) {
    if (syncing) return;
    setSyncing(true);
    const id = toast.loading(dry ? 'Previewing all 7 rounds…' : 'Syncing all 7 rounds from ESPN…');
    try {
      const r = await api.syncAllRoundsFromEspn(adminKey, { year: syncYear, dry, includeR1: false });
      toast.dismiss(id);
      // eslint-disable-next-line no-console
      console.log('[sync all-rounds] result', r);
      const byRound = r.by_round ? Object.entries(r.by_round).map(([k, v]) => `R${k}:${v}`).join(' ') : '';
      if (dry) {
        toast(`Preview: ${r.would_update} picks across rounds · ${byRound}`, { duration: 10000 });
      } else {
        toast.success(`Inserted ${r.inserted}, updated ${r.updated} · ${byRound}`);
        invalidateCache('draft-order');
        refresh?.();
      }
    } catch (e) {
      toast.dismiss(id);
      toast.error(e.message);
    } finally {
      setSyncing(false);
    }
  }

  async function syncProjectedOrder(dry) {
    if (syncing) return;
    setSyncing(true);
    const id = toast.loading(dry ? 'Building projected order…' : 'Writing projected order…');
    try {
      const r = await api.syncProjectedOrder(adminKey, { year: syncYear, dry });
      toast.dismiss(id);
      // eslint-disable-next-line no-console
      console.log('[sync projected-order] result', r);
      const top = (r.round1 || []).slice(0, 5).map((p) => `${p.pick}.${p.team}${p.via ? '/' + p.via : ''}`).join(' ');
      const src = r.trades_source === 'wikipedia' ? 'Wikipedia' : 'saved file';
      for (const w of r.trade_warnings || []) toast(w, { duration: 12000, icon: '⚠' });
      if (dry) {
        toast(`Preview: ${r.picks} picks, ${r.trades_applied} traded picks (${src}) · ${top}`, { duration: 10000 });
      } else {
        toast.success(`Projected order saved: ${r.upserted} picks, ${r.trades_applied} traded picks (${src}) · ${top}`);
        invalidateCache('draft-order');
        refresh?.();
      }
    } catch (e) {
      toast.dismiss(id);
      toast.error(e.message);
    } finally {
      setSyncing(false);
    }
  }

  // Dispatcher used by the unified Draft Order tab form. Delegates to the
  // existing R1 / R2-R7 handlers based on the selected scope.
  function runOrderSync(dry) {
    if (orderSyncScope === 'projected') return syncProjectedOrder(dry);
    if (orderSyncScope === 'r2r7') return syncAllRoundsFromEspn(dry);
    return syncDraftOrderFromEspn(dry);
  }

  return (
    <div className="space-y-4">
      <Card className="p-4">
        <div className="mb-3">
          <h3 className="font-semibold text-text-primary">Sync draft order</h3>
          <p className="text-text-muted text-xs mt-0.5">
            <strong>Projected</strong> rebuilds all 7 rounds from live standings plus every
            traded pick, scanned from Wikipedia&apos;s draft article (falls back to
            server/src/data/pick-trades-YYYY.json; add corrections under &quot;manual&quot; there).
            Re-run it weekly during the season. ESPN publishes the official order after the Super Bowl; from then on use
            R1 / R2–R7, which include comp picks. Preview fetches without writing.
          </p>
        </div>
        <div className="flex items-center gap-3 flex-wrap">
          <div className="flex items-center gap-2">
            <label className="text-[11px] text-text-muted font-display uppercase tracking-wide">Year</label>
            <input
              type="number"
              value={syncYear}
              onChange={(e) => setSyncYear(parseInt(e.target.value, 10) || DRAFT_YEAR)}
              className="w-20 bg-bg-deep border border-border-focus rounded px-2 py-1.5 text-text-primary text-sm font-mono"
            />
          </div>
          <div className="flex items-center gap-2">
            <label className="text-[11px] text-text-muted font-display uppercase tracking-wide">Scope</label>
            <div className="flex rounded-md border border-border-focus overflow-hidden">
              {[
                { id: 'projected', label: 'Projected' },
                { id: 'r1', label: 'R1 only' },
                { id: 'r2r7', label: 'R2–R7' },
              ].map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setOrderSyncScope(opt.id)}
                  disabled={syncing}
                  className={`px-3 py-1.5 text-xs font-display transition ${
                    orderSyncScope === opt.id
                      ? 'bg-accent/[0.1] text-accent'
                      : 'text-text-secondary hover:text-text-primary'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
          <div className="flex items-center gap-2 ml-auto">
            <Button size="sm" variant="secondary" onClick={() => runOrderSync(true)} disabled={syncing}>
              {syncing ? '…' : 'Preview'}
            </Button>
            <Button size="sm" onClick={() => runOrderSync(false)} disabled={syncing}>
              {syncing ? 'Syncing…' : 'Sync'}
            </Button>
          </div>
        </div>
      </Card>
      <TeamNeedsCard adminKey={adminKey} />
    </div>
  );
}

// Per-team needs editor. Loads all draft_order rows (all rounds), groups by
// team (keeping the first non-empty needs we see since needs are logically
// per-team, not per-pick), and posts a bulk update via /admin/team-needs.
function TeamNeedsCard({ adminKey }) {
  const [rows, setRows] = useState(null);
  const [needsMap, setNeedsMap] = useState({}); // team → comma-separated string
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [reasons, setReasons] = useState({}); // team → [{position, reason}]

  async function derive() {
    if (!adminKey || busy) return;
    setBusy(true);
    const id = toast.loading('Reading ESPN rosters (depth charts, ages, contracts)…');
    try {
      const r = await api.deriveTeamNeeds(adminKey);
      const map = { ...needsMap };
      const why = {};
      for (const t of r.teams || []) {
        if (!(t.team in map)) continue;
        map[t.team] = t.needs.join(', ');
        why[t.team] = t.detail.slice(0, t.needs.length);
      }
      setNeedsMap(map);
      setReasons(why);
      setDirty(true);
      toast.success(`Suggested needs for ${Object.keys(why).length} teams from ${r.season} rosters. Review, then Save.`, { id });
    } catch (e) {
      toast.error(e.message || 'Derive failed', { id });
    } finally {
      setBusy(false);
    }
  }

  const load = useCallback(async () => {
    if (!adminKey) return;
    try {
      const data = await api.adminGetDraftOrder(adminKey, { round: 'all' });
      setRows(data);
      // Build initial needsMap from the first row seen per team with non-empty needs
      const map = {};
      const seen = new Set();
      for (const r of data) {
        if (seen.has(r.team)) continue;
        seen.add(r.team);
        const needs = Array.isArray(r.team_needs) ? r.team_needs.join(', ') : '';
        map[r.team] = needs;
      }
      // Also include teams that have only empty needs (ensure every team has an entry)
      for (const r of data) if (!(r.team in map)) map[r.team] = '';
      setNeedsMap(map);
      setDirty(false);
    } catch (e) {
      console.error('[team-needs load]', e);
      toast.error('Failed to load draft order');
    }
  }, [adminKey]);

  useEffect(() => { load(); }, [load]);

  // Unique team list sorted by their earliest pick number — matches the order
  // teams will actually pick in, so the editor reads like a draft order.
  const teamsInOrder = useMemo(() => {
    if (!rows) return [];
    const firstPick = new Map();
    for (const r of rows) {
      if (!firstPick.has(r.team) || r.pick_number < firstPick.get(r.team)) {
        firstPick.set(r.team, r.pick_number);
      }
    }
    return [...firstPick.entries()]
      .sort((a, b) => a[1] - b[1])
      .map(([team, pick]) => ({ team, firstPick: pick }));
  }, [rows]);

  function updateNeeds(team, value) {
    setNeedsMap((prev) => ({ ...prev, [team]: value }));
    setDirty(true);
  }

  async function saveAll() {
    if (!adminKey) return;
    setBusy(true);
    try {
      const payload = {};
      for (const [team, str] of Object.entries(needsMap)) {
        payload[team] = str
          .split(',')
          .map((s) => s.trim().toUpperCase())
          .filter(Boolean);
      }
      const res = await api.adminSetTeamNeeds(adminKey, payload);
      toast.success(`Updated ${res.rows_updated} draft_order rows`);
      setDirty(false);
      // Also bust any cached draft order so the team-mock page picks up the
      // new needs on next visit.
      invalidateCache('draft-order');
    } catch (e) {
      console.error('[team-needs save]', e);
      toast.error(e.message || 'Save failed');
    } finally {
      setBusy(false);
    }
  }

  if (!rows) {
    return (
      <Card className="p-5">
        <div className="text-text-muted text-sm">Loading draft order…</div>
      </Card>
    );
  }

  return (
    <Card className="p-5">
      <div className="flex items-center justify-between mb-3 flex-wrap gap-2">
        <div>
          <h3 className="font-semibold text-text-primary">Team Needs</h3>
          <p className="text-text-muted text-xs mt-0.5">
            Propagates to every draft_order row for that team across all 7 rounds.
            The team-mock bot uses these to weight BPA picks toward positions of need.
            <strong> Derive from rosters</strong> scores every starter on ESPN depth charts by
            draft pedigree / pay, contract end and age, and fills in suggestions (not saved
            until you click Save).
          </p>
        </div>
        <div className="flex gap-2">
          <Button size="sm" variant="ghost" onClick={load} disabled={busy}>
            Reload
          </Button>
          <Button size="sm" variant="secondary" onClick={derive} disabled={busy}>
            Derive from rosters
          </Button>
          <Button size="sm" onClick={saveAll} disabled={busy || !dirty}>
            {busy ? 'Saving…' : dirty ? 'Save Needs' : 'Saved'}
          </Button>
        </div>
      </div>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
        {teamsInOrder.map(({ team, firstPick }) => (
          <div key={team} className="p-2 rounded-md border border-border-subtle bg-bg-surface/40">
          <div className="flex items-center gap-2">
            <span className="font-mono text-[11px] text-text-muted w-6 text-right shrink-0">
              #{firstPick}
            </span>
            <TeamLogo abbr={team} size="xs" />
            <span className="font-display font-bold text-[11px] uppercase tracking-wide text-text-primary w-10 shrink-0">
              {team}
            </span>
            <input
              value={needsMap[team] || ''}
              onChange={(e) => updateNeeds(team, e.target.value)}
              placeholder="QB, WR, OT, EDGE"
              className="flex-1 bg-bg-deep border border-border-focus rounded px-2 py-1 text-text-primary text-xs uppercase min-w-0"
            />
          </div>
          {reasons[team]?.length > 0 && (
            <ul className="mt-1 ml-8 text-[11px] text-text-muted leading-snug">
              {reasons[team].map((d) => (
                <li key={d.position}>
                  <span className="font-mono text-text-secondary">{d.position}</span> {d.reason}
                </li>
              ))}
            </ul>
          )}
          </div>
        ))}
      </div>
    </Card>
  );
}
