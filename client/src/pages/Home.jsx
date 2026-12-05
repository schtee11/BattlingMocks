import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../lib/api.js';
import { useMyTeam } from '../hooks/useMyTeam.js';
import { usePageMeta } from '../hooks/usePageMeta.js';
import { BRAND_NAME } from '../lib/brand.js';
import { TEAMS, teamName, teamTheme } from '../lib/teams.js';
import { CURRENT_DRAFT_YEAR as DRAFT_YEAR, DRAFT_START, DRAFT_KICKOFF_LABEL, DRAFT_LOCATION } from '../lib/draftYear.js';
import { viaOf } from '../lib/draftCapital.js';
import { normalizePos } from '../lib/botPicker.js';
import { FranchiseWall } from '../components/FranchiseWall.jsx';
import { Button } from '../components/ui/Button.jsx';
import { PositionBadge } from '../components/ui/Badge.jsx';
import { TeamLogo } from '../components/ui/TeamLogo.jsx';
import { Skeleton } from '../components/ui/Skeleton.jsx';

// Home: the start of a front-office session. The first viewport's working
// part is the franchise picker itself; the league at a glance sits beside it.
export default function Home() {
  usePageMeta({
    title: `${BRAND_NAME} · ${DRAFT_YEAR} NFL offseason simulator and mock draft`,
    description: `Run an NFL front office through the ${DRAFT_YEAR} offseason: draft capital, team needs, the projected order with every traded pick, and a seven-round mock draft with trades.`,
    suffix: false,
    path: '/',
  });
  const [team, setTeam] = useMyTeam();
  const navigate = useNavigate();
  const [order, setOrder] = useState(null);
  const [players, setPlayers] = useState(null);

  useEffect(() => {
    let live = true;
    api.getDraftOrder().then((r) => live && setOrder(r)).catch(() => live && setOrder([]));
    api.getPlayers().then((r) => live && setPlayers(r)).catch(() => live && setPlayers([]));
    return () => { live = false; };
  }, []);

  const round1 = useMemo(() => (order || []).filter((r) => (r.round ?? 1) === 1).slice(0, 32), [order]);
  const top10 = useMemo(() => (players || []).filter((p) => p.consensus_rank != null).slice(0, 10), [players]);
  const days = Math.max(0, Math.ceil((DRAFT_START.getTime() - Date.now()) / 86_400_000));

  const choose = (id) => { setTeam(id); navigate('/office'); };

  return (
    <div className="pb-24 md:pb-12">
      <div className="max-w-[1680px] mx-auto px-4 sm:px-6 pt-8 sm:pt-12">
        <header className="flex flex-col lg:flex-row lg:items-end lg:justify-between gap-6">
          <div className="min-w-0">
            <h1 className="font-cond font-extrabold text-[44px] sm:text-[64px] leading-[0.92] tracking-[-0.015em] text-balance">
              Run an NFL front office.
            </h1>
            <p className="text-[17px] text-text-secondary mt-4 max-w-[60ch] leading-relaxed">
              Pick a franchise and take it through the {DRAFT_YEAR} offseason: re-sign or tag your free agents, clear
              cap space with real contracts, then run a seven-round draft whose class signs onto your cap.
            </p>
          </div>
          <div className="shrink-0 flex items-end gap-4 lg:text-right lg:flex-row-reverse">
            <div className="figure text-[56px] leading-[0.85]">{days}</div>
            <div className="text-[13px] text-text-secondary leading-snug pb-0.5">
              <div className="font-semibold text-text-primary text-[14px]">days to the {DRAFT_YEAR} draft</div>
              <div>{DRAFT_KICKOFF_LABEL}, {DRAFT_LOCATION}</div>
            </div>
          </div>
        </header>

        {team && (
          <div
            className="mt-8 flex flex-wrap items-center gap-4 px-4 py-3"
            style={{ ...teamTheme(team), background: "var(--team)", color: "var(--team-ink)", boxShadow: "inset 0 -4px 0 var(--team-stripe)" }}
          >
            <span className="logo-plate w-11 h-11 shrink-0"><TeamLogo abbr={team} size="md" /></span>
            <div className="flex-1 min-w-[180px]">
              <div className="text-[13px] opacity-85">Your franchise</div>
              <div className="font-cond font-extrabold uppercase text-[26px] leading-none">{teamName(team)}</div>
            </div>
            <div className="flex gap-2">
              <Button size="lg" onClick={() => navigate("/office")}>Run the {DRAFT_YEAR} offseason</Button>
              <button
                type="button"
                onClick={() => navigate("/team-mock", { state: { team } })}
                className="h-10 px-4 rounded-md text-[15px] font-semibold font-semi border hover:bg-white/10"
                style={{ borderColor: "color-mix(in srgb, var(--team-ink) 45%, transparent)" }}
              >
                Just the draft
              </button>
            </div>
          </div>
        )}

        <section className="mt-10" aria-labelledby="wall-h">
          <h2 id="wall-h" className="text-[19px] font-bold font-semi mb-4">{team ? "Switch franchise" : "Choose your franchise"}</h2>
          <FranchiseWall value={team} onSelect={choose} />
        </section>

        <div className="mt-12 grid gap-5 xl:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] items-start">
          <section className="bg-panel border border-border-subtle rounded-lg">
            <header className="flex items-center justify-between px-4 h-12 border-b border-border-subtle">
              <h2 className="text-[17px] font-bold font-semi">Projected first round</h2>
              <Link to="/league" className="text-[13px] font-semibold text-accent hover:underline">All 7 rounds</Link>
            </header>
            {!order ? <div className="p-4 space-y-2">{Array.from({ length: 8 }, (_, i) => <Skeleton key={i} className="h-7" />)}</div> : (
              <ol className="grid sm:grid-cols-2">
                {round1.map((r) => {
                  const via = viaOf(r.team_name);
                  return (
                    <li key={r.pick_number} className={`flex items-center gap-3 px-4 h-11 border-b border-border-subtle ${r.team === team ? "bg-accent/[0.08]" : ""}`}>
                      <span className="figure text-[19px] w-6 text-right text-text-muted">{r.pick_number}</span>
                      <TeamLogo abbr={r.team} size="xs" />
                      <span className="font-semibold text-[14px]">{TEAMS[r.team]?.name || r.team}</span>
                      {via && <span className="text-xs text-text-muted">from {via}</span>}
                    </li>
                  );
                })}
              </ol>
            )}
          </section>

          <section className="bg-panel border border-border-subtle rounded-lg">
            <header className="flex items-center justify-between px-4 h-12 border-b border-border-subtle">
              <h2 className="text-[17px] font-bold font-semi">Consensus top 10</h2>
              <Link to="/my-board" className="text-[13px] font-semibold text-accent hover:underline">Build your board</Link>
            </header>
            {!players ? <div className="p-4"><Skeleton className="h-40" /></div> : (
              <ol>
                {top10.map((p) => (
                  <li key={p.id} className="flex items-center gap-3 px-4 h-11 border-b border-border-subtle last:border-0">
                    <span className="figure text-[19px] w-6 text-right text-text-muted">{p.consensus_rank}</span>
                    <span className="font-semibold text-[14px] flex-1 truncate">{p.name}</span>
                    <PositionBadge position={normalizePos(p.position)} />
                    <span className="text-[13px] text-text-muted w-32 truncate text-right hidden sm:block">{p.school}</span>
                  </li>
                ))}
              </ol>
            )}
          </section>
        </div>
      </div>

      <footer className="max-w-[1680px] mx-auto px-4 sm:px-6 mt-12 pt-5 border-t border-border-subtle flex flex-wrap gap-x-6 gap-y-2 justify-between text-[13px] text-text-muted">
        <span className="flex gap-5">
          <span>{BRAND_NAME}, the {DRAFT_YEAR} NFL offseason</span>
          <Link to="/guide" className="hover:text-text-primary">Mock draft guide</Link>
          <Link to="/about" className="hover:text-text-primary">About</Link>
          <Link to="/privacy" className="hover:text-text-primary">Privacy</Link>
          <Link to="/terms" className="hover:text-text-primary">Terms</Link>
        </span>
        <span>Data: ESPN standings and rosters, Wikipedia traded-pick records, NFL Mock Draft Database consensus board.</span>
      </footer>
    </div>
  );
}
