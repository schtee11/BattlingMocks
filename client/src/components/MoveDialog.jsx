import { useEffect, useMemo, useState } from 'react';
import { Modal } from './ui/Modal.jsx';
import { Button } from './ui/Button.jsx';
import { PositionBadge } from './ui/Badge.jsx';
import { capPos, money } from '../lib/cap.js';
import {
  POST_JUNE1_LIMIT, playerKey, previewMove, releaseImpact, tagCost, tagGroup,
} from '../lib/offseason.js';
import { extendOffers, playerAge, resignOffers, restructureOffers } from '../lib/contractOffers.js';

// One dialog for every move on a player. Under contract: release,
// restructure, extend. Pending free agent: re-sign or franchise tag.
//
// Each move opens on ready-made offers, each card showing what it does to
// this season's cap space, so a move is one click. "Customize terms" opens
// the fields, prefilled from the chosen card. Previews replay the move on
// the current state, so their numbers are exactly what the ledger will show.

const PLAYER_ACTIONS = [
  { id: 'release', label: 'Release' },
  { id: 'restructure', label: 'Restructure' },
  { id: 'extend', label: 'Extend' },
];
const FA_ACTIONS = [
  { id: 'resign', label: 'Re-sign' },
  { id: 'tag', label: 'Franchise tag' },
];
const CONFIRM = { release: 'Release player', restructure: 'Restructure contract', extend: 'Extend contract', resign: 'Re-sign player', tag: 'Apply the tag' };
const HELP = {
  release: 'Cutting him removes his cap number; any bonus still to be counted, and guaranteed salary, becomes dead money.',
  restructure: 'Turn base salary into a signing bonus spread over the coming years: cap space now, higher cap numbers later.',
  extend: 'Add years at a new average. Converting this season’s salary into the bonus lowers his cap number now.',
  resign: 'Bring him back before free agency. Pick a deal, or customize the terms.',
};

const toM = (v) => (v == null ? '' : String(Math.round(v / 1e5) / 10));
const fromM = (s) => Math.round(parseFloat(s || '0') * 1e6) || 0;

function moveFor(action, player, f) {
  switch (action) {
    case 'release': return { type: 'release', player, postJune1: !!f.postJune1 };
    case 'restructure': return { type: 'restructure', player, amount: f.amount };
    case 'extend': return { type: 'extend', player, years: f.years, apy: f.apy, bonus: f.bonus, convert: !!f.convert };
    case 'resign': return { type: 'resign', player, years: f.years, apy: f.apy, bonus: f.bonus };
    case 'tag': return { type: 'tag', player };
    default: return null;
  }
}

function offersFor(action, p, season, state) {
  if (!p || !state) return { offers: [] };
  switch (action) {
    case 'resign': return resignOffers(p, season);
    case 'extend': return extendOffers(p, season);
    case 'restructure': return restructureOffers(p, season);
    case 'release': {
      const left = POST_JUNE1_LIMIT - state.postJune1Used;
      const multi = Object.keys(p.cap || {}).filter((y) => Number(y) >= season).length > 1;
      const offers = [{ id: 'now', title: 'Release now', note: 'All remaining dead money counts this season', postJune1: false }];
      if (multi) offers.push({ id: 'june', title: 'Post-June 1 release', note: `Splits the dead money over two seasons. ${left > 0 ? `${left} of ${POST_JUNE1_LIMIT} left` : 'None left this year'}`, postJune1: true, disabled: left <= 0 });
      return { offers, recommended: 'now' };
    }
    default: return { offers: [] };
  }
}

export function MoveDialog({ target, state, onClose, onConfirm }) {
  const open = !!target;
  const isFA = target?.kind === 'fa';
  const p = target?.player;
  const season = state?.season;
  const actions = isFA ? FA_ACTIONS : PLAYER_ACTIONS;
  const [chosen, setAction] = useState(actions[0].id);
  const [form, setForm] = useState({});
  const [offerId, setOfferId] = useState(null);
  const [custom, setCustom] = useState(false);
  // The previous player's choice can linger for one render; never apply a
  // contract move to a free agent or the reverse.
  const action = actions.some((a) => a.id === chosen) ? chosen : actions[0].id;
  const { offers, recommended, market, reason } = useMemo(() => offersFor(action, p, season, state), [action, p, season, state]);

  const applyOffer = (o) => {
    setOfferId(o.id);
    setForm((f) => ({
      ...f,
      ...(o.years != null ? { years: String(o.years), apy: toM(o.apy), bonus: toM(o.bonus), convert: o.convert ?? f.convert } : {}),
      ...(o.amount != null ? { amount: toM(o.amount) } : {}),
      ...(o.postJune1 != null ? { postJune1: o.postJune1 } : {}),
    }));
  };

  // A new player opens on his first move, terms hidden.
  useEffect(() => {
    if (!p) return;
    setAction(target.action || (isFA ? 'resign' : 'release'));
    setCustom(false);
    setForm({ postJune1: false, amount: '', years: '', apy: '', bonus: '', convert: true });
  }, [p, isFA, target]);

  // Each move starts on its recommended offer.
  useEffect(() => {
    if (!p) return;
    const o = offers.find((x) => x.id === recommended) || offers[0];
    if (o) applyOffer(o); else setOfferId(null);
    // applyOffer only sets state
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [offers, recommended, p]);

  const key = p ? playerKey(p) : null;
  const move = useMemo(() => (p ? moveFor(action, key, {
    postJune1: !!form.postJune1, amount: fromM(form.amount), years: parseInt(form.years, 10) || 0,
    apy: fromM(form.apy), bonus: fromM(form.bonus), convert: !!form.convert,
  }) : null), [p, key, action, form]);

  const preview = useMemo(() => (state && move ? previewMove(state, move) : null), [state, move]);
  const offerPreviews = useMemo(() => (state && p ? offers.map((o) => previewMove(state, moveFor(action, key, o))) : []), [state, p, key, offers, action]);
  if (!open || !state) return null;

  const set = (k) => (e) => {
    setOfferId(null);
    setForm((f) => ({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));
  };
  const cur = p.cap?.[season];
  const age = playerAge(p, season);
  const hasTerms = action === 'resign' || action === 'extend' || action === 'restructure';

  return (
    <Modal open={open} onClose={onClose} size="xl" title={
      <span className="flex items-center gap-2"><PositionBadge position={capPos(p.pos)} />{p.name}</span>
    } footer={<>
      <Button variant="ghost" onClick={onClose}>Cancel</Button>
      <Button variant={action === 'release' ? 'danger' : 'primary'} disabled={!!preview?.error || (hasTerms && !offers.length)} onClick={() => onConfirm(move)}>{CONFIRM[action]}</Button>
    </>}>
      <p className="text-[14px] text-text-secondary -mt-1">
        {age ? `Age ${age}. ` : ''}
        {isFA
          ? `Pending free agent. ${season - 1} cap number ${money(p.capLast)}, ${money(p.apy)} a year on the last deal.`
          : `${season} cap number ${money(cur?.cap)}, signed through ${p.lastYear}.${p.est ? ' No yearly breakdown yet, so figures are estimates.' : ''}`}
      </p>

      <div className="seg mt-4" role="group" aria-label="Move">
        {actions.map((a) => (
          <button key={a.id} type="button" aria-pressed={action === a.id} onClick={() => setAction(a.id)}>{a.label}</button>
        ))}
      </div>

      <div className="mt-4 grid gap-4">
        {HELP[action] && <p className="text-[14px] text-text-secondary">{HELP[action]}</p>}

        {action === 'tag' ? <TagInfo p={p} state={state} /> : offers.length === 0 ? (
          <p className="text-[14px] text-text-primary">{reason ? `${reason}.` : 'Nothing to offer here.'}</p>
        ) : (
          <div className={`grid gap-2 ${offers.length >= 3 ? 'sm:grid-cols-3' : 'sm:grid-cols-2'}`} role="group" aria-label="Choose an offer">
            {offers.map((o, i) => (
              <OfferCard key={o.id} offer={o} action={action} p={p} season={season} preview={offerPreviews[i]}
                selected={offerId === o.id} recommended={o.id === recommended && offers.length > 1} onPick={() => applyOffer(o)} />
            ))}
          </div>
        )}

        {market && (action === 'resign' || action === 'extend') && (
          <p className="text-[13px] text-text-muted">
            Estimated market value {money(market)} a year, from his current pay{age ? ' and age' : ''}.
          </p>
        )}

        {hasTerms && offers.length > 0 && (
          <div>
            <Button size="sm" variant="ghost" onClick={() => setCustom((v) => !v)} aria-expanded={custom}>
              {custom ? 'Hide the terms' : 'Customize terms'}
            </Button>
            {custom && (
              <div className="mt-3">
                {action === 'restructure' ? <RestructureForm p={p} season={season} form={form} set={set} /> : <ContractForm action={action} form={form} set={set} />}
              </div>
            )}
          </div>
        )}

        {(custom || action === 'tag' || offerId == null) && <Preview preview={preview} season={season} />}
        {!custom && offerId != null && preview?.error && <p className="banner-error border rounded-md px-3 py-2 text-[14px]">{preview.error}.</p>}
      </div>
    </Modal>
  );
}

function OfferCard({ offer: o, action, p, season, preview, selected, recommended, onPick }) {
  const delta = preview && !preview.error ? preview.delta : null;
  let terms;
  if (action === 'resign' || action === 'extend') {
    terms = `${money(o.apy)} a year, ${money(o.apy * o.years)} ${action === 'extend' ? 'new money' : 'total'}${o.bonus ? `, ${money(o.bonus)} bonus` : ''}`;
  } else if (action === 'restructure') {
    terms = `${money(o.amount)} of salary converted`;
  } else if (action === 'release') {
    const r = releaseImpact(p, season, o.postJune1);
    terms = r.next ? `${money(r.now)} dead money now, ${money(r.next)} next year` : `${money(r.now)} dead money`;
  }
  const later = preview && !preview.error && action !== 'release' && action !== 'resign'
    ? preview.after.future[season + 1] - preview.before.future[season + 1] : 0;
  return (
    <button type="button" onClick={onPick} aria-pressed={selected} disabled={o.disabled}
      className={`text-left rounded-md border p-3 min-h-[44px] flex flex-col gap-1 transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${selected ? 'border-accent bg-accent/10' : 'border-border-subtle hover:border-border-focus'}`}>
      <span className="flex items-baseline justify-between gap-2">
        <span className="font-semibold text-[15px] text-text-primary">{o.title}</span>
        {recommended && <span className="text-[11px] font-semibold uppercase tracking-wide text-accent">Suggested</span>}
      </span>
      <span className="text-[13px] text-text-secondary">{terms}</span>
      {delta != null && (
        <span className={`text-[14px] font-semibold tabular ${delta > 0 ? 'text-good' : delta < 0 ? 'text-bad' : 'text-text-muted'}`}>
          {money(delta, { sign: true })} cap space in {season}
        </span>
      )}
      {later > 0 && <span className="text-[12px] text-text-muted tabular">{money(later, { sign: true })} on the {season + 1} cap</span>}
      {preview?.error && <span className="text-[12px] text-bad">{preview.error}</span>}
      <span className="text-[12px] text-text-muted">{o.note}</span>
    </button>
  );
}

function Field({ label, hint, children }) {
  return (
    <label className="grid gap-1 min-w-0">
      <span className="text-[13px] font-semibold text-text-primary">{label}</span>
      {children}
      {hint && <span className="text-[12px] text-text-muted">{hint}</span>}
    </label>
  );
}

function MoneyInput({ value, onChange, max }) {
  return (
    <span className="flex items-center gap-1.5">
      <span className="text-text-muted text-[14px]">$</span>
      <input className="field w-28" type="number" inputMode="decimal" step="0.1" min="0" max={max} value={value ?? ''} onChange={onChange} />
      <span className="text-text-muted text-[14px]">M</span>
    </span>
  );
}

function RestructureForm({ p, season, form, set }) {
  const { offers } = restructureOffers(p, season);
  const max = offers[0]?.amount || 0;
  return (
    <Field label="Salary to convert into a signing bonus" hint={`Up to ${money(max)}: base salary above the floor.`}>
      <MoneyInput value={form.amount} onChange={set('amount')} max={max / 1e6} />
    </Field>
  );
}

function ContractForm({ action, form, set }) {
  return (
    <div className="grid gap-4 sm:grid-cols-3">
      <Field label={action === 'extend' ? 'Years added' : 'Years'}>
        <select className="field" value={form.years ?? ''} onChange={set('years')}>
          {[1, 2, 3, 4, 5, 6].map((n) => <option key={n} value={n}>{n}</option>)}
        </select>
      </Field>
      <Field label={action === 'extend' ? 'New money per year' : 'Average per year'}>
        <MoneyInput value={form.apy} onChange={set('apy')} />
      </Field>
      <Field label="Signing bonus" hint="Prorated over up to five years">
        <MoneyInput value={form.bonus} onChange={set('bonus')} />
      </Field>
      {action === 'extend' && (
        <label className="flex items-center gap-2 text-[14px] text-text-primary sm:col-span-3">
          <input type="checkbox" checked={!!form.convert} onChange={set('convert')} />
          Also convert this season&apos;s salary above the floor into the bonus
        </label>
      )}
    </div>
  );
}

function TagInfo({ p, state }) {
  const g = tagGroup(p.pos);
  const figure = g ? state.tagEstimates[g] : null;
  const cost = tagCost(p, state.tagEstimates);
  return (
    <div className="grid gap-2 text-[14px] text-text-secondary">
      <p>
        A one-year, fully guaranteed deal at {money(cost)}: the larger of the {g || p.pos} tag ({figure ? money(figure) : 'no figure'}) and 120% of last season&apos;s cap number ({money(Math.round((p.capLast || 0) * 1.2))}).
      </p>
      <p className="text-[13px] text-text-muted">Tag figures are estimates from the five largest cap numbers at each position over the last five seasons. One tag per team.</p>
    </div>
  );
}

function Preview({ preview, season }) {
  if (!preview) return null;
  if (preview.error) return <p className="banner-error border rounded-md px-3 py-2 text-[14px]">{preview.error}.</p>;
  const { before, after, delta, player } = preview;
  const years = player ? Object.keys(player.cap).map(Number).filter((y) => y >= season).slice(0, 6) : [];
  return (
    <div className="border border-border-subtle rounded-md">
      <div className="grid grid-cols-3 divide-x divide-[color:var(--border-subtle)]">
        <Figure label="Cap space now" value={money(before.capSpace)} />
        <Figure label="After this move" value={money(after.capSpace)} tone={after.capSpace < 0 ? 'bad' : null} />
        <Figure label="Change" value={money(delta, { sign: true })} tone={delta > 0 ? 'good' : delta < 0 ? 'bad' : null} />
      </div>
      {years.length > 0 && (
        <div className="overflow-x-auto border-t border-border-subtle">
          <table className="data-table">
            <thead><tr><th>New cap numbers</th>{years.map((y) => <th key={y} className="num">{y}</th>)}</tr></thead>
            <tbody>
              <tr><td className="text-text-secondary">Cap number</td>{years.map((y) => <td key={y} className="num font-semibold">{money(player.cap[y].cap)}</td>)}</tr>
              <tr><td className="text-text-secondary">Bonus proration</td>{years.map((y) => <td key={y} className="num">{money((player.cap[y].bonus || 0) + (player.cap[y].option || 0))}</td>)}</tr>
            </tbody>
          </table>
        </div>
      )}
      {(after.dead !== before.dead || after.future[season + 1] !== before.future[season + 1]) && (
        <p className="px-3 py-2 text-[13px] text-text-muted border-t border-border-subtle">
          Dead money this season {money(after.dead)}. Committed for {season + 1}: {money(after.future[season + 1])}.
        </p>
      )}
    </div>
  );
}

function Figure({ label, value, tone }) {
  return (
    <div className="px-3 py-2.5 min-w-0">
      <div className="text-[12px] text-text-muted truncate">{label}</div>
      <div className={`figure text-[24px] mt-1 ${tone === 'good' ? 'text-good' : tone === 'bad' ? 'text-bad' : 'text-text-primary'}`}>{value}</div>
    </div>
  );
}
