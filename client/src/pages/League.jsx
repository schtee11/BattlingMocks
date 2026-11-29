import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../lib/api.js';
import { usePageMeta } from '../hooks/usePageMeta.js';
import { useMyTeam } from '../hooks/useMyTeam.js';
import { teamName } from '../lib/teams.js';
import { CURRENT_DRAFT_YEAR } from '../lib/draftYear.js';
import { capitalTable, pickValue, viaOf } from '../lib/draftCapital.js';
import { normalizePos } from '../lib/botPicker.js';
import { PageHeader } from '../components/ui/PageHeader.jsx';
import { Panel } from '../components/ui/Card.jsx';
import { PositionBadge } from '../components/ui/Badge.jsx';
import { TeamLogo } from '../components/ui/TeamLogo.jsx';
import { Skeleton } from '../components/ui/Skeleton.jsx';

export default function League() {
  usePageMeta({
    title: `${CURRENT_DRAFT_YEAR} NFL draft order`,
    description: `Projected ${CURRENT_DRAFT_YEAR} NFL draft order, all seven rounds, with every traded pick, team needs and the consensus big board.`,
  });
  const [myTeam] = useMyTeam();
  const [order, setOrder] = useState(null);
  const [players, setPlayers] = useState(null);
  const [round, setRound] = useState(1);

  useEffect(() => {
    let live = true;
    api.getDraftOrderAll().then((r) => live && setOrder(r)).catch(() => live && setOrder([]));
    api.getPlayers().then((r) => live && setPlayers(r)).catch(() => live && setPlayers([]));
    return () => { live = false; };
  }, []);

  const rows = useMemo(() => (order || []).filter((r) => (r.round ?? 1) === round), [order, round]);
  const traded = useMemo(() => (order || []).filter((r) => viaOf(r.team_name)).length, [order]);
  const capital = useMemo(() => capitalTable(order), [order]);
  const ranked = useMemo(() => (players || []).filter((p) => p.consensus_rank != null).slice(0, 50), [players]);

  return (
    <div className="max-w-[1680px] mx-auto px-4 sm:px-6 py-6 sm:py-8 pb-24 md:pb-10">
      <PageHeader
        title={`${CURRENT_DRAFT_YEAR} draft order`}
        description={`Projected from current standings, with ${order ? traded : '…'} traded picks applied. The official order, including compensatory picks, follows the Super Bowl.`}
      />

      <div className="mt-6 grid gap-5 xl:grid-cols-[minmax(0,1.5fr)_minmax(360px,1fr)]">
        <Panel
          title={`Round ${round}`}
          actions={
            <div role="tablist" aria-label="Round" className="flex rounded-md border border-border-subtle overflow-hidden">
              {[1, 2, 3, 4, 5, 6, 7].map((r) => (
                <button
                  key={r}
                  role="tab"
                  aria-selected={round === r}
                  onClick={() => setRound(r)}
                  className={`w-9 h-8 text-[14px] font-semibold font-semi transition-colors ${
                    round === r ? 'bg-text-primary text-bg-deep' : 'text-text-secondary hover:bg-text-primary/[0.06]'
                  }`}
                >
                  {r}
                </button>
              ))}
            </div>
          }
        >
          {!order ? <div className="p-4 space-y-2">{Array.from({ length: 12 }, (_, i) => <Skeleton key={i} className="h-8" />)}</div> : (
            <div className="overflow-x-auto">
              <table className="data-table">
                <thead>
                  <tr>
                    <th className="num w-14">Pick</th>
                    <th>Team</th>
                    <th className="hidden md:table-cell">Top needs</th>
                    <th className="num">Value</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => {
                    const via = viaOf(r.team_name);
                    const mine = r.team === myTeam;
                    return (
                      <tr key={r.pick_number} className={mine ? 'bg-accent/[0.07]' : ''}>
                        <td className="num"><span className="figure text-[20px]">{r.pick_number}</span></td>
                        <td>
                          <span className="flex items-center gap-2.5 min-w-0">
                            <TeamLogo abbr={r.team} size="sm" />
                            <span className="font-semibold truncate">{teamName(r.team)}</span>
                            {via && <span className="text-[13px] text-text-muted whitespace-nowrap">from {via}</span>}
                            {mine && <span className="text-xs font-semibold text-accent">Yours</span>}
                          </span>
                        </td>
                        <td className="hidden md:table-cell">
                          <span className="flex gap-1">{(r.team_needs || []).slice(0, 4).map((n) => <PositionBadge key={n} position={normalizePos(n)} />)}</span>
                        </td>
                        <td className="num text-text-secondary">{pickValue(r.pick_number).toLocaleString()}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Panel>

        <div className="grid gap-5 content-start min-w-0">
          <Panel title="Consensus big board" meta="Top 50" actions={<Link to="/my-board" className="text-[13px] font-semibold text-accent hover:underline">Build your own</Link>}>
            {!players ? <div className="p-4"><Skeleton className="h-64" /></div> : (
              <div className="max-h-[560px] overflow-y-auto">
                <table className="data-table">
                  <thead><tr><th className="num w-12">Rank</th><th>Prospect</th><th>Pos</th><th className="hidden sm:table-cell">School</th></tr></thead>
                  <tbody>
                    {ranked.map((p) => (
                      <tr key={p.id}>
                        <td className="num text-text-muted">{p.consensus_rank}</td>
                        <td className="font-semibold">{p.name}</td>
                        <td><PositionBadge position={normalizePos(p.position)} /></td>
                        <td className="hidden sm:table-cell text-text-secondary">{p.school}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Panel>
          <Panel title="Most draft capital" meta="Total chart value, all rounds">
            {!order ? <div className="p-4"><Skeleton className="h-32" /></div> : (
              <table className="data-table">
                <tbody>
                  {capital.slice(0, 8).map((c) => (
                    <tr key={c.team} className={c.team === myTeam ? 'font-semibold' : ''}>
                      <td className="num w-10 text-text-muted">{c.rank}</td>
                      <td><span className="flex items-center gap-2"><TeamLogo abbr={c.team} size="xs" />{teamName(c.team)}</span></td>
                      <td className="num">{c.value.toLocaleString()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Panel>
        </div>
      </div>
    </div>
  );
}
