import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Panel } from './ui/Card.jsx';
import { Button } from './ui/Button.jsx';
import { PositionBadge } from './ui/Badge.jsx';
import { Skeleton } from './ui/Skeleton.jsx';
import { ConfirmModal } from './ui/ConfirmModal.jsx';
import { MoveDialog } from './MoveDialog.jsx';
import { TradeDialog } from './TradeDialog.jsx';
import { UndoButton } from './UndoButton.jsx';
import { SinceBanner } from './SinceBanner.jsx';
import { useFirmness } from '../hooks/useFirmness.js';
import { capPos, lastContractYear, money, pct, sortContracts, spendByPosition } from '../lib/cap.js';
import { effectivePicks, placeholderDraft, playerKey, previewMove, replay } from '../lib/offseason.js';
import { teamName } from '../lib/teams.js';
import { applyNeedsOrder, rosterNeeds } from '../lib/teamNeeds.js';
import { useNeedsOrder } from '../hooks/useNeedsOrder.js';
import { capIdeas } from '../lib/capIdeas.js';
import { situations } from '../lib/contractDesk.js';
import toast from 'react-hot-toast';

// Masthead figures for the cap view, after the save's moves.
export function capFigures(cap, result) {
  if (!cap || !result) return [];
  const { totals, state } = result;
  const s = cap.season;
  return [
    { label: totals.capSpace < 0 ? `Over the ${s} cap, projected` : `${s} cap space, projected`, value: money(Math.abs(totals.capSpace)) },
    { label: totals.dead ? `Committed, top 51 plus ${money(totals.dead)} dead` : 'Committed, top 51', value: money(totals.committed) },
    { label: 'Under contract', value: totals.underContract },
    { label: 'Pending free agents', value: state.pending.length },
  ];
}

const COLUMNS = [
  { key: 'name', label: 'Player', align: 'left' },
  { key: 'cap', label: 'Cap number', num: true },
  { key: 'share', label: 'Share of cap', num: true, sortKey: 'cap', hide: 'hidden md:table-cell' },
  { key: 'gtd', label: 'Guaranteed', num: true, hide: 'hidden 2xl:table-cell' },
  { key: 'apy', label: 'Average per year', num: true, hide: 'hidden lg:table-cell' },
  { key: 'through', label: 'Signed through', num: true, hide: 'hidden sm:table-cell' },
];

export function CapTab({ cap, error, off, picks: orderPicks = null, order = null, scoutNeeds = [], onDraft, onFreeAgency, onSummary }) {
  const [sort, setSort] = useState({ key: 'cap', dir: 'desc' });
  const [target, setTarget] = useState(null);
  const [showAllFA, setShowAllFA] = useState(false);
  const [trading, setTrading] = useState(false);
  const [firmness, lowball] = useFirmness(String(off.active?.id ?? 'unsaved'));
  const closeDialog = useCallback(() => setTarget(null), []);

  const state = off?.result?.state;
  const totals = off?.result?.totals;
  const season = cap?.season;
  // The team's picks after any trades.
  const picks = useMemo(() => (orderPicks && state ? effectivePicks(orderPicks, state) : orderPicks), [orderPicks, state]);
  const rows = useMemo(() => (state ? sortContracts(state.players, season, sort.key, sort.dir) : []), [state, season, sort]);
  const [needsOrder, setNeedsOrder] = useNeedsOrder(String(off.active?.id ?? 'unsaved'));
  const dataNeeds = useMemo(() => rosterNeeds(state, scoutNeeds), [state, scoutNeeds]);
  const needs = useMemo(() => applyNeedsOrder(dataNeeds, needsOrder), [dataNeeds, needsOrder]);
  const spend = useMemo(() => (state ? spendByPosition(state.players, season) : []), [state, season]);
  const starters = useMemo(() => new Set(needs.flatMap((n) => n.starters)), [needs]);
  const ideas = useMemo(() => capIdeas(state, { starters }), [state, starters]);
  // A player restructured earlier this offseason: the dialog changes that
  // restructure (measured on the plan without it) instead of stacking one.
  const restructureEdit = useMemo(() => {
    if (!cap || target?.kind !== 'player') return null;
    const key = playerKey(target.player);
    const index = off.moves.findIndex((m) => m.type === 'restructure' && String(m.player) === key);
    if (index < 0) return null;
    const base = replay(cap, off.moves.filter((_, k) => k !== index)).state;
    return { index, amount: off.moves[index].amount, base };
  }, [cap, target, off.moves]);
  // The player the last move touched, so his row can flash.
  const ledger = off?.result?.ledger || [];
  const lastMove = ledger.length ? ledger[ledger.length - 1].move : null;
  const touched = lastMove?.player == null ? null : typeof lastMove.player === 'object' ? playerKey(lastMove.player) : String(lastMove.player);
  // What the team's picks will cost once signed, before the draft is run.
  const classCost = useMemo(() => {
    if (!state || state.drafted || !picks?.length) return null;
    const p = previewMove(state, placeholderDraft(picks.filter((x) => x.round >= 1 && x.round <= 7)));
    return p.error ? null : { delta: p.delta, after: p.after.capSpace, count: picks.length };
  }, [state, picks]);

  if (error) {
    return (
      <div className="max-w-[1680px] mx-auto px-4 sm:px-6 mt-6">
        <Panel title="Roster and cap">
          <p className="p-4 text-[14px] text-text-secondary">Contract data didn&apos;t load: {error}. Reload the page to try again.</p>
        </Panel>
      </div>
    );
  }
  if (!cap || !state || off.loading) {
    return (
      <div className="max-w-[1680px] mx-auto px-4 sm:px-6 mt-6 grid gap-5 xl:grid-cols-[minmax(0,1.6fr)_minmax(340px,1fr)]">
        <Skeleton className="h-[480px]" />
        <Skeleton className="h-[300px]" />
      </div>
    );
  }

  const onSort = (key) => setSort((s) => (s.key === key ? { key, dir: s.dir === 'desc' ? 'asc' : 'desc' } : { key, dir: key === 'name' ? 'asc' : 'desc' }));
  const limitLabel = cap.cap_limit_source === 'admin' ? 'Projected cap, set by GM Desk' : 'Projected cap, from OverTheCap';
  const next = [season + 1, season + 2];
  const fetched = cap.fetched_at ? new Date(cap.fetched_at).toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' }) : null;
  const confirm = (move) => {
    if (move.type === 'restructure' && restructureEdit) {
      // Say so if the new amount leaves a later move without the room it needed.
      const next = off.moves.map((m, k) => (k === restructureEdit.index ? { ...m, ...move } : m));
      const before = new Set(off.result.ledger.map((l, k) => (l.error ? k : -1)));
      const broken = replay(cap, next).ledger.filter((l, k) => l.error && !before.has(k));
      off.replaceMove(restructureEdit.index, move);
      if (broken.length) toast.error(`Changed the restructure. Now skipped for lack of room: ${broken.map((l) => l.label).join('; ')}`, { duration: 6000 });
      else toast.success('Restructure changed');
    } else off.addMove(move);
    setTarget(null);
  };
  const fas = showAllFA ? state.pending : state.pending.slice(0, 15);
  const estimated = state.players.filter((p) => p.est).length;

  return (
    <>
      {off.active || off.moves.length ? (
        <>
          <OffseasonBar off={off} />
          <SinceBanner since={off.since} onDone={off.acknowledge} />
          <CapPulse off={off} cap={cap} totals={totals} classCost={classCost} />
          <OffseasonSteps off={off} season={season} state={state} totals={totals} classCost={classCost} picks={picks} onDraft={onDraft} onTrade={() => setTrading(true)} canTrade={!!order} onFreeAgency={onFreeAgency} onSummary={onSummary} />
        </>
      ) : (
        <StartOffseason off={off} season={season} state={state} totals={totals} classCost={classCost} />
      )}
      <div className="max-w-[1680px] mx-auto px-4 sm:px-6 mt-4 grid gap-5 xl:grid-cols-[minmax(0,1.6fr)_minmax(340px,1fr)]">
        <Panel id="contracts" title={`${season} contracts`} meta={`${totals.underContract} players, ${sort.key === 'cap' && sort.dir === 'desc' ? 'largest cap number first' : 'sorted'}`}>
          <div className="overflow-x-auto">
            <table className="data-table">
              <thead>
                <tr>
                  {COLUMNS.map((c) => {
                    const key = c.sortKey || c.key;
                    const active = sort.key === key && c.key !== 'share';
                    return (
                      <th key={c.key} className={`${c.num ? 'num' : ''} ${c.hide || ''}`} aria-sort={active ? (sort.dir === 'asc' ? 'ascending' : 'descending') : undefined}>
                        {c.key === 'share' ? c.label : (
                          <button type="button" onClick={() => onSort(key)} className={`inline-flex items-center gap-1 hover:text-text-primary ${active ? 'text-text-primary' : ''}`}>
                            {c.label}
                            <SortMark active={active} dir={sort.dir} />
                          </button>
                        )}
                      </th>
                    );
                  })}
                  <th className="w-px"><span className="sr-only">Moves</span></th>
                </tr>
              </thead>
              <tbody>
                {rows.map((p) => {
                  const y = p.cap[season] || {};
                  return (
                    <tr key={playerKey(p) === touched ? `${touched}-${ledger.length}` : playerKey(p)} className={playerKey(p) === touched ? 'row-flash' : undefined}>
                      <td className="max-w-0 w-full">
                        <span className="flex items-center gap-2 min-w-0">
                          <PositionBadge position={capPos(p.pos)} />
                          <span className="font-semibold truncate">{p.name}</span>
                          {p.moves?.length > 0 && <span className="hidden sm:inline text-xs font-semibold text-accent whitespace-nowrap">{p.moves.join(', ')}</span>}
                          {p.est && <span className="text-xs text-text-muted whitespace-nowrap" title="No year-by-year breakdown yet; cap number is the contract's average per year">estimate</span>}
                          {situations(p, state, starters).slice(0, 1).map((c) => (
                            <button key={c.id} type="button" onClick={() => setTarget({ kind: 'player', player: p, action: c.action })}
                              className={`hidden md:inline text-[11px] font-semibold border rounded px-1.5 py-0.5 whitespace-nowrap hover:bg-bg-elevated ${c.tone === 'bad' ? 'text-bad border-[color:var(--error-text)]' : c.tone === 'good' ? 'text-good border-[color:var(--success-text)]' : 'text-accent border-accent'}`}>
                              {c.label}
                            </button>
                          ))}
                        </span>
                      </td>
                      <td className="num font-semibold">{money(y.cap)}</td>
                      <td className="num text-text-secondary hidden md:table-cell">{pct(y.cap, cap.cap_limit)}</td>
                      <td className="num text-text-secondary hidden 2xl:table-cell">{p.est ? '—' : money(y.gtd)}</td>
                      <td className="num text-text-secondary hidden lg:table-cell">{money(p.apy)}</td>
                      <td className="num hidden sm:table-cell">{lastContractYear(p)}</td>
                      <td className="text-right">
                        <Button size="xs" variant="outline" onClick={() => setTarget({ kind: 'player', player: p })} aria-label={`Moves for ${p.name}`}>Moves</Button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="px-4 py-3 text-[13px] text-text-muted border-t border-border-subtle max-w-[90ch]">
            Active contracts only. Dead money from releases before this offseason and January futures signings aren&apos;t included yet, so real cap space will be somewhat lower.
            {estimated > 0 && ` ${estimated} recent contract${estimated === 1 ? ' has' : 's have'} no yearly breakdown yet; their cap number is the average per year.`}
          </p>
        </Panel>

        <div className="grid gap-5 content-start min-w-0">
          <IdeasPanel ideas={ideas} space={totals.capSpace} onOpen={(p) => setTarget({ kind: 'player', player: p })}
            onDo={(i) => { off.addMove(i.move); toast.success(`${i.kind === 'release' ? 'Released' : 'Restructured'} ${i.player.name}: ${money(i.gain, { sign: true })} cap space`); }} />
          <NeedsPanel needs={needs} custom={!!needsOrder} onOrder={setNeedsOrder} />
          <MovesPanel off={off} season={season} />

          <Panel title="Cap outlook" meta={cap.cap_limit_source === 'admin' ? 'Projection' : 'OverTheCap projection'}>
            <table className="data-table">
              <tbody>
                <tr><td>{limitLabel}</td><td className="num font-semibold">{money(cap.cap_limit)}</td></tr>
                <tr><td>Committed to the top 51 contracts</td><td className="num">{money(totals.top51)}</td></tr>
                {totals.dead > 0 && <tr><td>Dead money from your moves</td><td className="num">{money(totals.dead)}</td></tr>}
                <tr>
                  <td className="font-semibold">Cap space</td>
                  <td className={`num font-semibold ${totals.capSpace < 0 ? 'text-bad' : 'text-good'}`}>
                    {totals.capSpace < 0 ? `${money(-totals.capSpace)} over` : money(totals.capSpace)}
                  </td>
                </tr>
                {classCost && (
                  <>
                    <tr><td className="text-text-secondary">Signing your {classCost.count} draft picks, estimated</td><td className="num text-text-secondary">{money(classCost.delta, { sign: true })}</td></tr>
                    <tr><td className="text-text-secondary">Cap space after the draft</td><td className={`num ${classCost.after < 0 ? 'text-bad' : 'text-text-secondary'}`}>{classCost.after < 0 ? `${money(-classCost.after)} over` : money(classCost.after)}</td></tr>
                  </>
                )}
                {next.map((y) => (
                  <tr key={y}><td className="text-text-secondary">Already committed for {y}</td><td className="num text-text-secondary">{money(totals.future[y])}</td></tr>
                ))}
              </tbody>
            </table>
            {cap.cap_note && <p className="px-4 py-3 text-[13px] text-text-muted border-t border-border-subtle">{cap.cap_note}</p>}
          </Panel>

          <Panel id="free-agents" title="Pending free agents" meta={`Contracts ending after the ${season - 1} season`}>
            {state.pending.length === 0 ? (
              <p className="p-4 text-[14px] text-text-muted">No pending free agents left.</p>
            ) : (
              <div className="overflow-x-auto"><table className="data-table">
                <thead><tr><th>Player</th><th className="num">{season - 1}<span className="hidden sm:inline"> cap number</span></th><th className="num hidden sm:table-cell xl:hidden 2xl:table-cell">Average per year</th><th className="w-px"><span className="sr-only">Moves</span></th></tr></thead>
                <tbody>
                  {fas.map((p) => (
                    <tr key={playerKey(p)}>
                      <td className="max-w-0 w-full"><span className="flex items-center gap-2 min-w-0"><PositionBadge position={capPos(p.pos)} /><span className="font-semibold truncate">{p.name}</span></span></td>
                      <td className="num">{money(p.capLast)}</td>
                      <td className="num text-text-secondary hidden sm:table-cell xl:hidden 2xl:table-cell">{money(p.apy)}</td>
                      <td className="text-right"><Button size="xs" variant="outline" onClick={() => setTarget({ kind: 'fa', player: p })} aria-label={`Re-sign or tag ${p.name}`}>Re-sign</Button></td>
                    </tr>
                  ))}
                </tbody>
              </table></div>
            )}
            {state.pending.length > 15 && (
              <div className="px-4 py-2 border-t border-border-subtle flex items-center justify-between gap-3">
                <span className="text-[13px] text-text-muted">{showAllFA ? `All ${state.pending.length}` : `The 15 highest paid of ${state.pending.length}`}</span>
                <Button size="xs" variant="ghost" onClick={() => setShowAllFA((v) => !v)}>{showAllFA ? 'Show fewer' : 'Show all'}</Button>
              </div>
            )}
          </Panel>

          <Panel title="Spending by position" meta={`${season} cap numbers`}>
            <table className="data-table">
              <tbody>
                {spend.map((g) => (
                  <tr key={g.pos}>
                    <td className="w-20"><PositionBadge position={g.pos} /></td>
                    <td className="text-text-secondary">{g.count} player{g.count === 1 ? '' : 's'}</td>
                    <td className="num font-semibold">{money(g.total)}</td>
                    <td className="num text-text-muted w-16">{pct(g.total, cap.cap_limit)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Panel>

          <p className="text-[13px] text-text-muted px-1">
            Contracts from <a className="underline hover:text-text-primary" href="https://overthecap.com" target="_blank" rel="noreferrer">OverTheCap</a> via the nflverse dataset{fetched ? `, updated ${fetched}` : ''}. The {season} cap isn&apos;t set until about February; until then every cap figure here is a projection.
          </p>
        </div>
      </div>
      <MoveDialog target={target} state={state} onClose={closeDialog} onConfirm={confirm} starters={starters} restructureEdit={restructureEdit}
        onFund={async (moves) => { await off.addMoves(moves); toast.success(`Made room: ${moves.length} move${moves.length === 1 ? '' : 's'}`); }}
        seed={String(off.active?.id ?? 'unsaved')} firmness={firmness} onLowball={lowball} />
      <TradeDialog open={trading} onClose={() => setTrading(false)} state={state} order={order} ourPicks={orderPicks || []} seed={String(off.active?.id ?? 'unsaved')}
        onTrade={(m) => { off.addMove(m); setTrading(false); toast.success(`Trade accepted by the ${teamName(m.partner)}`); }} />
    </>
  );
}

const STEP_TEXT = {
  fa: 'Re-sign or tag the players you want back. Anyone left unsigned goes to free agency.',
  cap: 'Release, restructure or extend contracts to make room.',
  trade: 'Trade players and picks with any team. They answer based on value and their own cap space.',
  market: 'Sign anyone left on the market. Every free agent answers your offer on the spot.',
  draft: 'Run all seven rounds in the draft room, trades included. Your picks sign rookie-scale contracts on this cap.',
};
const spaceText = (v) => (v < 0 ? `${money(-v)} over the cap` : `${money(v)} in cap space`);

// Before any offseason exists: what it is, and one button to begin.
function StartOffseason({ off, season, state, totals, classCost }) {
  const [busy, setBusy] = useState(false);
  const start = async () => { setBusy(true); await off.ensure(); setBusy(false); };
  const steps = [
    ['Your free agents', `${state.pending.length} contracts just ended. ${STEP_TEXT.fa}`],
    ['Cap space', `You start with ${spaceText(totals.capSpace)}${classCost ? `, about ${money(classCost.after)} once your draft class signs` : ''}. ${STEP_TEXT.cap}`],
    ['Trades', STEP_TEXT.trade],
    ['Free agency', STEP_TEXT.market],
    ['The draft', STEP_TEXT.draft],
  ];
  return (
    <div className="max-w-[1680px] mx-auto px-4 sm:px-6 mt-6">
      <section className="bg-panel border border-border-subtle rounded-lg p-5 sm:p-6" aria-labelledby="start-h">
        <div className="flex flex-col lg:flex-row lg:items-end gap-5 justify-between">
          <div className="min-w-0">
            <h2 id="start-h" className="font-cond font-extrabold text-[30px] sm:text-[38px] leading-[0.95] text-balance">
              Run the {teamName(state.team)} {season} offseason
            </h2>
            <p className="text-[15px] text-text-secondary mt-2 max-w-[68ch]">
              Five steps, in the order a front office works them. Every move updates the cap as you make it, saves as you go and can be undone.
            </p>
          </div>
          <div className="flex flex-col items-start lg:items-end gap-1.5 shrink-0">
            <Button size="lg" onClick={start} disabled={busy}>Start the offseason</Button>
            <span className="text-[12px] text-text-muted">{off.signedIn ? 'Saves to your account' : 'Saves on this device. Sign in to keep it across devices.'}</span>
          </div>
        </div>
        <ol className="mt-6 grid gap-4 md:grid-cols-3 xl:grid-cols-5">
          {steps.map(([t, d], i) => (
            <li key={t} className="flex gap-3 border-t border-border-subtle pt-3">
              <span className="figure text-[30px] leading-none text-accent w-6 shrink-0">{i + 1}</span>
              <span className="min-w-0">
                <span className="block font-semibold text-[15px] text-text-primary">{t}</span>
                <span className="block text-[14px] text-text-secondary mt-0.5">{d}</span>
              </span>
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}

// The offseason's three steps, with where each one stands.
// Future-year picks traded in the draft room, e.g. "Got '28 R1 from DEN. Sent '28 R3 to CHI. "
function futureText(f) {
  if (!f || (!f.got?.length && !f.gave?.length)) return '';
  const yr = (p) => `'${String(p.year).slice(2)} R${p.round}`;
  const got = f.got?.length ? `Got ${f.got.map((p) => `${yr(p)} from ${p.from}`).join(', ')}. ` : '';
  const gave = f.gave?.length ? `Sent ${f.gave.map((p) => `${yr(p)} to ${p.to}`).join(', ')}. ` : '';
  return got + gave;
}

function OffseasonSteps({ off, season, state, totals, classCost, picks, onDraft, onTrade, canTrade, onFreeAgency, onSummary }) {
  const [busy, setBusy] = useState(false);
  const done = (off.result?.ledger || []).filter((l) => !l.error).map((l) => l.move.type);
  const kept = done.filter((t) => t === 'resign' || t === 'tag').length;
  const capMoves = done.filter((t) => t === 'release' || t === 'restructure' || t === 'extend').length;
  const trades = done.filter((t) => t === 'trade').length;
  const signings = done.filter((t) => t === 'sign').length;
  const go = (id) => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  const draft = async () => { setBusy(true); try { await onDraft?.(); } finally { setBusy(false); } };

  const steps = [
    {
      title: 'Your free agents',
      status: kept ? `${kept} brought back, ${state.pending.length} still unsigned` : `${state.pending.length} pending free agents`,
      body: STEP_TEXT.fa,
      done: kept > 0,
      action: <Button size="sm" variant="secondary" onClick={() => go('free-agents')}>Review free agents</Button>,
    },
    {
      title: 'Cap space',
      status: `${spaceText(totals.capSpace)}${capMoves ? `, ${capMoves} contract move${capMoves === 1 ? '' : 's'}` : ''}`,
      body: classCost ? `Your draft class will take about ${money(-classCost.delta)} of it. ${STEP_TEXT.cap}` : STEP_TEXT.cap,
      done: capMoves > 0,
      action: <Button size="sm" variant="secondary" onClick={() => go('contracts')}>Review contracts</Button>,
    },
    {
      title: 'Trades',
      status: trades ? `${trades} trade${trades === 1 ? '' : 's'} made` : 'No trades yet',
      body: STEP_TEXT.trade,
      done: trades > 0,
      action: <Button size="sm" variant="secondary" onClick={onTrade} disabled={!canTrade}>Make a trade</Button>,
    },
    {
      title: 'Free agency',
      status: signings ? `${signings} signed` : 'No signings yet',
      body: STEP_TEXT.market,
      done: signings > 0,
      action: <Button size="sm" variant="secondary" onClick={onFreeAgency}>{signings ? 'Back to the market' : 'Open the market'}</Button>,
    },
    {
      title: 'The draft',
      status: state.drafted
        ? `${state.drafted.count} rookies signed, ${money(state.drafted.firstYear)} in ${season} cap numbers`
        : picks ? `${picks.length} pick${picks.length === 1 ? '' : 's'} to make` : 'Your picks',
      body: state.drafted ? `${futureText(state.drafted.future)}Run the draft again to replace this class.` : STEP_TEXT.draft,
      done: !!state.drafted,
      action: (
        <Button size="sm" variant={state.drafted ? 'secondary' : 'primary'} onClick={draft} disabled={busy}>
          {state.drafted ? 'Redraft' : 'Go to the draft room'}
        </Button>
      ),
    },
  ];

  return (
    <div className="max-w-[1680px] mx-auto px-4 sm:px-6 mt-3">
      <ol className="grid gap-3 md:grid-cols-3 xl:grid-cols-5" aria-label="Offseason steps">
        {steps.map((s, i) => (
          <li key={s.title} className="bg-panel border border-border-subtle rounded-lg p-4 flex flex-col gap-2 min-w-0">
            <div className="flex items-center gap-2.5">
              <span
                className={`w-7 h-7 rounded-full grid place-items-center text-[14px] font-bold shrink-0 ${s.done ? 'bg-good text-bg-deep' : 'border border-border-focus text-text-primary'}`}
                aria-hidden="true"
              >
                {s.done ? <svg width="14" height="14" viewBox="0 0 14 14"><path d="M3 7.5 L6 10.5 L11 4" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" /></svg> : i + 1}
              </span>
              <h3 className="text-[16px] font-bold font-semi text-text-primary">
                <span className="sr-only">Step {i + 1}{s.done ? ', started' : ''}: </span>{s.title}
              </h3>
            </div>
            <p className="text-[14px] font-semibold text-text-primary tabular">{s.status}</p>
            <p className="text-[13px] text-text-secondary flex-1">{s.body}</p>
            <div>{s.action}</div>
          </li>
        ))}
      </ol>
      {onSummary && done.some((t) => t !== 'fa_day') && (
        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border border-border-subtle bg-panel px-4 py-3">
          <p className="flex-1 min-w-[220px] text-[14px] text-text-secondary">
            <b className="text-text-primary">Share your offseason.</b> See every move, the class and where the cap ends up on one page, then copy it or share a link.
          </p>
          <Button size="sm" variant="secondary" onClick={onSummary}>See the summary</Button>
        </div>
      )}
    </div>
  );
}

// Which offseason is open, and where it's saved.
function OffseasonBar({ off }) {
  const [renaming, setRenaming] = useState(null);
  const [confirm, setConfirm] = useState(null); // 'reset' | 'delete'
  const where = off.signedIn ? 'Saved to your account' : 'Saved on this device. Sign in to keep offseasons across devices.';
  const statusText = off.status === 'saving' ? 'Saving' : off.status === 'error' ? `Not saved: ${off.error}` : off.active ? where : 'Your first move starts a saved offseason.';

  return (
    <div className="max-w-[1680px] mx-auto px-4 sm:px-6 mt-6">
      <div className="bg-panel border border-border-subtle rounded-lg px-4 py-3 flex flex-wrap items-center gap-x-4 gap-y-3">
        <div className="flex flex-wrap items-center gap-2 min-w-0 w-full lg:w-auto">
          {renaming != null ? (
            <form className="flex items-center gap-2" onSubmit={(e) => { e.preventDefault(); off.rename(renaming); setRenaming(null); }}>
              <label className="sr-only" htmlFor="offseason-name">Offseason name</label>
              <input id="offseason-name" className="field w-56" maxLength={80} value={renaming} onChange={(e) => setRenaming(e.target.value)} autoFocus />
              <Button size="sm" type="submit">Save name</Button>
              <Button size="sm" variant="ghost" type="button" onClick={() => setRenaming(null)}>Cancel</Button>
            </form>
          ) : (
            <>
              <span className="flex items-center gap-2 w-full sm:w-auto">
              <label className="text-[13px] font-semibold text-text-secondary" htmlFor="offseason-pick">Offseason</label>
              <select id="offseason-pick" className="field flex-1 sm:flex-none sm:w-[260px]" value={off.active?.id ?? ''} onChange={(e) => off.open(off.saves.find((s) => String(s.id) === e.target.value)?.id)} disabled={!off.saves.length}>
                {!off.saves.length && <option value="">Unsaved</option>}
                {off.saves.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
              </span>
              {off.active && <Button size="sm" variant="ghost" onClick={() => setRenaming(off.active.name)}>Rename</Button>}
              <Button size="sm" variant="ghost" onClick={() => off.newSave()}>New offseason</Button>
              {off.active && <Button size="sm" variant="ghost" onClick={() => setConfirm('delete')}>Delete</Button>}
            </>
          )}
        </div>
        <p className={`text-[13px] flex-1 min-w-[200px] ${off.status === 'error' ? 'text-bad' : 'text-text-muted'}`} role="status">{statusText}</p>
        <div className="flex items-center gap-2">
          <Button size="sm" variant="secondary" onClick={off.undo} disabled={!off.moves.length}>Undo last move</Button>
          <Button size="sm" variant="ghost" onClick={() => setConfirm('reset')} disabled={!off.moves.length}>Start over</Button>
        </div>
      </div>
      <ConfirmModal
        open={confirm === 'reset'}
        onClose={() => setConfirm(null)}
        onConfirm={() => { off.reset(); setConfirm(null); }}
        title="Start this offseason over?"
        description={`This clears all ${off.moves.length} moves and puts every contract back the way it is today.`}
        confirmLabel="Clear moves"
        confirmVariant="danger"
      />
      <ConfirmModal
        open={confirm === 'delete'}
        onClose={() => setConfirm(null)}
        onConfirm={() => { off.remove(); setConfirm(null); }}
        title={`Delete ${off.active?.name || 'this offseason'}?`}
        description="The offseason and its moves are deleted for good."
        confirmLabel="Delete offseason"
        confirmVariant="danger"
      />
    </div>
  );
}

// Counts a figure toward its new value so each move visibly lands.
function useCountUp(value, ms = 600) {
  const [shown, setShown] = useState(value);
  const from = useRef(value);
  useEffect(() => {
    const a = from.current;
    if (a === value || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) { from.current = value; setShown(value); return undefined; }
    const start = performance.now();
    let raf;
    const tick = (t) => {
      const k = Math.min(1, (t - start) / ms);
      setShown(a + (value - a) * (1 - (1 - k) ** 3));
      if (k < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => { cancelAnimationFrame(raf); from.current = value; };
  }, [value, ms]);
  return shown;
}

// The cap at a glance, pinned under the nav while you work: space counts to
// its new figure, the bar shows where the money goes, and the last move
// pops in with what it did.
function CapPulse({ off, cap, totals, classCost }) {
  const space = useCountUp(totals.capSpace ?? 0);
  const ledger = off.result?.ledger || [];
  const last = [...ledger].reverse().find((l) => !l.error);
  const limit = cap.cap_limit || 1;
  const w = (v) => `${Math.max(0, Math.min(100, (v / limit) * 100))}%`;
  const over = totals.capSpace < 0;
  return (
    <div className="sticky top-[var(--nav-h)] z-30 max-w-[1680px] mx-auto px-4 sm:px-6 mt-3">
      <div className="bg-panel border border-border-subtle rounded-lg px-4 py-2 sm:py-2.5 flex items-center gap-x-5 gap-y-2 shadow-lg">
        <div className="flex items-baseline gap-2">
          <span className="text-[12px] text-text-muted">{over ? 'Over the cap' : 'Cap space'}</span>
          <span className={`figure text-[24px] leading-none tabular ${over ? 'text-bad' : 'text-good'}`}>{money(Math.abs(space))}</span>
        </div>
        <div className="flex-1 min-w-[160px] grid gap-1">
          <div className="h-2.5 rounded-full bg-bg-elevated overflow-hidden flex" role="img"
            aria-label={`${money(totals.top51)} in contracts, ${money(totals.dead)} dead money, ${over ? `${money(-totals.capSpace)} over` : `${money(totals.capSpace)} free`} of ${money(limit)}`}>
            <span className="h-full bg-text-muted transition-all duration-500" style={{ width: w(totals.top51) }} />
            <span className="h-full bg-bad transition-all duration-500" style={{ width: w(totals.dead) }} />
            {classCost && !over && <span className="h-full bg-accent/60 transition-all duration-500" style={{ width: w(Math.min(-classCost.delta, totals.capSpace)) }} />}
          </div>
          <div className="hidden sm:flex flex-wrap gap-x-3 text-[11px] text-text-muted">
            <span>Contracts {money(totals.top51)}</span>
            {totals.dead > 0 && <span className="text-bad">Dead money {money(totals.dead)}</span>}
            {classCost && <span className="text-accent">Draft class about {money(-classCost.delta)}</span>}
            <span>Cap {money(limit)}</span>
          </div>
        </div>
        {last && (
          <span key={ledger.length} className="delta-pop hidden sm:flex items-center gap-2 text-[13px] min-w-0" role="status">
            <span className="truncate max-w-[260px] text-text-secondary">{last.label}</span>
            <span className={`tabular font-bold ${last.delta > 0 ? 'text-good' : last.delta < 0 ? 'text-bad' : 'text-text-muted'}`}>{money(last.delta, { sign: true })}</span>
          </span>
        )}
      </div>
    </div>
  );
}

// The biggest ways to make room right now, one click each.
function IdeasPanel({ ideas, space, onDo, onOpen }) {
  return (
    <Panel title="Ways to make room" meta={space < 0 ? `You need ${money(-space)}` : 'Biggest savings first'}>
      {ideas.length === 0 ? <p className="p-4 text-[14px] text-text-muted">No big savings left without hurting the roster.</p> : (
        <ul className="divide-y divide-[color:var(--border-subtle)]">
          {ideas.map((i) => (
            <li key={i.id} className="flex items-center gap-3 px-4 py-2 min-h-[52px]">
              <PositionBadge position={capPos(i.player.pos)} />
              <button type="button" className="flex-1 min-w-0 text-left" onClick={() => onOpen(i.player)} aria-label={`All moves for ${i.player.name}`}>
                <span className="block text-[14px] font-semibold truncate">
                  {i.kind === 'release' ? 'Release' : 'Restructure'} {i.player.name}
                </span>
                <span className="block text-[12px] text-text-muted truncate">
                  {i.starter && i.kind === 'release' && <span className="font-semibold text-accent">Starter · </span>}{i.cost}
                </span>
              </button>
              <span className="tabular text-[14px] font-bold text-good">{money(i.gain, { sign: true })}</span>
              <Button size="xs" variant="outline" onClick={() => onDo(i)} aria-label={`${i.kind === 'release' ? 'Release' : 'Restructure'} ${i.player.name} now`}>Do it</Button>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

// Where the roster is thin, recomputed after every move. Each need opens
// to its starting spots: each starter's grade against the league's median
// starter at the position, and why.
function NeedsPanel({ needs, custom = false, onOrder }) {
  const [editing, setEditing] = useState(false);
  const top = needs.filter((n) => !n.dismissed).slice(0, 6);
  const league = needs[0]?.basis === 'league';
  const active = needs.filter((n) => !n.dismissed).map((n) => n.pos);
  const off = needs.filter((n) => n.dismissed).map((n) => n.pos);
  // Editing pins the whole order, so it holds as the roster changes.
  const move = (pos, d) => {
    const i = active.indexOf(pos);
    const j = i + d;
    if (i < 0 || j < 0 || j >= active.length) return;
    const next = [...active];
    [next[i], next[j]] = [next[j], next[i]];
    onOrder({ top: next, off });
  };
  const dismiss = (pos) => onOrder({ top: active.filter((p) => p !== pos), off: [...off, pos] });
  const restore = (pos) => onOrder({ top: [...active, pos], off: off.filter((p) => p !== pos) });
  const meta = custom ? 'Your order' : league ? 'Against the league’s starters · updates with every move' : 'Updates with every move';
  const actions = (
    <span className="flex items-center gap-2">
      {custom && <Button size="xs" variant="ghost" onClick={() => { onOrder(null); setEditing(false); }}>Use the data’s order</Button>}
      <Button size="xs" variant={editing ? 'primary' : 'outline'} onClick={() => setEditing((v) => !v)} aria-pressed={editing}>{editing ? 'Done' : 'Edit'}</Button>
    </span>
  );

  if (editing) {
    return (
      <Panel title="Team needs" meta="Set your own order" actions={actions}>
        <p className="px-4 pt-3 text-[12.5px] text-text-secondary">
          Your order is used for the draft room&apos;s suggestions, free agency and draft capital. It holds as the roster changes; each position still shows what the data says.
        </p>
        <ol className="divide-y divide-[color:var(--border-subtle)] mt-2" aria-label="Your needs, in order">
          {needs.filter((n) => !n.dismissed).map((n, i, list) => (
            <li key={n.pos} className="flex items-center gap-2.5 px-4 py-2 min-h-[48px]">
              <span className="figure text-[16px] w-5 text-text-muted">{i + 1}</span>
              <PositionBadge position={n.pos} />
              <span className="flex-1 min-w-0 text-[12px] text-text-muted truncate">{n.note}</span>
              <span className="flex items-center gap-1 shrink-0">
                <Button size="xs" variant="outline" onClick={() => move(n.pos, -1)} disabled={i === 0} aria-label={`Move ${n.pos} up`}>↑</Button>
                <Button size="xs" variant="outline" onClick={() => move(n.pos, 1)} disabled={i === list.length - 1} aria-label={`Move ${n.pos} down`}>↓</Button>
                <Button size="xs" variant="ghost" onClick={() => dismiss(n.pos)} aria-label={`${n.pos} is not a need`}>Not a need</Button>
              </span>
            </li>
          ))}
        </ol>
        {off.length > 0 && (
          <div className="px-4 py-3 border-t border-border-subtle">
            <span className="text-[12px] text-text-muted">Not a need:</span>
            <span className="inline-flex flex-wrap gap-1.5 ml-2 align-middle">
              {needs.filter((n) => n.dismissed).map((n) => (
                <button key={n.pos} type="button" onClick={() => restore(n.pos)} aria-label={`Add ${n.pos} back`}
                  className="inline-flex items-center gap-1 rounded border border-border-subtle hover:border-border-focus px-1.5 h-7 text-[12px]">
                  <PositionBadge position={n.pos} /> <span className="text-text-muted">Add back</span>
                </button>
              ))}
            </span>
          </div>
        )}
      </Panel>
    );
  }

  return (
    <Panel title="Team needs" meta={meta} actions={actions}>
      <ol className="divide-y divide-[color:var(--border-subtle)]">
        {top.map((n, i) => (
          <li key={n.pos}>
            <details className="group">
              <summary className="flex items-center gap-3 px-4 py-2 min-h-[44px] cursor-pointer list-none">
                <span className="figure text-[16px] w-5 text-text-muted">{i + 1}</span>
                <PositionBadge position={n.pos} />
                <span className="flex-1 min-w-0">
                  <span className="block h-1.5 rounded-full bg-bg-elevated overflow-hidden" aria-hidden="true">
                    <span className={`block h-full transition-all duration-500 ${n.score > 0.6 ? 'bg-bad' : n.score > 0.35 ? 'bg-accent' : 'bg-good'}`} style={{ width: `${Math.max(3, Math.min(100, Math.round((n.score / 1.2) * 100)))}%` }} />
                  </span>
                  <span className="block text-[12px] text-text-muted mt-1 group-open:whitespace-normal truncate">{n.note}</span>
                </span>
                {n.slots && <span className="text-[11px] text-accent shrink-0 group-open:hidden">Why</span>}
              </summary>
              {n.slots && <NeedSlots n={n} />}
            </details>
          </li>
        ))}
      </ol>
      {custom ? (
        <p className="px-4 py-2.5 text-[12px] text-text-muted border-t border-border-subtle">
          In your order. The bars and notes still show what the data says about each position.{off.length ? ` Not a need: ${off.join(', ')}.` : ''}
        </p>
      ) : league && (
        <p className="px-4 py-2.5 text-[12px] text-text-muted border-t border-border-subtle">
          Grades are how each player has played, as a percentile at his position: production (EPA per play for quarterbacks, EPA for backs and receivers; pressures and sacks; tackles; coverage) and snaps over the last two seasons. Offensive linemen, with no public per-player stats, are graded on snaps and contract. A need is how far his starters fall below the league&apos;s median starter, plus starters leaving in free agency, weighted by where teams have actually invested at each position over the last five offseasons. Disagree? Edit the order.
        </p>
      )}
    </Panel>
  );
}

const ordinalPct = (x) => { const v = Math.round(x * 100); return `${v}${v % 100 >= 11 && v % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][v % 10] || 'th'}`; };

function NeedSlots({ n }) {
  const bench = n.bench;
  const spots = Array.from({ length: n.of }, (_, i) => n.slots[i] || null);
  return (
    <div className="px-4 pb-3 pl-12 grid gap-1.5 text-[12.5px]">
      {spots.map((s, i) => (
        <div key={i} className="grid grid-cols-[minmax(0,1fr)_88px] items-center gap-3">
          <span className="min-w-0">
            <span className={`block truncate ${s ? 'text-text-primary' : 'text-bad'}`}>{s ? s.name : 'No one under contract'}</span>
            {s && (
              <span className="block text-[11.5px] text-text-muted truncate">
                {s.basis === 'rookie' ? `Rookie, pick ${s.pick}` : s.basis === 'second-year' ? `Year two, graded on his draft slot` : s.basis === 'none' ? 'No recent snaps'
                  : s.basis === 'performance' ? `Play: ${ordinalPct(s.grade)} percentile` : s.basis === 'snaps-worth' ? `${ordinalPct(s.grade)} percentile (snaps and contract)` : `${ordinalPct(s.grade)} percentile`}
                {s.lastYear != null && s.basis !== 'rookie' ? ` · signed through ${s.lastYear}` : ''}
              </span>
            )}
          </span>
          <span className="relative h-2 rounded-full bg-bg-elevated" title={`Typical player in this spot: ${ordinalPct(s?.bench ?? bench)} percentile`}>
            {s && <span className={`absolute inset-y-0 left-0 rounded-full ${s.grade >= (s.bench ?? bench) - 0.05 ? 'bg-good' : s.grade >= (s.bench ?? bench) * 0.6 ? 'bg-accent' : 'bg-bad'}`} style={{ width: `${Math.round(s.grade * 100)}%` }} />}
            <span className="absolute -top-1 -bottom-1 w-px bg-text-primary/70" style={{ left: `${Math.round((s?.bench ?? bench) * 100)}%` }} aria-hidden="true" />
          </span>
        </div>
      ))}
      <span className="text-[11.5px] text-text-muted">
        Line: the league&apos;s typical player in that spot (best vs. best, second vs. second).{' '}
        {n.backup ? `Next up: ${n.backup.name} (${ordinalPct(n.backup.grade)}).` : 'No backup under contract.'}
        {n.leaving?.length ? ` Unsigned starter${n.leaving.length > 1 ? 's' : ''} leaving in free agency: ${n.leaving.join(', ')}.` : ''}
      </span>
    </div>
  );
}

// The move log, newest last, with each move's effect on this season's space.
function MovesPanel({ off, season }) {
  const ledger = off.result?.ledger || [];
  const net = ledger.reduce((a, l) => a + l.delta, 0);
  return (
    <Panel id="moves" title="Moves" meta={ledger.length ? `${money(net, { sign: true })} of ${season} cap space` : null}>
      {ledger.length === 0 ? (
        <p className="p-4 text-[14px] text-text-muted max-w-[52ch]">
          No moves yet. Use Re-sign on a pending free agent, or Moves on any contract to release, restructure or extend it.
        </p>
      ) : (
        <ol className="divide-y divide-[color:var(--border-subtle)]">
          {ledger.map((l, i) => (
            <li key={`${i}-${l.move.at || ''}`} className="flex flex-wrap items-center gap-3 px-4 py-2 min-h-[44px]">
              <span className="figure text-[16px] w-5 text-text-muted">{i + 1}</span>
              <span className="flex-1 min-w-0">
                <span className={`block text-[14px] ${l.error ? 'text-text-muted line-through' : 'text-text-primary'}`}>{l.label}</span>
                {l.error && <span className="block text-[12px] text-bad">{l.error}; skipped</span>}
              </span>
              {!l.error && (
                <span className={`tabular text-[14px] font-semibold ${l.delta > 0 ? 'text-good' : l.delta < 0 ? 'text-bad' : 'text-text-muted'}`}>
                  {money(l.delta, { sign: true })}
                </span>
              )}
              <UndoButton off={off} index={i} label={l.label} />
            </li>
          ))}
        </ol>
      )}
    </Panel>
  );
}

function SortMark({ active, dir }) {
  return (
    <svg width="9" height="9" viewBox="0 0 10 10" aria-hidden="true" className={active ? 'opacity-100' : 'opacity-30'}>
      {(!active || dir === 'asc') && <path d="M5 1 L9 5 H1 Z" fill="currentColor" />}
      {(!active || dir === 'desc') && <path d="M5 9 L1 5 H9 Z" fill="currentColor" />}
    </svg>
  );
}
