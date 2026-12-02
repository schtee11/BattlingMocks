import { useEffect, useMemo, useState } from 'react';
import { Modal } from './ui/Modal.jsx';
import { Button } from './ui/Button.jsx';
import { PositionBadge } from './ui/Badge.jsx';
import { capPos, money } from '../lib/cap.js';
import { MAX_VOID_YEARS, POST_JUNE1_LIMIT, payCutAnswer, payCutFloor, playerKey, releaseImpact, restructureRoom, tagCost, tagGroup } from '../lib/offseason.js';
import { maxYears, playerAge } from '../lib/contractOffers.js';
import { capTimeline, dealLedger, negotiationEntry, scenarios, situations } from '../lib/contractDesk.js';
import { askOf, interest, interestLabel, negotiate } from '../lib/freeAgency.js';
import { MarketBasis } from './MarketBasis.jsx';
import { FundPanel } from './FundPanel.jsx';

// The contract desk: one place for every move on a player.
//
// Across the top, every scenario for this contract with what it does to
// this season's cap and the years after. Pick one and shape it with
// sliders; the year-by-year chart redraws as you drag. Re-signs and
// extensions are negotiated: he signs, counters, or passes, and a pass
// makes him firmer. Under it, a table compares the scenario with another
// (the current deal by default) on cap hit, cash, guarantees and the dead
// money if he were cut each year. All numbers come from replaying the move
// on the save.

const NEGOTIATED = new Set(['resign', 'extend']);
const CONFIRM = { restructure: 'Restructure', extend: 'Offer extension', resign: 'Offer contract', release: 'Release him', tag: 'Apply the tag', paycut: 'He takes the pay cut' };
const roundTo = (v, step = 100_000) => Math.round(v / step) * step;
const up5 = (x) => Math.min(1, Math.ceil(x * 20 - 1e-9) / 20);
// The default guarantee: the bonus plus the first year's salary.
const defaultGtdShare = (years, share) => up5(share + (1 - share) / Math.max(1, years));
// A bonus needs more than one year to spread over: real years or void years.
const spreads = (t) => t.years + (t.voids || 0) > 1;
const bonusOf = (t) => (spreads(t) ? roundTo(t.apy * t.years * t.share) : 0);
const gtdOf = (t) => Math.max(bonusOf(t), roundTo(t.apy * t.years * (t.gtdShare ?? 0)));

function defaultTerms(sc) {
  const m = sc?.move;
  if (!m) return {};
  if (m.type === 'restructure') return { amount: m.amount, voids: m.voids || 0 };
  if (m.type === 'paycut') return { amount: m.amount, guarantee: !!m.guarantee };
  if (m.type === 'extend' || m.type === 'resign') {
    const share = m.years > 1 ? m.bonus / (m.apy * m.years) : 0;
    return { years: m.years, apy: m.apy, share, gtdShare: defaultGtdShare(m.years, share), convert: m.convert ?? true, voids: m.voids || 0 };
  }
  if (m.type === 'release') return { postJune1: !!m.postJune1 };
  return {};
}

function moveFrom(sc, t, key) {
  if (!sc?.move) return null;
  switch (sc.kind) {
    case 'restructure': return { type: 'restructure', player: key, amount: t.amount, ...(t.voids ? { voids: t.voids } : {}) };
    case 'extend': return { type: 'extend', player: key, years: t.years, apy: t.apy, bonus: bonusOf(t), gtd: gtdOf(t), convert: !!t.convert, ...(t.voids ? { voids: t.voids } : {}) };
    case 'resign': return { type: 'resign', player: key, years: t.years, apy: t.apy, bonus: bonusOf(t), gtd: gtdOf(t), ...(t.voids ? { voids: t.voids } : {}) };
    case 'paycut': return { type: 'paycut', player: key, amount: t.amount, guarantee: !!t.guarantee };
    case 'release': return { type: 'release', player: key, postJune1: !!t.postJune1 };
    default: return sc.move;
  }
}

export function MoveDialog({ target, state, onClose, onConfirm, seed = 'unsaved', firmness = {}, onLowball, starters, onFund, restructureEdit = null }) {
  const p = target?.player;
  const pending = target?.kind === 'fa';
  const season = state?.season;
  const key = p ? playerKey(p) : null;
  const list = useMemo(() => (p && state ? scenarios(state, p, { pending, restructureEdit }) : []), [p, state, pending, restructureEdit]);
  const [sel, setSel] = useState(null);
  const [terms, setTerms] = useState({});
  const [reply, setReply] = useState(null);
  const [baseId, setBaseId] = useState(null);

  // Opens on the scenario the caller asked for, or the first real move.
  useEffect(() => {
    if (!p) return;
    const want = target.action === 'release' ? 'release' : target.action;
    const first = list.find((s) => s.id === want || s.kind === want) || list.find((s) => s.move) || list[0];
    setSel(first?.id || null);
    setTerms(defaultTerms(first));
    setReply(null);
    setBaseId(null);
    // only when the player changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p, target]);

  const sc = list.find((s) => s.id === sel) || list[0];
  const move = useMemo(() => moveFrom(sc, terms, key), [sc, terms, key]);
  // Changing an earlier restructure is measured on the plan without it.
  const scState = sc?.edit && restructureEdit ? restructureEdit.base : state;
  const timeline = useMemo(() => (scState && key ? capTimeline(scState, move, key) : null), [scState, move, key]);
  // The comparison's other side: the chosen scenario as offered, else the
  // no-move one (keep, or let him go), else the first other scenario.
  const others = list.filter((s) => s.id !== sc?.id && !s.error);
  const base = others.find((s) => s.id === baseId) || others.find((s) => !s.move) || others[0] || null;
  const ledgerA = useMemo(() => (state && key && base ? dealLedger(state, base.move, key) : null), [state, key, base]);
  const ledgerB = useMemo(() => (scState && key ? dealLedger(scState, move, key) : null), [scState, key, move]);
  const firm = firmness[key] || 0;
  const entry = useMemo(() => (p && sc && NEGOTIATED.has(sc.kind)
    ? negotiationEntry(p, { season, team: state.team, seed, extend: sc.kind === 'extend' }) : null), [p, sc, season, state, seed]);
  if (!p || !state || !sc) return null;

  const pick = (s) => {
    setSel(s.id);
    // Release now / after June 1 share one editor.
    setTerms(defaultTerms(s));
    setReply(null);
  };
  const setT = (patch) => { setTerms((t) => ({ ...t, ...patch })); setReply(null); };
  const offer = move && entry ? { years: move.years, apy: move.apy, bonus: move.bonus, gtd: move.gtd } : null;
  const warm = offer ? interest(offer, entry, firm) : null;

  const submit = () => {
    if (!move) return onClose();
    if (!entry) return onConfirm(move);
    const r = negotiate(offer, entry, firm);
    if (r.kind === 'accept') return onConfirm(move);
    if (r.kind === 'reject') onLowball?.(key);
    setReply(r);
  };
  const acceptCounter = () => {
    const o = reply.offer;
    onConfirm({ ...move, years: o.years, apy: o.apy, bonus: o.bonus, gtd: undefined });
  };

  const age = playerAge(p, season);
  const cur = p.cap?.[season];
  const chips = !pending ? situations(p, state, starters) : [];
  const label = !move ? 'Done' : entry && warm >= 1 ? (sc.kind === 'extend' ? 'Sign the extension' : 'Sign him') : sc.edit ? 'Change restructure' : CONFIRM[sc.kind];

  return (
    <Modal open={!!p} onClose={onClose} size="2xl" title={<span className="flex items-center gap-2"><PositionBadge position={capPos(p.pos)} />{p.name}</span>} footer={<>
      <Button variant="ghost" onClick={onClose}>Cancel</Button>
      <Button variant={sc.kind === 'release' ? 'danger' : 'primary'} disabled={!!timeline?.error} onClick={submit}>{label}</Button>
    </>}>
      <div className="-mt-1 flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <p className="text-[14px] text-text-secondary">
          {age ? `Age ${age}. ` : ''}
          {pending
            ? `Pending free agent; made ${money(p.apy)} a year on his last deal.`
            : `${money(cur?.cap)} on the ${season} cap, signed through ${p.lastYear}.${p.est ? ' No yearly breakdown yet, so figures are estimates.' : ''}`}
        </p>
        {chips.map((c) => <Chip key={c.id} tone={c.tone}>{c.label}</Chip>)}
      </div>

      <div className={`mt-4 grid gap-2 grid-cols-2 ${list.length >= 5 ? 'lg:grid-cols-5' : list.length === 4 ? 'lg:grid-cols-4' : 'lg:grid-cols-3'}`} role="group" aria-label="Scenarios">
        {list.map((s) => <ScenarioCard key={s.id} s={s} season={season} on={s.id === sc.id} onPick={() => pick(s)} />)}
      </div>

      <div className="mt-5 grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
        <div className="grid gap-4 content-start min-w-0">
          <Editor sc={sc} p={sc.edit && restructureEdit ? restructureEdit.base.players.find((x) => playerKey(x) === key) || p : p} state={scState} terms={terms} setT={setT} entry={entry} edit={!!sc.edit} />
          {entry && (
            <div className="grid gap-1.5" aria-live="polite">
              <span className="text-[12px] text-text-muted">
                How he feels about this offer · he&apos;s asking about {money(askOf(entry).apy)} a year for {askOf(entry).years} year{askOf(entry).years === 1 ? '' : 's'}
              </span>
              <Meter value={warm} />
              <div className="mt-1"><MarketBasis player={p} meta={state.valuationMeta} ask={askOf(entry).apy} /></div>
              {firm > 0 && <span className="text-[12px] text-bad">He&apos;s turned down {firm} lowball{firm === 1 ? '' : 's'} and is firmer now.</span>}
            </div>
          )}
          {timeline?.error && onFund && <FundPanel state={state} move={move} starters={starters} onFund={onFund} />}
          {reply && <Reply reply={reply} onAccept={acceptCounter} onEdit={() => {
            const o = reply.offer;
            const share = o.years > 1 ? o.bonus / (o.apy * o.years) : 0;
            setT({ years: o.years, apy: o.apy, share, gtdShare: defaultGtdShare(o.years, share) });
          }} />}
        </div>
        <div className="min-w-0">
          <Timeline t={timeline} season={season} released={sc.kind === 'release'} />
        </div>
      </div>
      {ledgerA && ledgerB && !ledgerB.error && (
        <Compare a={ledgerA} b={ledgerB} aTitle={base.id === 'keep' ? 'Current deal' : base.title} bTitle={sc.title} others={others} baseId={base.id} onBase={setBaseId} />
      )}
    </Modal>
  );
}

function Chip({ tone, children }) {
  const c = tone === 'bad' ? 'text-bad border-[color:var(--error-text)]' : tone === 'good' ? 'text-good border-[color:var(--success-text)]' : 'text-accent border-accent';
  return <span className={`text-[11px] font-semibold border rounded px-1.5 py-0.5 whitespace-nowrap ${c}`}>{children}</span>;
}

function Delta({ v, suffix }) {
  if (!v) return <span className="text-text-muted">No change{suffix ? ` ${suffix}` : ''}</span>;
  return <span className={v > 0 ? 'text-good' : 'text-bad'}>{money(v, { sign: true })}{suffix ? ` ${suffix}` : ''}</span>;
}

function ScenarioCard({ s, season, on, onPick }) {
  return (
    <button type="button" aria-pressed={on} onClick={onPick} disabled={!!s.error}
      className={`text-left rounded-md border p-3 grid gap-0.5 content-start transition-colors disabled:opacity-50 ${on ? 'border-accent bg-accent/10' : 'border-border-subtle hover:border-border-focus'}`}>
      <span className="font-semibold text-[14px] text-text-primary">{s.title}</span>
      {s.error ? <span className="text-[12px] text-bad">{s.error}</span> : (
        <>
          <span className="text-[13px] font-semibold tabular"><Delta v={s.thisYear} suffix={`in ${season}`} /></span>
          <span className="text-[12px] tabular"><Delta v={s.later} suffix="later" /></span>
        </>
      )}
      <span className="hidden sm:block text-[12px] text-text-muted">{s.note}</span>
    </button>
  );
}

function Slider({ label, value, min, max, step, onChange, format, marks = [] }) {
  const pct = (v) => `${((v - min) / (max - min)) * 100}%`;
  return (
    <label className="grid gap-1.5">
      <span className="flex items-baseline justify-between gap-2">
        <span className="text-[13px] font-semibold text-text-primary">{label}</span>
        <span className="figure text-[18px] tabular">{format(value)}</span>
      </span>
      <span className="relative">
        <input type="range" className="w-full accent-[var(--accent,#f2b705)] cursor-pointer" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} />
        {marks.map((m) => (
          <span key={m.label} className="absolute -bottom-3.5 -translate-x-1/2 text-[10px] text-text-muted whitespace-nowrap pointer-events-none" style={{ left: pct(m.value) }}>▲ {m.label}</span>
        ))}
      </span>
      {marks.length > 0 && <span className="h-2" />}
    </label>
  );
}

function YearsPicker({ value, max, onChange, label }) {
  return (
    <div className="grid gap-1.5">
      <span className="text-[13px] font-semibold text-text-primary">{label}</span>
      <div className="seg" role="group" aria-label={label}>
        {Array.from({ length: max }, (_, i) => i + 1).map((n) => (
          <button key={n} type="button" aria-pressed={value === n} onClick={() => onChange(n)}>{n}</button>
        ))}
      </div>
    </div>
  );
}

function Editor({ sc, p, state, terms, setT, entry, edit = false }) {
  const { season } = state;
  switch (sc.kind) {
    case 'keep': return <p className="text-[14px] text-text-secondary">His contract stays as it is. Compare the other scenarios above to see what each would change.</p>;
    case 'walk': return <p className="text-[14px] text-text-secondary">He leaves in free agency and costs nothing. You can still sign him back from the Free agency tab later, at his asking price.</p>;
    case 'tag': return <TagInfo p={p} state={state} />;
    case 'restructure': {
      const room = restructureRoom(p, season, terms.voids || 0);
      const amount = Math.min(terms.amount || 0, room.max);
      return (
        <div className="grid gap-3">
          <p className="text-[14px] text-text-secondary">
            {edit
              ? `You restructured him earlier this offseason. A contract is restructured once per offseason, so this changes that restructure instead of adding another.`
              : `Turn base salary into a signing bonus spread over ${room.years} years: room now, higher cap numbers later.`}
          </p>
          {room.max > 0 && <Slider label="Salary converted to bonus" value={amount} min={100_000} max={room.max} step={100_000}
            onChange={(v) => setT({ amount: v })} format={money} marks={[{ value: room.max / 2, label: 'Half' }]} />}
          <VoidPicker p={p} season={season} value={terms.voids || 0} onChange={(v) => {
            const r = restructureRoom(p, season, v);
            setT({ voids: v, amount: Math.min(Math.max(terms.amount || 0, r.max ? 100_000 : 0), r.max) || r.max });
          }} />
        </div>
      );
    }
    case 'paycut': {
      const cur = p.cap?.[season] || {};
      const floor = payCutFloor(p, !!terms.guarantee) ?? cur.base;
      const lo = Math.max(1_300_000, Math.min(floor, cur.base) - 2_000_000);
      const no = payCutAnswer(p, season, terms.amount, !!terms.guarantee);
      return (
        <div className="grid gap-3">
          <p className="text-[14px] text-text-secondary">
            Ask him to play this season for less. He agrees only if it beats being released: no lower than his guaranteed salary, and about what he&apos;d get on the open market. Guaranteeing the new salary gets you a little more off.
          </p>
          <Slider label={`New ${season} base salary (was ${money(cur.base)})`} value={Math.min(cur.base - 100_000, Math.max(lo, terms.amount || floor))}
            min={lo} max={Math.max(lo + 100_000, cur.base - 100_000)} step={100_000} onChange={(v) => setT({ amount: v })} format={money}
            marks={floor < cur.base ? [{ value: floor, label: 'His floor' }] : []} />
          <label className="flex items-center gap-2 text-[14px] text-text-primary">
            <input type="checkbox" checked={!!terms.guarantee} onChange={(e) => setT({ guarantee: e.target.checked })} />
            Guarantee the new salary
          </label>
          <p className={`text-[14px] font-semibold ${no ? 'text-bad' : 'text-good'}`} role="status">{no ? `He says no. ${no}.` : 'He’ll take it.'}</p>
        </div>
      );
    }
    case 'release': {
      const now = releaseImpact(p, season, false);
      const june = releaseImpact(p, season, true);
      const multi = Object.keys(p.cap || {}).filter((y) => Number(y) >= season).length > 1;
      const left = POST_JUNE1_LIMIT - state.postJune1Used;
      return (
        <div className="grid gap-2">
          <p className="text-[14px] text-text-secondary">His cap number comes off; bonus still to be counted and guaranteed salary become dead money.</p>
          <div className="grid gap-2 sm:grid-cols-2">
            <Toggle on={!terms.postJune1} onClick={() => setT({ postJune1: false })} title="Release now" text={`${money(now.now)} dead money in ${season}`} />
            {multi && <Toggle on={!!terms.postJune1} disabled={left <= 0 && !terms.postJune1} onClick={() => setT({ postJune1: true })} title="June 1 release"
              text={left <= 0 ? 'None left this year' : `${money(june.now)} in ${season}, ${money(june.next)} in ${season + 1}`} />}
          </div>
        </div>
      );
    }
    case 'extend':
    case 'resign': {
      const ext = sc.kind === 'extend';
      const ask = entry ? askOf(entry) : null;
      const market = entry?.market || terms.apy;
      const lo = roundTo(Math.max(1_300_000, market * 0.6));
      const hi = roundTo(Math.max(market * 1.5, lo + 1_000_000));
      return (
        <div className="grid gap-4">
          <YearsPicker label={ext ? 'Years added' : 'Years'} value={terms.years} max={Math.max(maxYears(p, season), terms.years || 1, 2)} onChange={(n) => setT({ years: n })} />
          <Slider label={ext ? 'New money per year' : 'Per year'} value={Math.min(hi, Math.max(lo, terms.apy || market))} min={lo} max={hi} step={100_000}
            onChange={(v) => setT({ apy: v })} format={money} marks={ask ? [{ value: Math.min(hi, ask.apy), label: 'His ask' }] : []} />
          <Slider label="Paid as signing bonus" value={Math.round((terms.share || 0) * 100)} min={0} max={60} step={5}
            onChange={(v) => setT({ share: v / 100, gtdShare: Math.max(terms.gtdShare ?? 0, spreads(terms) ? v / 100 : 0) })} format={(v) => (spreads(terms) ? `${v}% · ${money(roundTo((terms.apy || 0) * terms.years * v / 100))}` : 'None on one year: add a void year')} />
          <Slider label="Guaranteed in total" value={Math.round(Math.max(terms.gtdShare ?? 0, spreads(terms) ? terms.share || 0 : 0) * 100)}
            min={spreads(terms) ? Math.round((terms.share || 0) * 100) : 0} max={100} step={5}
            onChange={(v) => setT({ gtdShare: v / 100 })} format={(v) => `${v}% · ${money(roundTo((terms.apy || 0) * terms.years * v / 100))}`} />
          <p className="text-[12px] text-text-muted -mt-1">Players value guaranteed money. The bonus spreads over up to five years on the cap; guaranteed salary becomes dead money if you cut him.</p>
          <VoidPicker p={p} season={season} value={terms.voids || 0} onChange={(v) => setT({ voids: v })} realYears={(ext ? Object.keys(p.cap || {}).filter((y) => Number(y) >= season).length : 0) + (terms.years || 1)} />
          {ext && (
            <label className="flex items-center gap-2 text-[14px] text-text-primary">
              <input type="checkbox" checked={!!terms.convert} onChange={(e) => setT({ convert: e.target.checked })} />
              Also convert this season&apos;s salary into the bonus (lower cap number now)
            </label>
          )}
        </div>
      );
    }
    default: return null;
  }
}

// Void years: extra years that exist only to spread the bonus. Proration
// stops at five years in all, so past that more void years do nothing.
function VoidPicker({ p, season, value, onChange, realYears = null }) {
  const real = realYears ?? Object.keys(p.cap || {}).filter((y) => Number(y) >= season).length;
  const useful = Math.max(0, Math.min(MAX_VOID_YEARS, 5 - real));
  const opts = Array.from({ length: Math.max(useful, value) + 1 }, (_, i) => i);
  return (
    <div className="grid gap-1.5">
      <span className="text-[13px] font-semibold text-text-primary">Void years</span>
      {useful === 0 && value === 0 ? (
        <span className="text-[13px] text-text-muted">The bonus already spreads over five years: void years wouldn&apos;t lower the cap number.</span>
      ) : (
        <>
          <div className="seg" role="group" aria-label="Void years">
            {opts.map((n) => <button key={n} type="button" aria-pressed={value === n} onClick={() => onChange(n)}>{n === 0 ? 'None' : n}</button>)}
          </div>
          <span className="text-[12px] text-text-muted">Spread the bonus over years he won&apos;t play: a lower cap number now. What&apos;s left in them hits the cap as dead money the year after the deal ends (or at once if he&apos;s cut or traded).</span>
        </>
      )}
    </div>
  );
}

function Toggle({ on, onClick, title, text, disabled }) {
  return (
    <button type="button" aria-pressed={on} onClick={onClick} disabled={disabled}
      className={`text-left rounded-md border p-3 grid gap-0.5 disabled:opacity-50 ${on ? 'border-accent bg-accent/10' : 'border-border-subtle hover:border-border-focus'}`}>
      <span className="font-semibold text-[14px]">{title}</span>
      <span className="text-[13px] text-text-secondary tabular">{text}</span>
    </button>
  );
}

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

function Reply({ reply, onAccept, onEdit }) {
  if (reply.kind === 'counter') {
    const o = reply.offer;
    return (
      <div className="rounded-md border border-accent bg-accent/10 p-3 text-[14px] flex flex-wrap items-center justify-between gap-3" role="status">
        <span><b>He counters:</b> {o.years} yr, {money(o.apy)} a year{o.bonus ? `, ${money(o.bonus)} bonus` : ''}.</span>
        <span className="flex gap-2">
          <Button size="sm" onClick={onAccept}>Accept counter</Button>
          <Button size="sm" variant="ghost" onClick={onEdit}>Edit it</Button>
        </span>
      </div>
    );
  }
  return (
    <div className="rounded-md border border-[color:var(--error-text)] bg-bad/10 p-3 text-[14px]" role="status">
      <b className="text-bad">He passes.</b> That&apos;s well under what he&apos;s looking for, and he&apos;ll want a bit more now.
    </div>
  );
}

// Year-by-year cap numbers: his current deal as an outline, the scenario
// filled in, dead money stacked in red. Bars ease to new heights as terms move.
function Timeline({ t, season, released }) {
  if (!t) return null;
  if (t.error) return <p className="banner-error border rounded-md px-3 py-2 text-[14px]">{t.error}.</p>;
  const max = Math.max(1, ...t.rows.map((r) => Math.max(r.was, r.now + Math.max(0, r.dead))));
  const h = (v) => `${Math.max(0, (v / max) * 100)}%`;
  return (
    <div className="border border-border-subtle rounded-md p-3 sm:p-4 grid gap-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="text-[13px] font-semibold text-text-primary">Cap number by season</span>
        <span className="flex gap-3 text-[11px] text-text-muted">
          <span className="flex items-center gap-1"><span className="inline-block w-2.5 h-2.5 rounded-sm border border-text-muted" />Current deal</span>
          <span className="flex items-center gap-1"><span className="inline-block w-2.5 h-2.5 rounded-sm bg-accent" />This scenario</span>
          {released && <span className="flex items-center gap-1"><span className="inline-block w-2.5 h-2.5 rounded-sm bg-bad" />Dead money</span>}
        </span>
      </div>
      <div className="grid grid-cols-5 gap-2 h-[170px] items-end">
        {t.rows.map((r) => (
          <div key={r.y} className="relative h-full flex items-end justify-center">
            <div className="absolute bottom-0 w-[70%] border border-dashed border-text-muted/70 rounded-t transition-[height] duration-300" style={{ height: h(r.was) }} aria-hidden="true" />
            <div className="relative w-[46%] flex flex-col justify-end h-full">
              {r.dead > 0 && <div className="w-full bg-bad rounded-t transition-[height] duration-300" style={{ height: h(r.dead) }} />}
              <div className={`w-full bg-accent transition-[height] duration-300 ${r.dead > 0 ? '' : 'rounded-t'}`} style={{ height: h(r.now) }} />
            </div>
          </div>
        ))}
      </div>
      <div className="grid grid-cols-5 gap-2 text-center">
        {t.rows.map((r) => {
          const d = r.was - r.now - r.dead;
          return (
            <div key={r.y} className="min-w-0">
              <div className="text-[12px] font-semibold text-text-primary">{r.y}</div>
              <div className="text-[12px] tabular text-text-secondary truncate">{money(r.now + r.dead)}</div>
              <div className={`text-[11px] tabular truncate ${d > 0 ? 'text-good' : d < 0 ? 'text-bad' : 'text-text-muted'}`}>{d ? money(d, { sign: true }) : '—'}</div>
            </div>
          );
        })}
      </div>
      <p className="text-[13px] tabular border-t border-border-subtle pt-2">
        Cap space: <b><Delta v={t.thisYear} suffix={`in ${season}`} /></b>
        <span className="text-text-muted"> · </span><Delta v={t.later} suffix={`over ${season + 1}–${season + 4}`} />
      </p>
    </div>
  );
}

function TagInfo({ p, state }) {
  const g = tagGroup(p.pos);
  const figure = g ? state.tagEstimates[g] : null;
  const cost = tagCost(p, state.tagEstimates);
  return (
    <div className="grid gap-2 text-[14px] text-text-secondary">
      <p>A one-year, fully guaranteed deal at {money(cost)}: the larger of the {g || p.pos} tag ({figure ? money(figure) : 'no figure'}) and 120% of last season&apos;s cap number ({money(Math.round((p.capLast || 0) * 1.2))}).</p>
      <p className="text-[13px] text-text-muted">Tag figures are estimates from the five largest cap numbers at each position over the last five seasons. One tag per team.</p>
    </div>
  );
}

// Two scenarios side by side, year by year: cap hit, cash, and what cutting
// him before that season would leave as dead money. The other side can be
// any scenario (the current deal by default); this one follows the sliders.
const METRICS = [
  { id: 'cap', label: 'Cap hit' },
  { id: 'cash', label: 'Cash' },
  { id: 'cut', label: 'Dead if cut' },
];

function Compare({ a, b, aTitle, bTitle, others, baseId, onBase }) {
  // Millions, no symbol, so five seasons fit on a phone.
  const cell = (v) => (v == null ? '—' : !v ? '0' : (v / 1e6).toFixed(Math.abs(v) >= 1e8 ? 0 : 1));
  return (
    <section className="mt-5 border border-border-subtle rounded-md p-3 sm:p-4 grid gap-3" aria-label="Compare scenarios">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5 text-[13px]">
        <span className="font-semibold text-text-primary">Compare</span>
        <span className="font-semibold text-accent">{bTitle}</span>
        <span className="text-text-muted">with</span>
        <select className="field !min-h-[34px] !py-1 text-[13px] w-auto" value={baseId} onChange={(e) => onBase(e.target.value)} aria-label="Compare with">
          {others.map((s) => <option key={s.id} value={s.id}>{s.id === 'keep' ? 'Current deal' : s.title}</option>)}
        </select>
      </div>
      <div className="grid grid-cols-[auto_repeat(5,minmax(0,1fr))] gap-x-1.5 sm:gap-x-3 text-[12px] sm:text-[13px] tabular" role="table">
        <span role="columnheader" className="text-[11px] text-text-muted">$M</span>
        {b.rows.map((r) => <span key={r.y} role="columnheader" className="text-right font-semibold text-text-primary">{r.y}</span>)}
        {METRICS.map((m) => (
          <div key={m.id} role="row" className="contents">
            <span role="rowheader" className="pt-2 border-t border-border-subtle text-text-secondary font-semibold whitespace-nowrap">{m.label}</span>
            {b.rows.map((r, i) => {
              const was = a.rows[i][m.id];
              const now = r[m.id];
              const d = (now ?? 0) - (was ?? 0);
              return (
                <span key={r.y} role="cell" className="pt-2 border-t border-border-subtle text-right min-w-0">
                  <span className="block text-text-muted truncate">{cell(was)}</span>
                  <span className={`block font-semibold truncate ${d > 0 ? 'text-bad' : d < 0 ? 'text-good' : 'text-text-primary'}`}>{cell(now)}</span>
                </span>
              );
            })}
          </div>
        ))}
      </div>
      <div className="grid gap-1 sm:grid-cols-2 text-[13px] tabular border-t border-border-subtle pt-2">
        <Sum label="Guaranteed still owed" a={a.gtd} b={b.gtd} />
        <Sum label={`Cash, ${b.rows[0].y}–${b.rows[b.rows.length - 1].y}`} a={a.cash} b={b.cash} />
      </div>
      <p className="text-[11px] text-text-muted">Each cell: <span className="text-text-secondary">{aTitle}</span> on top, <span className="text-accent">{bTitle}</span> below; red where it costs more. &ldquo;Dead if cut&rdquo; is a release before that season.</p>
    </section>
  );
}

function Sum({ label, a, b }) {
  const d = b - a;
  return (
    <span>
      <span className="text-text-secondary">{label}: </span>
      <span className="text-text-muted">{money(a)}</span> → <b className="text-text-primary">{money(b)}</b>
      {d !== 0 && <span className={d > 0 ? 'text-bad' : 'text-good'}> ({money(d, { sign: true })})</span>}
    </span>
  );
}
