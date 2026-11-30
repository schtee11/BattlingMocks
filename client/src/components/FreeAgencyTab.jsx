import { useCallback, useEffect, useMemo, useState } from 'react';
import { Panel } from './ui/Card.jsx';
import { Button } from './ui/Button.jsx';
import { Modal } from './ui/Modal.jsx';
import { PositionBadge } from './ui/Badge.jsx';
import { Skeleton } from './ui/Skeleton.jsx';
import { api } from '../lib/api.js';
import { capPos, money } from '../lib/cap.js';
import { applyMove, playerKey, previewMove } from '../lib/offseason.js';
import {
  FA_DAYS, buildMarket, cpuContract, isLeftover, offerOdds, offerPresets, statusOf, wins, wire,
} from '../lib/freeAgency.js';
import { teamName } from '../lib/teams.js';
import { rosterNeeds } from '../lib/teamNeeds.js';

// The free-agency market: a board of every free agent in the league, a day
// clock you advance, a wire of signings around the league, and your offers
// with live odds. Offers resolve when a player's day comes.

const offersKey = (seed) => `gmdesk_fa_offers_${seed}`;
const readOffers = (seed) => { try { return JSON.parse(localStorage.getItem(offersKey(seed)) || '{}'); } catch { return {}; } };
const PAGE = 40;
const snapshot = (p) => ({ id: p.id, name: p.name, pos: p.pos, team: p.team, apy: p.apy, capLast: p.capLast, signed: p.signed, draft: p.draft });
const spaceText = (v) => (v < 0 ? `${money(-v)} over` : money(v));
const short = (t) => teamName(t).split(' ').slice(-1)[0];

export function FreeAgencyTab({ cap, off, scoutNeeds = [], onBack }) {
  const state = off?.result?.state;
  const totals = off?.result?.totals;
  const season = state?.season;
  const team = state?.team;
  const day = state?.faDay || 0;
  const seed = String(off?.active?.id ?? 'unsaved');
  const [pool, setPool] = useState(null);
  const [poolError, setPoolError] = useState(null);
  const [offers, setOffers] = useState(() => readOffers(seed));
  const [target, setTarget] = useState(null);
  const [report, setReport] = useState(null);
  const [pos, setPos] = useState('ALL');
  const [q, setQ] = useState('');
  const [showGone, setShowGone] = useState(false);
  const [limit, setLimit] = useState(PAGE);

  useEffect(() => {
    let live = true;
    api.getFreeAgents().then((r) => live && setPool(r)).catch((e) => live && setPoolError(e.message || 'didn’t load'));
    return () => { live = false; };
  }, []);
  useEffect(() => { setOffers(readOffers(seed)); setReport(null); }, [seed]);
  const saveOffers = useCallback((next) => {
    setOffers(next);
    localStorage.setItem(offersKey(seed), JSON.stringify(next));
  }, [seed]);

  const entries = useMemo(() => (pool && season ? buildMarket(pool.players, { season, team, seed }) : []), [pool, season, team, seed]);
  const byKey = useMemo(() => new Map(entries.map((e) => [e.key, e])), [entries]);
  const mine = useMemo(() => new Set((state?.players || []).map(playerKey)), [state]);
  const news = useMemo(() => wire(entries, day, mine, team), [entries, day, mine, team]);
  const positions = useMemo(() => ['ALL', 'NEEDS', ...new Set(entries.map((e) => capPos(e.p.pos)))], [entries]);
  // Top needs from the roster as it stands, so they shift as you sign.
  const needs = useMemo(() => rosterNeeds(state, scoutNeeds), [state, scoutNeeds]);
  const topNeeds = useMemo(() => new Set(needs.slice(0, 3).map((n) => n.pos)), [needs]);

  const rows = useMemo(() => {
    const ql = q.trim().toLowerCase();
    return entries
      .map((e) => ({ e, s: statusOf(e, day, mine) }))
      .filter(({ e, s }) => (showGone || s.kind === 'open' || offers[e.key])
        && (pos === 'ALL' || (pos === 'NEEDS' ? topNeeds.has(capPos(e.p.pos)) : capPos(e.p.pos) === pos))
        && (!ql || e.p.name.toLowerCase().includes(ql)))
      .sort((a, b) => (a.s.kind === 'open' ? 0 : 1) - (b.s.kind === 'open' ? 0 : 1) || b.e.market - a.e.market);
  }, [entries, day, mine, showGone, offers, pos, q, topNeeds]);

  const open = Object.entries(offers).filter(([k]) => byKey.has(k) && statusOf(byKey.get(k), day, mine).kind === 'open');
  const committed = open.reduce((a, [, o]) => a + o.apy, 0);
  const deciding = entries.filter((e) => e.day === day + 1 && !e.resigned && !mine.has(e.key)).length;
  const offersTomorrow = open.filter(([k]) => byKey.get(k).day === day + 1).length;

  if (!cap || !state || off.loading) return <Wrap><Skeleton className="h-[480px]" /></Wrap>;
  if (poolError) return <Wrap><Panel title="Free agency"><p className="p-4 text-[14px]">The free-agent list didn&apos;t load: {poolError}. Reload to try again.</p></Panel></Wrap>;

  // Advance the clock: players whose day it is pick the best offer.
  const advance = async () => {
    const next = day + 1;
    const moves = [{ type: 'fa_day', day: next }];
    let sim = applyMove(state, moves[0]).state;
    const won = []; const lost = []; const voided = [];
    const rest = { ...offers };
    const due = open.filter(([k]) => byKey.get(k).day === next).sort((a, b) => byKey.get(b[0]).market - byKey.get(a[0]).market);
    for (const [k, o] of due) {
      const e = byKey.get(k);
      delete rest[k];
      if (wins(o, e, next)) {
        const m = { type: 'sign', player: snapshot(e.p), years: o.years, apy: o.apy, bonus: o.bonus, day: next };
        const r = applyMove(sim, m);
        if (r.error) voided.push({ e, why: r.error });
        else { sim = r.state; moves.push(m); won.push({ e, o }); }
      } else lost.push({ e, c: cpuContract(e) });
    }
    // Offers on players already gone are dropped.
    for (const k of Object.keys(rest)) if (!byKey.has(k) || statusOf(byKey.get(k), day, mine).kind !== 'open') delete rest[k];
    saveOffers(rest);
    await off.addMoves(moves);
    const signedLeague = entries.filter((e) => e.day === next && !e.resigned).length - won.length;
    setReport({ day: next, won, lost, voided, signedLeague });
  };

  const signNow = (e, o) => {
    off.addMove({ type: 'sign', player: snapshot(e.p), years: o.years, apy: o.apy, bonus: o.bonus, day });
    const rest = { ...offers }; delete rest[e.key]; saveOffers(rest);
    setTarget(null);
  };

  const label = day === 0 ? 'Open free agency' : day < FA_DAYS ? `Advance to day ${day + 1}` : 'The market has closed';

  return (
    <>
      <div className="max-w-[1680px] mx-auto px-4 sm:px-6 mt-6">
        <section className="bg-panel border border-border-subtle rounded-lg p-4 sm:p-5 grid gap-4 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-center">
          <div className="min-w-0 grid gap-3">
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <h2 className="font-cond font-extrabold text-[28px] sm:text-[34px] leading-none">Free agency</h2>
              <span className="text-[14px] text-text-secondary">
                {day === 0 ? `Before the market opens: place offers now, they're decided on each player's day.`
                  : day < FA_DAYS ? `Day ${day} of ${FA_DAYS}. ${deciding} player${deciding === 1 ? '' : 's'} decide tomorrow.`
                    : 'The market is closed. Unsigned depth players will still take a one-year deal.'}
              </span>
            </div>
            <DayClock day={day} />
          </div>
          <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
            <div>
              <div className="text-[12px] text-text-muted">{season} cap space</div>
              <div className={`figure text-[26px] ${totals.capSpace < 0 ? 'text-bad' : 'text-text-primary'}`}>{spaceText(totals.capSpace)}</div>
              {open.length > 0 && <div className="text-[12px] text-text-muted tabular">{open.length} offer{open.length === 1 ? '' : 's'} out, about {money(committed)} a year</div>}
            </div>
            <div className="grid gap-1">
              <Button size="lg" onClick={advance} disabled={day >= FA_DAYS || off.status === 'saving'}>{label}</Button>
              {day < FA_DAYS && <span className="text-[12px] text-text-muted">{offersTomorrow ? `${offersTomorrow} of your offers get an answer` : 'None of your offers are due yet'}</span>}
            </div>
          </div>
        </section>
        {report && <DayReport report={report} onClose={() => setReport(null)} />}
      </div>

      <div className="max-w-[1680px] mx-auto px-4 sm:px-6 mt-4 grid gap-5 xl:grid-cols-[minmax(0,1.6fr)_minmax(340px,1fr)]">
        <Panel title="The market" meta={`${entries.filter((e) => statusOf(e, day, mine).kind === 'open').length} still available`}>
          <div className="px-4 py-3 border-b border-border-subtle grid gap-2">
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Position">
              {positions.map((p) => (
                <button key={p} type="button" aria-pressed={pos === p} onClick={() => { setPos(p); setLimit(PAGE); }}
                  className={`min-h-[32px] px-2.5 rounded-md border text-[12px] font-semibold ${pos === p ? 'border-accent bg-accent/15 text-text-primary' : 'border-border-subtle text-text-secondary hover:border-border-focus'}`}>
                  {p === 'ALL' ? 'All' : p === 'NEEDS' ? `Your needs: ${[...topNeeds].join(', ')}` : p}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <input className="field flex-1 min-w-[180px]" type="search" placeholder="Find a player" aria-label="Find a free agent" value={q} onChange={(e) => { setQ(e.target.value); setLimit(PAGE); }} />
              <label className="flex items-center gap-2 text-[13px] text-text-secondary">
                <input type="checkbox" checked={showGone} onChange={(e) => setShowGone(e.target.checked)} /> Show signed players
              </label>
            </div>
          </div>
          {!pool ? <div className="p-4 space-y-2">{Array.from({ length: 8 }, (_, i) => <Skeleton key={i} className="h-9" />)}</div> : (
            <div className="overflow-x-auto">
              <table className="data-table">
                <thead><tr><th>Player</th><th className="num">Market</th><th className="hidden sm:table-cell">Decides</th><th className="w-px text-right">Your offer</th></tr></thead>
                <tbody>
                  {rows.slice(0, limit).map(({ e, s }) => {
                    const o = offers[e.key];
                    const odds = o && s.kind === 'open' ? offerOdds(o, e, day) : null;
                    return (
                      <tr key={e.key} className={s.kind === 'gone' ? 'opacity-60' : ''}>
                        <td className="max-w-0 w-full">
                          <span className="flex items-center gap-2 min-w-0">
                            <PositionBadge position={capPos(e.p.pos)} />
                            <span className="font-semibold truncate">{e.p.name}</span>
                            {topNeeds.has(capPos(e.p.pos)) && <span className="text-[11px] font-semibold text-accent">Need</span>}
                            <span className="text-[12px] text-text-muted whitespace-nowrap">{e.age ? `${e.age}, ` : ''}{e.p.team === team ? 'yours' : e.p.team}</span>
                          </span>
                        </td>
                        <td className="num whitespace-nowrap">{money(e.market)}</td>
                        <td className="hidden sm:table-cell whitespace-nowrap text-[13px]">
                          {s.kind === 'yours' ? <span className="text-good font-semibold">Signed with you</span>
                            : s.kind === 'gone' ? <span className="text-text-muted">{s.resigned ? 'Re-signed' : 'Signed'}, {short(s.team)}</span>
                              : s.leftover ? <span className="text-accent font-semibold">Available now</span>
                                : <span className={s.day === day + 1 ? 'text-text-primary font-semibold' : 'text-text-secondary'}>{s.day === day + 1 ? 'Tomorrow' : `Day ${s.day}`}</span>}
                        </td>
                        <td className="text-right whitespace-nowrap">
                          {s.kind !== 'open' ? null : o ? (
                            <button type="button" onClick={() => setTarget(e)} className="inline-flex items-center gap-1.5 min-h-[32px] px-2 rounded-md border border-border-subtle hover:border-border-focus" aria-label={`Edit your offer to ${e.p.name}, ${Math.round(odds * 100)}% chance`}>
                              <Odds odds={odds} /><span className="text-[12px] text-text-secondary">{money(o.apy)}</span>
                            </button>
                          ) : (
                            <Button size="xs" variant={s.leftover ? 'primary' : 'outline'} onClick={() => setTarget(e)} aria-label={`Make an offer to ${e.p.name}`}>{s.leftover ? 'Sign' : 'Offer'}</Button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                  {rows.length === 0 && <tr><td colSpan={4} className="text-text-muted">No players match.</td></tr>}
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

        <div className="grid gap-5 content-start min-w-0">
          <Panel title="Your offers" meta={open.length ? `${open.length} out` : null}>
            {open.length === 0 ? (
              <p className="p-4 text-[14px] text-text-muted">No offers out. Use Offer on any player; it&apos;s decided on his day.</p>
            ) : (
              <ul className="divide-y divide-[color:var(--border-subtle)]">
                {open.sort((a, b) => byKey.get(a[0]).day - byKey.get(b[0]).day).map(([k, o]) => {
                  const e = byKey.get(k);
                  return (
                    <li key={k} className="flex items-center gap-2 px-4 py-2 min-h-[48px]">
                      <PositionBadge position={capPos(e.p.pos)} />
                      <span className="flex-1 min-w-0">
                        <span className="block text-[14px] font-semibold truncate">{e.p.name}</span>
                        <span className="block text-[12px] text-text-muted tabular">{o.years} yr, {money(o.apy)} a year · {e.day === day + 1 ? 'decides tomorrow' : `day ${e.day}`}</span>
                      </span>
                      <Odds odds={offerOdds(o, e, day)} />
                      <Button size="xs" variant="ghost" onClick={() => setTarget(e)} aria-label={`Change offer to ${e.p.name}`}>Edit</Button>
                    </li>
                  );
                })}
              </ul>
            )}
          </Panel>

          <Panel title="League wire" meta={day === 0 ? 'Before the market' : `Through day ${day}`}>
            {news.length === 0 ? <p className="p-4 text-[14px] text-text-muted">Quiet so far.</p> : (
              <ol className="max-h-[520px] overflow-y-auto divide-y divide-[color:var(--border-subtle)]">
                {news.slice(0, 120).map((n) => (
                  <li key={n.key} className={`px-4 py-2 ${n.day === day && day > 0 ? 'bg-accent/5' : ''}`}>
                    <span className="block text-[13px] text-text-primary">{n.text}</span>
                    <span className="block text-[12px] text-text-muted">{n.day === 0 ? 'Before free agency' : `Day ${n.day}`}{n.terms ? ` · ${n.terms}` : ''}</span>
                  </li>
                ))}
              </ol>
            )}
          </Panel>
          {onBack && <Button variant="ghost" onClick={onBack}>Back to the offseason</Button>}
        </div>
      </div>

      <OfferDialog e={target} day={day} state={state} existing={target ? offers[target.key] : null}
        onClose={() => setTarget(null)}
        onPlace={(o) => { saveOffers({ ...offers, [target.key]: o }); setTarget(null); }}
        onWithdraw={() => { const r = { ...offers }; delete r[target.key]; saveOffers(r); setTarget(null); }}
        onSignNow={(o) => signNow(target, o)} />
    </>
  );
}

const Wrap = ({ children }) => <div className="max-w-[1680px] mx-auto px-4 sm:px-6 mt-6">{children}</div>;

function Odds({ odds }) {
  const pct = Math.round(odds * 100);
  const tone = odds >= 0.7 ? 'text-good border-[color:var(--success-text)]' : odds >= 0.35 ? 'text-accent border-accent' : 'text-bad border-[color:var(--error-text)]';
  return <span className={`inline-block min-w-[46px] text-center text-[12px] font-bold tabular border rounded px-1.5 py-0.5 ${tone}`}>{pct}%</span>;
}

function DayClock({ day }) {
  const steps = ['Before', ...Array.from({ length: FA_DAYS }, (_, i) => `Day ${i + 1}`)];
  return (
    <ol className="flex items-center gap-1" aria-label={`Free agency: ${day === 0 ? 'not open yet' : `day ${day} of ${FA_DAYS}`}`}>
      {steps.map((s, i) => (
        <li key={s} className="flex-1 min-w-0">
          <div className={`h-1.5 rounded-full ${i < day ? 'bg-accent/50' : i === day ? 'bg-accent' : 'bg-bg-elevated'}`} />
          <div className={`mt-1 text-[11px] truncate ${i === day ? 'text-text-primary font-semibold' : 'text-text-muted'}`}>{s}</div>
        </li>
      ))}
    </ol>
  );
}

function DayReport({ report, onClose }) {
  const { day, won, lost, voided, signedLeague } = report;
  return (
    <div className="mt-3 bg-panel border border-accent/50 rounded-lg p-4 grid gap-2" role="status">
      <div className="flex items-start justify-between gap-3">
        <h3 className="text-[16px] font-bold">{day === 1 ? 'Free agency is open' : `Day ${day}`}: {signedLeague} signing{signedLeague === 1 ? '' : 's'} around the league</h3>
        <Button size="xs" variant="ghost" onClick={onClose}>Dismiss</Button>
      </div>
      {won.length === 0 && lost.length === 0 && voided.length === 0 && <p className="text-[14px] text-text-secondary">None of your offers were due today.</p>}
      <ul className="grid gap-1 text-[14px]">
        {won.map(({ e, o }) => <li key={e.key} className="text-good"><b>Signed</b> {e.p.pos} {e.p.name}: {o.years} yr, {money(o.apy)} a year</li>)}
        {lost.map(({ e, c }) => <li key={e.key} className="text-text-secondary"><b className="text-bad">Lost</b> {e.p.pos} {e.p.name} to the {teamName(e.dest)}, who paid {money(c.apy)} a year</li>)}
        {voided.map(({ e, why }) => <li key={e.key} className="text-text-secondary"><b className="text-bad">Fell through</b> {e.p.name}: {why}</li>)}
      </ul>
    </div>
  );
}

function OfferDialog({ e, day, state, existing, onClose, onPlace, onWithdraw, onSignNow }) {
  const presets = useMemo(() => (e ? offerPresets(e, day) : []), [e, day]);
  const [sel, setSel] = useState(null);
  const [custom, setCustom] = useState(null);
  useEffect(() => {
    if (!e) return;
    setCustom(existing ? { ...existing } : null);
    setSel(existing ? null : presets[1]?.id || presets[0]?.id);
  }, [e, existing, presets]);
  if (!e) return null;
  const leftover = isLeftover(e, day);
  const chosen = custom || presets.find((p) => p.id === sel) || presets[0];
  const signMove = (o) => ({ type: 'sign', player: { id: e.p.id, name: e.p.name, pos: e.p.pos }, years: o.years, apy: o.apy, bonus: o.bonus });
  const pv = previewMove(state, signMove(chosen));
  const odds = offerOdds(chosen, e, day);
  const setField = (k) => (ev) => {
    const v = k === 'years' ? parseInt(ev.target.value, 10) || 1 : Math.round(parseFloat(ev.target.value || '0') * 1e6) || 0;
    setCustom({ ...(custom || chosen), [k]: v });
    setSel(null);
  };

  return (
    <Modal open={!!e} onClose={onClose} size="xl" title={<span className="flex items-center gap-2"><PositionBadge position={capPos(e.p.pos)} />{e.p.name}</span>} footer={<>
      {existing && <Button variant="ghost" onClick={onWithdraw}>Withdraw offer</Button>}
      <Button variant="ghost" onClick={onClose}>Cancel</Button>
      <Button onClick={() => (leftover ? onSignNow(chosen) : onPlace({ years: chosen.years, apy: chosen.apy, bonus: chosen.bonus }))} disabled={!!pv.error}>
        {leftover ? 'Sign him' : existing ? 'Update offer' : 'Place offer'}
      </Button>
    </>}>
      <p className="text-[14px] text-text-secondary -mt-1">
        {e.age ? `Age ${e.age}. ` : ''}{e.p.team === state.team ? 'Your own free agent. ' : `Last with the ${teamName(e.p.team)}. `}
        Market price about {money(e.market)} a year; he&apos;s looking for {e.ideal} year{e.ideal === 1 ? '' : 's'}.
        {leftover ? ' Still unsigned, so he takes a one-year deal now.' : ` He decides on day ${e.day}${e.day === day + 1 ? ' (tomorrow)' : ''}.`}
      </p>
      <div className={`mt-4 grid gap-2 ${presets.length > 2 ? 'sm:grid-cols-2' : ''}`} role="group" aria-label="Choose an offer">
        {presets.map((p) => {
          const o = offerOdds(p, e, day);
          const d = previewMove(state, signMove(p));
          return (
            <button key={p.id} type="button" aria-pressed={!custom && sel === p.id} onClick={() => { setSel(p.id); setCustom(null); }}
              className={`text-left rounded-md border p-3 grid gap-1 ${!custom && sel === p.id ? 'border-accent bg-accent/10' : 'border-border-subtle hover:border-border-focus'}`}>
              <span className="flex items-baseline justify-between gap-2">
                <span className="font-semibold text-[15px] text-text-primary">{p.title}</span>
                <Odds odds={o} />
              </span>
              <span className="text-[13px] text-text-secondary">{p.years} yr, {money(p.apy)} a year{p.bonus ? `, ${money(p.bonus)} bonus` : ''}</span>
              {d.error ? <span className="text-[12px] text-bad">{d.error}</span>
                : <span className="text-[13px] font-semibold text-bad tabular">{money(d.delta, { sign: true })} cap space in {state.season}</span>}
              <span className="text-[12px] text-text-muted">{p.note}</span>
            </button>
          );
        })}
      </div>
      {!leftover && (
        <div className="mt-4 grid gap-3">
          <p className="text-[13px] font-semibold text-text-primary">Or set your own terms</p>
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="grid gap-1"><span className="text-[12px] text-text-muted">Years</span>
              <select className="field" value={chosen.years} onChange={setField('years')}>{[1, 2, 3, 4, 5, 6].map((n) => <option key={n} value={n}>{n}</option>)}</select>
            </label>
            <label className="grid gap-1"><span className="text-[12px] text-text-muted">Per year ($M)</span>
              <input className="field" type="number" step="0.1" min="0" value={chosen.apy / 1e6} onChange={setField('apy')} />
            </label>
            <label className="grid gap-1"><span className="text-[12px] text-text-muted">Signing bonus ($M)</span>
              <input className="field" type="number" step="0.1" min="0" value={chosen.bonus / 1e6} onChange={setField('bonus')} />
            </label>
          </div>
          <p className="text-[14px] tabular" aria-live="polite">
            Chance he picks you: <b className={odds >= 0.7 ? 'text-good' : odds >= 0.35 ? 'text-accent' : 'text-bad'}>{Math.round(odds * 100)}%</b>
            {pv.error ? <span className="text-bad"> · {pv.error}</span> : <span className="text-text-secondary"> · {money(pv.delta, { sign: true })} cap space in {state.season}</span>}
          </p>
        </div>
      )}
    </Modal>
  );
}
