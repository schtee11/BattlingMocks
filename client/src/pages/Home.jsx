import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../lib/api.js';
import { Panel, Stat } from '../components/ui/Card.jsx';
import { Button } from '../components/ui/Button.jsx';
import { PositionBadge } from '../components/ui/Badge.jsx';
import { TeamLogo } from '../components/ui/TeamLogo.jsx';
import { Skeleton } from '../components/ui/Skeleton.jsx';
import { usePageMeta } from '../hooks/usePageMeta.js';
import { BRAND_NAME } from '../lib/brand.js';
import { CURRENT_DRAFT_YEAR as DRAFT_YEAR, DRAFT_START, DRAFT_KICKOFF_LABEL as DRAFT_DATE_LABEL, DRAFT_LOCATION } from '../lib/draftYear.js';

// Home = a front-office overview of the current draft built from live data:
// projected first round (standings + every traded pick), the consensus board,
// and the prediction contest as a secondary block.

function daysUntil(date) {
  return Math.max(0, Math.ceil((date.getTime() - Date.now()) / 86_400_000));
}

// "New York Jets (via IND)" → "IND"
const viaOf = (teamName) => teamName?.match(/\(via ([A-Z]{2,3})\)/)?.[1] || null;

function RowsSkeleton({ rows = 10 }) {
  return (
    <div className="p-3 space-y-2">
      {Array.from({ length: rows }, (_, i) => <Skeleton key={i} className="h-5 w-full" />)}
    </div>
  );
}

export default function Home() {
  usePageMeta({
    title: `${BRAND_NAME} · ${DRAFT_YEAR} NFL Mock Draft & Big Board`,
    description:
      `7-round ${DRAFT_YEAR} NFL mock drafts with trades, a live projected draft order with every traded pick, the consensus big board, and a draft-night prediction contest.`,
    suffix: false,
    path: '/',
  });

  const [order, setOrder] = useState(null);
  const [players, setPlayers] = useState(null);
  const [stats, setStats] = useState(null);

  useEffect(() => {
    let live = true;
    api.getDraftOrder().then((r) => live && setOrder(r)).catch(() => live && setOrder([]));
    api.getPlayers().then((r) => live && setPlayers(r)).catch(() => live && setPlayers([]));
    api.getStats().then((r) => live && setStats(r)).catch(() => {});
    return () => { live = false; };
  }, []);

  const round1 = useMemo(() => (order || []).filter((r) => (r.round ?? 1) === 1).slice(0, 32), [order]);
  const top = useMemo(() => (players || []).slice(0, 32), [players]);
  const multiFirsts = useMemo(() => {
    const n = {};
    for (const r of round1) n[r.team] = (n[r.team] || 0) + 1;
    return Object.entries(n).filter(([, c]) => c > 1).map(([t, c]) => `${t} ×${c}`);
  }, [round1]);

  const isLocked = !!stats?.is_locked;
  const days = daysUntil(DRAFT_START);

  return (
    <div className="max-w-7xl mx-auto px-4 py-6">
      {/* Header strip */}
      <header className="flex flex-col lg:flex-row lg:items-end lg:justify-between gap-4 pb-4 border-b border-border-subtle">
        <div>
          <div className="caption">{DRAFT_DATE_LABEL} · {DRAFT_LOCATION}</div>
          <h1 className="display-xl text-display text-text-primary mt-0.5">{DRAFT_YEAR} NFL Draft</h1>
          <p className="text-[13px] text-text-secondary mt-1 max-w-2xl">
            Run any team through all seven rounds against needs-aware CPU teams, with trades,
            on the live projected order.
          </p>
        </div>
        <div className="flex items-end gap-6">
          <Stat label="Days to Round 1" value={days} />
          <Stat label="Prospects ranked" value={players ? players.filter((p) => p.consensus_rank != null).length.toLocaleString() : '—'} />
          <div className="flex gap-2 pb-0.5">
            <Link to="/team-mock"><Button size="lg">Start a mock draft</Button></Link>
            <Link to="/my-board"><Button size="lg" variant="secondary">Big board</Button></Link>
          </div>
        </div>
      </header>

      <div className="grid lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] gap-4 mt-4">
        {/* Projected first round */}
        <Panel
          title="Projected first round"
          actions={
            multiFirsts.length > 0 && (
              <span className="text-xs text-text-muted hidden sm:inline">Multiple firsts: {multiFirsts.join(', ')}</span>
            )
          }
        >
          {!order ? <RowsSkeleton /> : round1.length === 0 ? (
            <p className="p-3 text-[13px] text-text-muted">Draft order not available yet.</p>
          ) : (
            <div className="max-h-[640px] overflow-y-auto">
              <table className="data-table">
                <thead>
                  <tr>
                    <th className="num w-10">Pick</th>
                    <th>Team</th>
                    <th className="hidden sm:table-cell">Top needs</th>
                  </tr>
                </thead>
                <tbody>
                  {round1.map((r) => {
                    const via = viaOf(r.team_name);
                    return (
                      <tr key={r.pick_number}>
                        <td className="num text-text-muted">{r.pick_number}</td>
                        <td>
                          <div className="flex items-center gap-2">
                            <TeamLogo abbr={r.team} size="xs" />
                            <span className="font-medium">{r.team}</span>
                            {via && <span className="text-xs text-text-muted">via {via}</span>}
                          </div>
                        </td>
                        <td className="hidden sm:table-cell">
                          <div className="flex gap-1">
                            {(r.team_needs || []).slice(0, 4).map((n) => <PositionBadge key={n} position={n} />)}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          <p className="px-3 py-2 text-xs text-text-muted border-t border-border-subtle">
            Current standings plus every traded pick. Official order after the Super Bowl.
          </p>
        </Panel>

        <div className="flex flex-col gap-4 min-w-0">
          {/* Consensus board */}
          <Panel
            title="Consensus big board"
            actions={<Link to="/my-board" className="text-xs text-accent hover:underline">Build your board</Link>}
          >
            {!players ? <RowsSkeleton /> : (
              <div className="max-h-[440px] overflow-y-auto">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th className="num w-10">Rk</th>
                      <th>Player</th>
                      <th className="w-14">Pos</th>
                      <th className="hidden sm:table-cell">School</th>
                    </tr>
                  </thead>
                  <tbody>
                    {top.map((p) => (
                      <tr key={p.id}>
                        <td className="num text-text-muted">{p.consensus_rank ?? p.rank}</td>
                        <td className="font-medium truncate max-w-[180px]">{p.name}</td>
                        <td><PositionBadge position={p.position} /></td>
                        <td className="hidden sm:table-cell text-text-secondary truncate max-w-[160px]">{p.school}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Panel>

          {/* Contest (secondary) */}
          <Panel title="Round 1 prediction contest">
            <div className="p-3">
              <p className="text-[13px] text-text-secondary">
                Predict all 32 first-round picks before kickoff. Entries are scored live on draft
                night against the real picks.
              </p>
              <div className="grid grid-cols-3 gap-3 mt-3">
                <Stat label="Entries" value={stats?.total_mocks ?? '—'} />
                <Stat label="Status" value={isLocked ? 'Locked' : 'Open'} tone={isLocked ? undefined : 'positive'} />
                <Stat label="Top score" value={stats?.highest_score || '—'} />
              </div>
              <div className="flex gap-2 mt-3">
                <Link to={isLocked ? '/live' : '/draft'}>
                  <Button size="sm" variant="secondary">{isLocked ? 'Follow draft night' : 'Make predictions'}</Button>
                </Link>
                <Link to="/leaderboard"><Button size="sm" variant="ghost">Leaderboard</Button></Link>
              </div>
            </div>
          </Panel>
        </div>
      </div>

      <footer className="mt-8 pt-4 border-t border-border-subtle flex flex-wrap items-center justify-between gap-2 text-xs text-text-muted">
        <span className="flex gap-4">
          <span>{BRAND_NAME} · {DRAFT_YEAR} NFL Draft</span>
          <Link to="/guide" className="hover:text-text-primary">Mock draft guide</Link>
          <Link to="/about" className="hover:text-text-primary">About</Link>
        </span>
        <span>Data: ESPN standings and rosters, Wikipedia traded-pick records, NFL Mock Draft Database consensus board.</span>
      </footer>
    </div>
  );
}
