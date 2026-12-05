import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import toast from 'react-hot-toast';
import { api } from '../lib/api.js';
import { useMyTeam } from '../hooks/useMyTeam.js';
import { useAuth } from '../hooks/useAuth.js';
import { useOffseason } from '../hooks/useOffseason.js';
import { usePageMeta } from '../hooks/usePageMeta.js';
import { TEAMS, teamName } from '../lib/teams.js';
import { CURRENT_DRAFT_YEAR } from '../lib/draftYear.js';
import { applyPickTrades, capitalTable, needFit, ordinal, supplyByPosition, teamNeeds, teamPicks } from '../lib/draftCapital.js';
import { normalizePos } from '../lib/botPicker.js';
import { TeamMasthead, MastheadTabs } from '../components/TeamMasthead.jsx';
import { TeamPicker } from '../components/TeamPicker.jsx';
import { Panel } from '../components/ui/Card.jsx';
import { Button } from '../components/ui/Button.jsx';
import { PositionBadge } from '../components/ui/Badge.jsx';
import { Skeleton } from '../components/ui/Skeleton.jsx';
import { CapTab, capFigures } from '../components/CapTab.jsx';
import { FreeAgencyTab } from '../components/FreeAgencyTab.jsx';
import { SummaryTab } from '../components/SummaryTab.jsx';
import { DepthChart } from '../components/DepthChart.jsx';
import { GMBar } from '../components/GMBar.jsx';
import { FreeAgentDrawer } from '../components/FreeAgentDrawer.jsx';
import { OfficeDraft } from './TeamMock.jsx';
import { applyNeedsOrder, needNames, rosterNeeds } from '../lib/teamNeeds.js';
import { useNeedsOrder } from '../hooks/useNeedsOrder.js';
import { capTotals, placeholderDraft, previewMove, replay } from '../lib/offseason.js';

const moneyShort = (v) => (v == null ? '—' : v >= 1e6 ? `$${(v / 1e6).toFixed(1)}M` : `$${Math.round(v / 1e3)}K`);
const ROUND_LABEL = ['', '1st', '2nd', '3rd', '4th', '5th', '6th', '7th'];

export default function FrontOffice() {
  const [team, setTeam] = useMyTeam();
  const navigate = useNavigate();
  const [order, setOrder] = useState(null);
  const [players, setPlayers] = useState(null);
  const [params, setParams] = useSearchParams();
  // The offseason is the front office's home; draft capital is a reference
  // view. (?tab=cap is the offseason's old address.)
  const tabParam = params.get('tab');
  // Draft capital is the draft tab's opening view (?tab=capital is its old address).
  const tab = tabParam === 'capital' ? 'draft' : ['fa', 'summary', 'draft', 'depth'].includes(tabParam) ? tabParam : 'cap';
  const location = useLocation();
  const [cap, setCap] = useState({ team: null, data: null, error: null });
  const capRequested = useRef(null);
  const { user } = useAuth();
  const capData = cap.team === team ? cap.data : null;
  const off = useOffseason(team, capData, user);
  // The draft runs inside the Front Office. Once started it stays mounted
  // (hidden on other tabs), so switching tabs mid-draft keeps the picks.
  // It drafts against the plan as it stood when the draft began.
  const [draftRun, setDraftRun] = useState(null);
  useEffect(() => { setDraftRun(null); }, [team]);
  // ?tab=draft&room=1 is the draft room itself (the top bar's Draft Room
  // link, a reload mid-draft): start it once the data is in.
  const wantRoom = tab === 'draft' && params.get('room') === '1';
  const startRef = useRef(null);
  const capReady = cap.team === team && !!cap.data;
  useEffect(() => {
    if (wantRoom && !draftRun && capReady && !off.loading) startRef.current?.();
  }, [wantRoom, draftRun, capReady, off.loading]);

  // Back from the draft room with a signed class.
  useEffect(() => {
    const n = location.state?.signedClass;
    if (!n) return;
    toast.success(`Draft class signed: ${n} rookie contract${n === 1 ? '' : 's'} added to your cap`, { id: 'signed-class' });
    navigate(`${location.pathname}${location.search}`, { replace: true, state: null });
  }, [location.state?.signedClass, location.pathname, location.search, navigate]);

  usePageMeta({
    title: team ? `${teamName(team)} front office` : 'Front office',
    description: `Run your NFL franchise's ${CURRENT_DRAFT_YEAR} offseason: re-sign or tag free agents, clear cap space, and draft a class on rookie contracts.`,
  });

  useEffect(() => {
    let live = true;
    api.getDraftOrderAll().then((r) => live && setOrder(r)).catch(() => live && setOrder([]));
    api.getPlayers().then((r) => live && setPlayers(r)).catch(() => live && setPlayers([]));
    return () => { live = false; };
  }, []);

  // Contracts load for every tab: draft capital reads the same live needs.
  useEffect(() => {
    if (!team || capRequested.current === team) return;
    capRequested.current = team;
    api.getTeamCap(team)
      .then((d) => capRequested.current === team && setCap({ team, data: d, error: null }))
      .catch((e) => {
        if (capRequested.current !== team) return;
        capRequested.current = null; // allow a retry on the next visit
        setCap({ team, data: null, error: e.message || 'request failed' });
      });
  }, [tab, team]);

  // The draft order after the open offseason's pick trades, so the pick
  // count, first-rounders, capital and pick list match what the team holds.
  const offPickState = off.result?.state;
  const tradedOrder = useMemo(
    () => (offPickState ? applyPickTrades(order, team, offPickState.picksIn || [], offPickState.picksOut || [], offPickState.pickOwner || {}) : order),
    [order, team, offPickState]
  );
  const picks = useMemo(() => teamPicks(tradedOrder, team), [tradedOrder, team]);
  const scoutNeeds = useMemo(() => teamNeeds(order, team), [order, team]);
  // One list of needs everywhere: from the live roster against the league
  // (lib/teamNeeds.js) once contracts load; the order's list until then.
  // The GM's own order, when he has set one, over the data's.
  const [needsOrder] = useNeedsOrder(String(off.active?.id ?? 'unsaved'));
  const liveNeeds = useMemo(() => (off.result?.state ? applyNeedsOrder(rosterNeeds(off.result.state, scoutNeeds), needsOrder) : null), [off.result, scoutNeeds, needsOrder]);
  const needs = useMemo(() => (liveNeeds ? needNames(liveNeeds, 6) : scoutNeeds), [liveNeeds, scoutNeeds]);
  // What the team's picks will cost once signed, before the draft is run.
  const classCost = useMemo(() => {
    const st = off.result?.state;
    if (!st || st.drafted || !picks?.length || !order) return null;
    // `picks` already reflects the offseason's trades.
    const mine = picks.filter((x) => (x.round ?? 1) >= 1 && (x.round ?? 1) <= 7);
    if (!mine.length) return null;
    const pv = previewMove(st, placeholderDraft(mine));
    return pv.error ? null : { delta: pv.delta, after: pv.after.capSpace, count: mine.length };
  }, [off.result, picks, order]);
  // Free agents at a position, in a drawer over the current view.
  const [shopPos, setShopPos] = useState(null);
  useEffect(() => { setShopPos(null); }, [team]);
  const capital = useMemo(() => capitalTable(tradedOrder), [tradedOrder]);
  const myCapital = capital.find((c) => c.team === team);
  const supply = useMemo(() => supplyByPosition(players), [players]);

  // Need fit per pick, without suggesting the same prospect twice.
  const fits = useMemo(() => {
    const taken = new Set();
    return picks.map((p) => {
      const fit = needFit(players, needs, p.pick_number, taken);
      if (fit) taken.add(fit.id);
      return fit;
    });
  }, [picks, players, needs]);

  if (!team) {
    return (
      <div className="max-w-[1180px] mx-auto px-4 sm:px-6 py-8 sm:py-12">
        <h1 className="display-xl text-display">Choose your franchise</h1>
        <p className="text-text-secondary text-[15px] mt-2 max-w-[60ch]">
          Your front office is built around one team: its draft capital, its needs and its picks. You can switch teams any time from the top bar.
        </p>
        <div className="mt-8"><TeamPicker value={team} onSelect={setTeam} /></div>
      </div>
    );
  }

  const loading = !order || !players;
  const firsts = picks.filter((p) => p.round === 1);
  // Picks traded in the open offseason carry into the draft room.
  const draftFor = (save) => {
    if (!save) return null;
    const st = capData ? replay(capData, save.moves || []).state : null;
    // The roster and cap space before any class is signed (a redraft
    // replaces the old class), so the draft room can show what each pick
    // costs and who's already at each position.
    const pre = st && capData ? replay(capData, (save.moves || []).filter((m) => m.type !== 'draft')).state : null;
    return {
      id: save.id, name: save.name, team, capLimit: capData?.cap_limit ?? null,
      picksIn: st?.picksIn || [], picksOut: st?.picksOut || [], pickOwner: st?.pickOwner || {},
      // Needs from the roster as it stands after the offseason's moves.
      needs: st ? needNames(applyNeedsOrder(rosterNeeds(st, scoutNeeds), needsOrder)) : null,
      season: pre?.season ?? null,
      capSpace: pre ? capTotals(pre).capSpace : null,
      roster: pre ? pre.players.map((p) => ({ name: p.name, pos: p.pos, cap: p.cap[pre.season]?.cap || 0, lastYear: p.lastYear ?? null })) : null,
    };
  };
  // The masthead's draft room link runs for the open offseason if there is
  // one; the offseason's draft step creates one first.
  const startDraft = async () => {
    const save = off.active || await off.ensure();
    if (!save) return;
    setDraftRun(draftFor({ ...save, moves: save.id === off.active?.id ? off.moves : save.moves }));
    setParams({ tab: 'draft', room: '1' }, { replace: true });
    window.scrollTo({ top: 0 });
  };
  const openDraft = () => (draftRun ? showTab('draft') : startDraft());
  const draftFromOffseason = openDraft;
  startRef.current = startDraft;
  const signClass = async (move) => {
    await off.signClass(move);
    setDraftRun(null);
    showTab('cap');
    toast.success(`Draft class signed: ${move.picks.length} rookie contract${move.picks.length === 1 ? '' : 's'} added to your cap`, { id: 'signed-class' });
  };

  const showTab = (t) => {
    setParams(t === 'cap' ? {} : t === 'draft' && draftRun ? { tab: 'draft', room: '1' } : { tab: t }, { replace: true });
    window.scrollTo({ top: 0 });
  };

  const inRoom = tab === 'draft' && !!draftRun;
  // The class signed into this offseason, once there is one: each rookie
  // with his prospect record (school, consensus rank) where it matches.
  const offState = off.result?.state;
  const drafted = offState?.drafted || null;
  const prospectByName = new Map((players || []).map((x) => [String(x.name).toLowerCase(), x]));
  const rookieClass = drafted ? offState.players.filter((p) => p.rookie && String(p.id).startsWith('draft-')).sort((a, b) => a.pick - b.pick)
    .map((p) => ({ ...p, prospect: prospectByName.get(String(p.name).toLowerCase()) || null })) : [];
  const draftFigures = loading ? [] : drafted ? [
    { label: 'Rookies signed', value: drafted.count },
    { label: `${offState.season} cap for the class`, value: moneyShort(drafted.firstYear) },
    { label: rookieClass[0] ? `First pick: ${rookieClass[0].name}` : 'First pick', value: rookieClass[0] ? `#${rookieClass[0].pick}` : '—' },
    { label: needs.length > 1 ? `Top need now, then ${needs.slice(1, 3).join(' and ')}` : 'Top need now', value: needs[0] || '—' },
  ] : [
    { label: 'Draft picks', value: picks.length },
    { label: firsts.length ? `First-round picks: ${firsts.map((p) => p.pick_number).join(', ')}` : 'First-round picks', value: firsts.length },
    { label: myCapital ? `Draft capital, ${ordinal(myCapital.rank)} of 32` : 'Draft capital', value: myCapital ? myCapital.value.toLocaleString() : '—' },
    { label: needs.length > 1 ? `Top need, then ${needs.slice(1, 3).join(' and ')}` : 'Top need', value: needs[0] || '—' },
  ];

  return (
    <div className={inRoom ? 'h-full flex flex-col' : 'pb-10'}>
      <TeamMasthead
        team={team}
        compact={inRoom}
        subtitle={`${TEAMS[team].conf} ${TEAMS[team].div}, ${CURRENT_DRAFT_YEAR} offseason`}
        figures={tab === 'draft' ? draftFigures : capFigures(capData, off.loading ? null : off.result)}
      >
        <MastheadTabs tabs={[
          { label: 'Offseason', active: tab === 'cap', onClick: () => showTab('cap') },
          { label: 'Depth chart', active: tab === 'depth', onClick: () => showTab('depth') },
          { label: 'Free agency', active: tab === 'fa', onClick: () => showTab('fa') },
          { label: 'Draft', active: tab === 'draft', onClick: () => showTab('draft') },
          // Last: you summarize once the moves are made.
          { label: 'Summary', active: tab === 'summary', onClick: () => showTab('summary') },
        ]} />
      </TeamMasthead>

      {!inRoom && capData && !off.loading && (off.active || off.moves.length > 0) && (
        <GMBar off={off} cap={capData} classCost={classCost} needs={liveNeeds || []}
          onNeed={(pos) => (tab === 'fa' ? setParams({ tab: 'fa', pos }, { replace: true }) : setShopPos(pos))} />
      )}
      <FreeAgentDrawer pos={shopPos} onClose={() => setShopPos(null)} cap={capData} off={off} scoutNeeds={scoutNeeds}
        onFullMarket={() => { const pos = shopPos; setShopPos(null); setParams({ tab: 'fa', pos }, { replace: true }); window.scrollTo({ top: 0 }); }} />

      {draftRun && (
        <div className={tab === 'draft' ? 'flex-1 min-h-0' : 'hidden'}>
          <OfficeDraft team={team} offseason={draftRun} active={tab === 'draft'} onSignClass={signClass} onExit={() => { setDraftRun(null); showTab('cap'); }} />
        </div>
      )}
      {inRoom ? null : tab === 'depth' ? (
        off.result?.state ? <DepthChart state={off.result.state} onShop={setShopPos} /> : <div className="max-w-[1680px] mx-auto w-full px-4 sm:px-6 mt-6"><Skeleton className="h-64" /></div>
      ) : tab === 'summary' ? (
        <SummaryTab cap={capData} off={off} onStart={() => showTab('cap')} />
      ) : tab === 'fa' ? (
        <FreeAgencyTab key={params.get('pos') || 'all'} cap={capData} off={off} scoutNeeds={scoutNeeds} onBack={() => showTab('cap')} />
      ) : tab === 'cap' ? (
        <CapTab cap={capData} error={cap.team === team ? cap.error : null} off={off} picks={order ? picks : null} order={order} scoutNeeds={scoutNeeds} onDraft={draftFromOffseason}
          onFreeAgency={(pos) => { setParams(pos ? { tab: 'fa', pos } : { tab: 'fa' }, { replace: true }); window.scrollTo({ top: 0 }); }} onSummary={() => showTab('summary')} />
      ) : (
      <div className="max-w-[1680px] mx-auto px-4 sm:px-6 mt-6 grid gap-5 xl:grid-cols-[minmax(0,1.6fr)_minmax(340px,1fr)]">
        {drafted ? (
        <Panel
          title="Your draft class"
          meta={`${drafted.count} rookies, ${moneyShort(drafted.firstYear)} in ${offState.season} cap numbers`}
          actions={<Button size="sm" variant="secondary" onClick={openDraft}>{draftRun ? 'Back to the draft room' : 'Redraft'}</Button>}
        >
          <div className="overflow-x-auto">
            <table className="data-table">
              <thead>
                <tr>
                  <th className="num w-14">Pick</th>
                  <th className="hidden sm:table-cell">Round</th>
                  <th>Player</th>
                  <th className="num hidden md:table-cell">Consensus</th>
                  <th className="num">{offState.season} cap</th>
                  <th className="num hidden sm:table-cell">Contract</th>
                </tr>
              </thead>
              <tbody>
                {rookieClass.map((p) => {
                  const rank = p.prospect?.consensus_rank;
                  const value = rank ? p.pick - rank : null;
                  return (
                    <tr key={p.id}>
                      <td className="num"><span className="figure text-[20px]">{p.pick}</span></td>
                      <td className="text-text-secondary hidden sm:table-cell">{ROUND_LABEL[p.round] || p.round}</td>
                      <td className="max-w-0 w-full">
                        <span className="flex items-center gap-2 min-w-0">
                          {p.pos && <PositionBadge position={normalizePos(p.pos)} />}
                          <span className="font-semibold truncate">{p.name}</span>
                          {p.prospect?.school && <span className="text-text-muted text-[13px] truncate hidden sm:inline">{p.prospect.school}</span>}
                        </span>
                      </td>
                      <td className="num hidden md:table-cell whitespace-nowrap">
                        {rank ? <>{rank}{value != null && Math.abs(value) >= 10 && <span className={`ml-1.5 text-[12px] ${value > 0 ? 'text-good' : 'text-bad'}`}>{value > 0 ? `${value} spots of value` : `${-value} spots early`}</span>}</> : <span className="text-text-muted">—</span>}
                      </td>
                      <td className="num">{moneyShort(p.cap?.[offState.season]?.cap)}</td>
                      <td className="num text-text-secondary hidden sm:table-cell whitespace-nowrap">{p.years} yr, through {p.lastYear}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {(drafted.future?.got?.length > 0 || drafted.future?.gave?.length > 0) && (
            <p className="px-4 py-3 text-[13px] text-text-secondary border-t border-border-subtle">
              Future picks traded in the draft room: {[
                ...drafted.future.got.map((f) => `got ${f.year} round ${f.round} from ${f.from}`),
                ...drafted.future.gave.map((f) => `sent ${f.year} round ${f.round} to ${f.to}`),
              ].join('; ')}.
            </p>
          )}
          <p className="px-4 py-3 text-[13px] text-text-muted border-t border-border-subtle">
            Rookie contracts on the slotted scale for each pick. Consensus is the prospect&apos;s rank on the consensus board; value is how far after that rank he was taken.
          </p>
        </Panel>
        ) : (
        <Panel
          title="Draft capital"
          meta="Projected order: current standings plus every traded pick"
          actions={<Button size="sm" onClick={openDraft}>{draftRun ? 'Back to the draft room' : 'Open the draft room'}</Button>}
        >
          {loading ? <div className="p-4 space-y-2">{Array.from({ length: 8 }, (_, i) => <Skeleton key={i} className="h-7" />)}</div> : (
            <div className="overflow-x-auto">
              <table className="data-table">
                <thead>
                  <tr>
                    <th className="num w-14">Pick</th>
                    <th className="hidden sm:table-cell">Round</th>
                    <th>Acquired</th>
                    <th className="num hidden sm:table-cell">Chart value</th>
                    <th>Need fit<span className="hidden sm:inline"> on the board</span></th>
                  </tr>
                </thead>
                <tbody>
                  {picks.map((p, i) => {
                    const fit = fits[i];
                    return (
                      <tr key={p.pick_number}>
                        <td className="num"><span className="figure text-[20px]">{p.pick_number}</span></td>
                        <td className="text-text-secondary hidden sm:table-cell">{ROUND_LABEL[p.round] || p.round}</td>
                        <td className="whitespace-nowrap">{p.via ? <span><span className="hidden sm:inline">From </span><b className="font-semibold">{p.via}</b></span> : <span className="text-text-muted">Own<span className="hidden sm:inline"> pick</span></span>}</td>
                        <td className="num hidden sm:table-cell">{p.value.toLocaleString()}</td>
                        <td>
                          {fit ? (
                            <span className="flex items-center gap-2 min-w-0">
                              <PositionBadge position={normalizePos(fit.position)} />
                              <span className="font-semibold truncate">{fit.name}</span>
                              <span className="text-text-muted text-[13px] truncate hidden sm:inline">{fit.school}, consensus {fit.consensus_rank}</span>
                            </span>
                          ) : <span className="text-text-muted">No top-3 need left in range</span>}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          <p className="px-4 py-3 text-[13px] text-text-muted border-t border-border-subtle">
            Need fit is the highest-ranked consensus prospect at one of your top three needs, from about this pick on. Chart value uses the trade chart the draft room uses.
          </p>
        </Panel>
        )}

        <div className="grid gap-5 content-start min-w-0">
          <Panel title={drafted ? 'Needs after the draft' : 'Positional needs'} meta={drafted ? 'Your roster with the class signed' : 'Derived from the current roster'}>
            {loading ? <div className="p-4"><Skeleton className="h-24" /></div> : needs.length === 0 ? (
              <p className="p-4 text-text-muted text-[14px]">No needs recorded for this team yet.</p>
            ) : (
              <ol className="divide-y divide-[color:var(--border-subtle)]">
                {needs.map((n, i) => {
                  const k = normalizePos(n);
                  const count = supply.get(k) || 0;
                  return (
                    <li key={n} className="flex items-center gap-3 px-4 h-12">
                      <span className="figure text-[20px] w-6 text-text-muted">{i + 1}</span>
                      <PositionBadge position={k} />
                      {drafted ? (
                        <span className="flex-1 min-w-0 text-[13px] text-text-secondary truncate">{(liveNeeds || []).find((x) => x.pos === k)?.note || (i < 2 ? 'Priority' : i < 4 ? 'Secondary' : 'Depth')}</span>
                      ) : (
                        <>
                          <span className="flex-1 text-[14px] text-text-secondary">
                            {i < 2 ? 'Priority' : i < 4 ? 'Secondary' : 'Depth'}
                          </span>
                          <span className="text-[13px] text-text-muted tabular">{count} in consensus top 100</span>
                        </>
                      )}
                    </li>
                  );
                })}
              </ol>
            )}
          </Panel>

{!drafted && (
          <Panel title="Draft capital league table" meta="Total chart value">
            {loading ? <div className="p-4"><Skeleton className="h-40" /></div> : (
              <table className="data-table">
                <tbody>
                  {capital.slice(0, 5).concat(myCapital && myCapital.rank > 5 ? [myCapital] : []).map((c) => (
                    <tr key={c.team} className={c.team === team ? 'font-semibold' : ''}>
                      <td className="num w-10 text-text-muted">{c.rank}</td>
                      <td>{teamName(c.team)}{c.team === team && <span className="ml-2 text-xs text-accent font-semibold">You</span>}</td>
                      <td className="num">{c.value.toLocaleString()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Panel>
          )}
        </div>
      </div>
      )}
    </div>
  );
}
