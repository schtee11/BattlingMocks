import { useEffect, useMemo, useState } from 'react';
import { Panel } from './ui/Card.jsx';
import { Button } from './ui/Button.jsx';
import { UndoButton } from './UndoButton.jsx';
import { FundPanel } from './FundPanel.jsx';
import { useFirmness } from '../hooks/useFirmness.js';
import { Modal } from './ui/Modal.jsx';
import { PositionBadge } from './ui/Badge.jsx';
import { Skeleton } from './ui/Skeleton.jsx';
import { api } from '../lib/api.js';
import { capPos, money } from '../lib/cap.js';
import { playerKey, previewMove } from '../lib/offseason.js';
import { MarketBasis } from './MarketBasis.jsx';
import { MoveDialog } from './MoveDialog.jsx';
import { askOf, buildMarket, interest, interestLabel, negotiate, offerPresets } from '../lib/freeAgency.js';
import { teamName } from '../lib/teams.js';
import { applyNeedsOrder, rosterNeeds } from '../lib/teamNeeds.js';
import { useNeedsOrder } from '../hooks/useNeedsOrder.js';
import toast from 'react-hot-toast';

// Free agency: every free agent in the league, available until you sign
// him. Pick a player, make an offer, and he answers on the spot: signs,
// counters, or turns it down.

const PAGE = 40;
// valuation rides along so a signing is graded (depth chart, needs) like everyone else.
const snapshot = (p) => ({ id: p.id, name: p.name, pos: p.pos, team: p.team, apy: p.apy, capLast: p.capLast, signed: p.signed, draft: p.draft, valuation: p.valuation, chart: p.chart, status: p.status });
const spaceText = (v) => (v < 0 ? `${money(-v)} over` : money(v));
const signMove = (e, o) => ({ type: 'sign', player: snapshot(e.p), years: o.years, apy: o.apy, bonus: o.bonus, ...(o.voids ? { voids: o.voids } : {}) });

// variant 'drawer': just the market and the offer flow, for the free-agent
// drawer that opens over other views (initialPos picks the position).
export function FreeAgencyTab({ cap, off, scoutNeeds = [], onBack, variant = 'tab', initialPos = null }) {
  const drawer = variant === 'drawer';
  const state = off?.result?.state;
  const totals = off?.result?.totals;
  const season = state?.season;
  const team = state?.team;
  const seed = String(off?.active?.id ?? 'unsaved');
  const [pool, setPool] = useState(null);
  const [poolError, setPoolError] = useState(null);
  const [target, setTarget] = useState(null);
  // Your own pending free agent: the contract desk (re-sign or tag).
  const [ownTarget, setOwnTarget] = useState(null);
  const [firm, lowball] = useFirmness(seed);
  // A position can arrive in the URL (?pos=WR), e.g. from the depth chart.
  const [pos, setPos] = useState(() => initialPos || new URLSearchParams(window.location.search).get('pos') || 'NEEDS');
  const [q, setQ] = useState('');
  const [affordable, setAffordable] = useState(false);
  const [limit, setLimit] = useState(PAGE);

  useEffect(() => {
    let live = true;
    api.getFreeAgents().then((r) => live && setPool(r)).catch((e) => live && setPoolError(e.message || 'didn’t load'));
    return () => { live = false; };
  }, []);

  const entries = useMemo(() => (pool && season ? buildMarket(pool.players, { season, team, seed }) : []), [pool, season, team, seed]);
  const mine = useMemo(() => new Set((state?.players || []).map(playerKey)), [state]);
  const positions = useMemo(() => ['NEEDS', 'YOURS', 'ALL', ...new Set(entries.map((e) => capPos(e.p.pos)))], [entries]);
  // Your own players whose contracts ended: re-sign or tag them here.
  const pendingByKey = useMemo(() => new Map((state?.pending || []).map((p) => [playerKey(p), p])), [state]);
  const [needsOrder] = useNeedsOrder(seed);
  const needs = useMemo(() => applyNeedsOrder(rosterNeeds(state, scoutNeeds), needsOrder), [state, scoutNeeds, needsOrder]);
  const topNeeds = useMemo(() => new Set(needs.filter((n) => !n.dismissed).slice(0, 3).map((n) => n.pos)), [needs]);
  const starters = useMemo(() => new Set(needs.flatMap((n) => n.starters)), [needs]);
  const space = totals?.capSpace ?? 0;
  // Signings in the log, including any an earlier change made unaffordable
  // (shown struck through with the reason rather than vanishing).
  // Re-signs and tags of your own players count too (their move names the player by key).
  const signedHere = useMemo(() => {
    const roster = new Map((state?.players || []).map((p) => [playerKey(p), p]));
    return (off?.result?.ledger || []).filter((l) => ['sign', 'resign', 'tag'].includes(l.move.type)).map((l) => {
      const who = typeof l.move.player === 'object' ? l.move.player : roster.get(String(l.move.player)) || { name: l.label, pos: '' };
      return { ...l, who };
    });
  }, [off?.result, state]);

  const rows = useMemo(() => {
    const ql = q.trim().toLowerCase();
    return entries
      .filter((e) => !mine.has(e.key)
        && (pos === 'YOURS' ? pendingByKey.has(e.key) : pos === 'ALL' || (pos === 'NEEDS' ? topNeeds.has(capPos(e.p.pos)) : capPos(e.p.pos) === pos))
        && (!affordable || askOf(e).apy <= space)
        && (!ql || e.p.name.toLowerCase().includes(ql)))
      .sort((a, b) => b.market - a.market);
  }, [entries, mine, pos, q, topNeeds, affordable, space, pendingByKey]);

  if (!cap || !state || off.loading) return <Wrap><Skeleton className="h-[480px]" /></Wrap>;
  if (poolError) return <Wrap><Panel title="Free agency"><p className="p-4 text-[14px]">The free-agent list didn&apos;t load: {poolError}. Reload to try again.</p></Panel></Wrap>;

  const sign = async (e, o) => {
    await off.addMove(signMove(e, o));
    setTarget(null);
    toast.success(`${e.p.name} signs: ${o.years} yr, ${money(o.apy)} a year`);
  };

  const dialog = (
    <OfferDialog e={target} state={state} meta={pool?.valuation_meta} firmness={target ? firm[target.key] || 0 : 0}
      onClose={() => setTarget(null)}
      onLowball={() => lowball(target.key)}
      onSign={(o) => sign(target, o)} starters={starters}
      onFund={async (moves) => { await off.addMoves(moves); toast.success(`Made room: ${moves.length} move${moves.length === 1 ? '' : 's'}`); }} />
  );
  const ownDialog = (
    <MoveDialog target={ownTarget} state={state} onClose={() => setOwnTarget(null)} starters={starters} seed={seed} firmness={firm} onLowball={lowball}
      onConfirm={(move) => { off.addMove(move); setOwnTarget(null); }}
      onFund={async (moves) => { await off.addMoves(moves); toast.success(`Made room: ${moves.length} move${moves.length === 1 ? '' : 's'}`); }} />
  );
  const market = (
        <Panel title="The market" meta={`${rows.length} available`}>
          <div className="px-4 py-3 border-b border-border-subtle grid gap-2">
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Position">
              {positions.map((p) => (
                <button key={p} type="button" aria-pressed={pos === p} onClick={() => { setPos(p); setLimit(PAGE); }}
                  className={`min-h-[32px] px-2.5 rounded-md border text-[12px] font-semibold ${pos === p ? 'border-accent bg-accent/15 text-text-primary' : 'border-border-subtle text-text-secondary hover:border-border-focus'}`}>
                  {p === 'ALL' ? 'All' : p === 'NEEDS' ? `Your needs: ${[...topNeeds].join(', ')}` : p === 'YOURS' ? `Your free agents (${pendingByKey.size})` : p}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <input className="field flex-1 min-w-[180px]" type="search" placeholder="Find a player" aria-label="Find a free agent" value={q} onChange={(e) => { setQ(e.target.value); setLimit(PAGE); }} />
              <label className="flex items-center gap-2 text-[13px] text-text-secondary">
                <input type="checkbox" checked={affordable} onChange={(e) => setAffordable(e.target.checked)} /> Only players I can afford
              </label>
            </div>
          </div>
          {!pool ? <div className="p-4 space-y-2">{Array.from({ length: 8 }, (_, i) => <Skeleton key={i} className="h-9" />)}</div> : (
            <div className="overflow-x-auto">
              <table className="data-table">
                <thead><tr><th>Player</th><th className="num">Asking</th><th className="num hidden sm:table-cell">Years</th><th className="w-px"><span className="sr-only">Sign</span></th></tr></thead>
                <tbody>
                  {rows.slice(0, limit).map((e) => {
                    const ask = askOf(e);
                    const fits = ask.apy <= space;
                    return (
                      <tr key={e.key}>
                        <td className="max-w-0 w-full">
                          <span className="flex items-center gap-2 min-w-0">
                            <PositionBadge position={capPos(e.p.pos)} />
                            <span className="font-semibold truncate">{e.p.name}</span>
                            {topNeeds.has(capPos(e.p.pos)) && <span className="text-[11px] font-semibold text-accent">Need</span>}
                            <span className="text-[12px] text-text-muted whitespace-nowrap">{e.age ? `${e.age}, ` : ''}{e.own ? 'yours' : e.p.team}</span>
                          </span>
                        </td>
                        <td className={`num whitespace-nowrap ${fits ? '' : 'text-text-muted'}`}>{money(ask.apy)}</td>
                        <td className="num hidden sm:table-cell">{ask.years}</td>
                        <td className="text-right">
                          {pendingByKey.has(e.key)
                            ? <Button size="xs" variant="outline" onClick={() => setOwnTarget({ kind: 'fa', player: pendingByKey.get(e.key) })} aria-label={`Re-sign or tag ${e.p.name}`}>Re-sign</Button>
                            : <Button size="xs" variant="outline" onClick={() => setTarget(e)} aria-label={`Make an offer to ${e.p.name}`}>Offer</Button>}
                        </td>
                      </tr>
                    );
                  })}
                  {rows.length === 0 && <tr><td colSpan={4} className="text-text-muted">{pos === 'YOURS' ? 'None of your free agents are left unsigned.' : 'No players match.'}</td></tr>}
                </tbody>
              </table>
            </div>
          )}
          {rows.length > limit && (
            <div className="px-4 py-2 border-t border-border-subtle flex items-center justify-between">
              <span className="text-[13px] text-text-muted">Showing {limit} of {rows.length}</span>
              <Button size="xs" variant="ghost" onClick={() => setLimit((n) => n + PAGE)}>Show more</Button>
            </div>
          )}
        </Panel>
  );
  if (drawer) return <>{market}{dialog}{ownDialog}</>;

  return (
    <>
      <div className="max-w-[1680px] mx-auto px-4 sm:px-6 mt-6">
        <section className="bg-panel border border-border-subtle rounded-lg p-4 sm:p-5 flex flex-wrap items-end justify-between gap-4">
          <div className="min-w-0">
            <h2 className="font-cond font-extrabold text-[28px] sm:text-[34px] leading-none">Free agency</h2>
            <p className="text-[14px] text-text-secondary mt-2 max-w-[70ch]">
              Every free agent in the league is available until you sign him. Make an offer and he answers right away: he signs, counters, or passes. Lowballs make him firmer.
            </p>
          </div>
          <div>
            <div className="text-[12px] text-text-muted">Signed so far</div>
            <div className="figure text-[26px]">{signedHere.filter((l) => !l.error).length}</div>
          </div>
        </section>
      </div>

      <div className="max-w-[1680px] mx-auto px-4 sm:px-6 mt-4 grid gap-5 xl:grid-cols-[minmax(0,1.6fr)_minmax(340px,1fr)]">
        {market}

        <div className="grid gap-5 content-start min-w-0">
          <Panel title="Your moves" meta={signedHere.length ? `${money(signedHere.reduce((a, l) => a + l.delta, 0), { sign: true })} of cap space` : null}>
            {signedHere.length === 0 ? (
              <p className="p-4 text-[14px] text-text-muted">Nobody yet. Bring back your own free agents, or start with your needs: {[...topNeeds].join(', ')}.</p>
            ) : (
              <ul className="divide-y divide-[color:var(--border-subtle)]">
                {signedHere.map((l) => (
                  <li key={`${l.move.type}-${playerKey(l.who)}`} className="flex flex-wrap items-center gap-2 px-4 py-2 min-h-[48px]">
                    <PositionBadge position={capPos(l.who.pos)} />
                    <span className="flex-1 min-w-0">
                      <span className={`block text-[14px] font-semibold truncate ${l.error ? 'line-through text-text-muted' : ''}`}>{l.who.name}</span>
                      <span className="block text-[12px] text-text-muted tabular">{l.move.type === 'tag' ? 'Franchise tag' : `${l.move.type === 'resign' ? 'Re-signed, ' : ''}${l.move.years} yr, ${money(l.move.apy)} a year`}</span>
                      {l.error && <span className="block text-[12px] text-bad">{l.error}; not signed</span>}
                    </span>
                    {!l.error && <span className="tabular text-[13px] font-semibold text-bad">{money(l.delta, { sign: true })}</span>}
                    <UndoButton off={off} index={off.result.ledger.indexOf(l)} label={l.label} />
                  </li>
                ))}
              </ul>
            )}
          </Panel>
          <Panel title="Team needs" meta="Updates as you sign">
            <ol className="divide-y divide-[color:var(--border-subtle)]">
              {needs.filter((n) => !n.dismissed).slice(0, 5).map((n) => (
                <li key={n.pos}>
                  <button type="button" onClick={() => { setPos(n.pos); setLimit(PAGE); }} className="w-full flex items-center gap-3 px-4 py-2 min-h-[44px] text-left hover:bg-bg-elevated">
                    <PositionBadge position={n.pos} />
                    <span className="flex-1 min-w-0">
                      <span className="block h-1.5 rounded-full bg-bg-elevated overflow-hidden" aria-hidden="true">
                        <span className={`block h-full transition-all duration-500 ${n.score > 0.6 ? 'bg-bad' : n.score > 0.35 ? 'bg-accent' : 'bg-good'}`} style={{ width: `${Math.max(3, Math.min(100, Math.round((n.score / 1.2) * 100)))}%` }} />
                      </span>
                      <span className="block text-[12px] text-text-muted mt-1 truncate">{n.note}</span>
                    </span>
                    <span className="text-[12px] text-text-secondary">Browse</span>
                  </button>
                </li>
              ))}
            </ol>
          </Panel>
          {onBack && <Button variant="ghost" onClick={onBack}>Back to the offseason</Button>}
        </div>
      </div>

      {dialog}
      {ownDialog}
    </>
  );
}

const Wrap = ({ children }) => <div className="max-w-[1680px] mx-auto px-4 sm:px-6 mt-6">{children}</div>;

function Meter({ value }) {
  const tone = value >= 1 ? 'bg-good' : value >= 0.5 ? 'bg-accent' : 'bg-bad';
  return (
    <span className="flex items-center gap-2">
      <span className="flex-1 h-2 rounded-full bg-bg-elevated overflow-hidden" aria-hidden="true">
        <span className={`block h-full transition-all duration-300 ${tone}`} style={{ width: `${Math.round(value * 100)}%` }} />
      </span>
      <span className={`text-[12px] font-semibold whitespace-nowrap ${value >= 1 ? 'text-good' : value >= 0.5 ? 'text-accent' : 'text-bad'}`}>{interestLabel(value)}</span>
    </span>
  );
}

function OfferDialog({ e, state, firmness, onClose, onLowball, onSign, starters, onFund, meta }) {
  const presets = useMemo(() => (e ? offerPresets(e) : []), [e]);
  const [terms, setTerms] = useState(null);
  const [reply, setReply] = useState(null);
  useEffect(() => { if (e) { setTerms({ ...presets[0] }); setReply(null); } }, [e, presets]);
  if (!e || !terms) return null;
  const pv = previewMove(state, signMove(e, terms));
  const warm = interest(terms, e, firmness);
  const ask = askOf(e);
  const setField = (k) => (ev) => {
    const v = k === 'years' ? parseInt(ev.target.value, 10) || 1 : k === 'voids' ? parseInt(ev.target.value, 10) || 0 : Math.round(parseFloat(ev.target.value || '0') * 1e6) || 0;
    setTerms({ ...terms, id: null, [k]: v });
    setReply(null);
  };
  const submit = () => {
    const r = negotiate(terms, e, firmness);
    if (r.kind === 'accept') return onSign(terms);
    if (r.kind === 'reject') onLowball();
    setReply(r);
  };

  return (
    <Modal open={!!e} onClose={onClose} size="xl" title={<span className="flex items-center gap-2"><PositionBadge position={capPos(e.p.pos)} />{e.p.name}</span>} footer={<>
      <Button variant="ghost" onClick={onClose}>Cancel</Button>
      <Button onClick={submit} disabled={!!pv.error}>{warm >= 1 ? 'Sign him' : 'Make offer'}</Button>
    </>}>
      <p className="text-[14px] text-text-secondary -mt-1">
        {e.age ? `Age ${e.age}. ` : ''}{e.own ? 'Your own free agent. ' : `Last with the ${teamName(e.p.team)}. `}
        Asking {money(ask.apy)} a year for {ask.years} year{ask.years === 1 ? '' : 's'}.
        {firmness > 0 && <span className="text-bad"> He&apos;s turned down {firmness} lowball{firmness === 1 ? '' : 's'} and is firmer now.</span>}
      </p>
      <div className="mt-3"><MarketBasis player={e.p} meta={meta} ask={ask.apy} /></div>
      <div className="mt-4 grid gap-2 sm:grid-cols-3" role="group" aria-label="Choose an offer">
        {presets.map((p) => {
          const d = previewMove(state, signMove(e, p));
          const on = terms.id === p.id;
          return (
            <button key={p.id} type="button" aria-pressed={on} onClick={() => { setTerms({ ...p }); setReply(null); }}
              className={`text-left rounded-md border p-3 grid gap-1 ${on ? 'border-accent bg-accent/10' : 'border-border-subtle hover:border-border-focus'}`}>
              <span className="font-semibold text-[15px] text-text-primary">{p.title}</span>
              <span className="text-[13px] text-text-secondary">{p.years} yr, {money(p.apy)} a year{p.bonus ? `, ${money(p.bonus)} bonus` : ''}</span>
              {d.error ? <span className="text-[12px] text-bad">{d.error}</span>
                : <span className="text-[13px] font-semibold text-bad tabular">{money(d.delta, { sign: true })} cap space</span>}
              <span className="text-[12px] text-text-muted">{p.id === 'ask' && firmness > 0 ? 'His ask has gone up since' : p.note}</span>
              <Meter value={interest(p, e, firmness)} />
            </button>
          );
        })}
      </div>
      <div className="mt-4 grid gap-3">
        <div className="grid gap-3 grid-cols-2 sm:grid-cols-4">
          <label className="grid gap-1"><span className="text-[12px] text-text-muted">Years</span>
            <select className="field" value={terms.years} onChange={setField('years')}>{[1, 2, 3, 4, 5, 6].map((n) => <option key={n} value={n}>{n}</option>)}</select>
          </label>
          <label className="grid gap-1"><span className="text-[12px] text-text-muted">Per year ($M)</span>
            <input className="field" type="number" step="0.1" min="0" value={terms.apy / 1e6} onChange={setField('apy')} />
          </label>
          <label className="grid gap-1"><span className="text-[12px] text-text-muted">Signing bonus ($M)</span>
            <input className="field" type="number" step="0.1" min="0" value={terms.bonus / 1e6} onChange={setField('bonus')} />
          </label>
          <label className="grid gap-1"><span className="text-[12px] text-text-muted">Void years</span>
            <select className="field" value={terms.voids || 0} onChange={setField('voids')} title="Years that only spread the bonus: a lower cap number now, dead money when the deal voids">
              {[0, 1, 2, 3, 4].filter((n) => n === 0 || terms.years + n <= 5 || n === (terms.voids || 0)).map((n) => <option key={n} value={n}>{n === 0 ? 'None' : n}</option>)}
            </select>
          </label>
        </div>
        {terms.voids > 0 && <p className="text-[12px] text-text-muted -mt-1">The bonus spreads over {Math.min(5, terms.years + terms.voids)} years, {terms.voids} of them void. What&apos;s left in those hits the cap as dead money the year after the deal ends.</p>}
        <div className="grid gap-1" aria-live="polite">
          <span className="text-[12px] text-text-muted">How he feels about this offer</span>
          <Meter value={warm} />
          <span className="text-[13px] text-text-secondary tabular">
            {pv.error ? <span className="text-bad">{pv.error}</span> : <>Cap space after: <b className={pv.after.capSpace < 0 ? 'text-bad' : 'text-text-primary'}>{spaceText(pv.after.capSpace)}</b> ({money(pv.delta, { sign: true })})</>}
          </span>
        </div>
        {pv.error && <FundPanel state={state} move={signMove(e, terms)} starters={starters} onFund={onFund} />}
        {reply && (
          <div className={`rounded-md border p-3 text-[14px] ${reply.kind === 'counter' ? 'border-accent bg-accent/10' : 'border-[color:var(--error-text)] bg-bad/10'}`} role="status">
            {reply.kind === 'counter' ? (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <span><b>He counters:</b> {reply.offer.years} yr, {money(reply.offer.apy)} a year{reply.offer.bonus ? `, ${money(reply.offer.bonus)} bonus` : ''}.</span>
                <span className="flex gap-2">
                  <Button size="sm" onClick={() => onSign({ ...reply.offer, voids: terms.voids })} disabled={!!previewMove(state, signMove(e, { ...reply.offer, voids: terms.voids })).error}>Accept counter</Button>
                  <Button size="sm" variant="ghost" onClick={() => { setTerms({ ...reply.offer, id: null }); setReply(null); }}>Edit it</Button>
                </span>
              </div>
            ) : (
              <span><b className="text-bad">He passes.</b> That&apos;s well under what he&apos;s looking for, and he&apos;ll want a bit more now.</span>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
}
