import { useEffect, useMemo, useState } from 'react';
import { Modal } from './ui/Modal.jsx';
import { Button } from './ui/Button.jsx';
import { PositionBadge } from './ui/Badge.jsx';
import { capPos, money } from '../lib/cap.js';
import {
  POST_JUNE1_LIMIT, SALARY_FLOOR, playerKey, previewMove, releaseImpact, restructureRoom, tagCost, tagGroup,
} from '../lib/offseason.js';

// One dialog for every move on a player. Under contract: release,
// restructure, extend. Pending free agent: re-sign or franchise tag. The
// preview replays the move on the current state, so its numbers are exactly
// what the ledger will show.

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

const toM = (v) => (v == null ? '' : String(Math.round(v / 1e5) / 10));
const fromM = (s) => Math.round(parseFloat(s || '0') * 1e6) || 0;

export function MoveDialog({ target, state, onClose, onConfirm }) {
  const open = !!target;
  const isFA = target?.kind === 'fa';
  const p = target?.player;
  const season = state?.season;
  const actions = isFA ? FA_ACTIONS : PLAYER_ACTIONS;
  const [chosen, setAction] = useState(actions[0].id);
  const [form, setForm] = useState({});
  // The previous player's choice can linger for one render; never apply a
  // contract move to a free agent or the reverse.
  const action = actions.some((a) => a.id === chosen) ? chosen : actions[0].id;

  // Reset the form for each player.
  useEffect(() => {
    if (!p) return;
    const initial = target.action || (isFA ? 'resign' : 'release');
    setAction(initial);
    const room = isFA ? null : restructureRoom(p, season);
    setForm({
      postJune1: false,
      amount: toM(room?.max || 0),
      years: isFA ? '3' : '2',
      apy: toM(Math.max(p.apy || 0, SALARY_FLOOR)),
      bonus: toM(Math.round((p.apy || 0) * 0.6)),
      convert: true,
    });
  }, [p, isFA, season, target]);

  const move = useMemo(() => {
    if (!p) return null;
    const player = playerKey(p);
    switch (action) {
      case 'release': return { type: 'release', player, postJune1: !!form.postJune1 };
      case 'restructure': return { type: 'restructure', player, amount: fromM(form.amount) };
      case 'extend': return { type: 'extend', player, years: parseInt(form.years, 10) || 0, apy: fromM(form.apy), bonus: fromM(form.bonus), convert: !!form.convert };
      case 'resign': return { type: 'resign', player, years: parseInt(form.years, 10) || 0, apy: fromM(form.apy), bonus: fromM(form.bonus) };
      case 'tag': return { type: 'tag', player };
      default: return null;
    }
  }, [p, action, form]);

  const preview = useMemo(() => (state && move ? previewMove(state, move) : null), [state, move]);
  if (!open || !state) return null;

  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));
  const cur = p.cap?.[season];

  return (
    <Modal open={open} onClose={onClose} size="xl" title={
      <span className="flex items-center gap-2"><PositionBadge position={capPos(p.pos)} />{p.name}</span>
    } footer={<>
      <Button variant="ghost" onClick={onClose}>Cancel</Button>
      <Button variant={action === 'release' ? 'danger' : 'primary'} disabled={!!preview?.error} onClick={() => onConfirm(move)}>{CONFIRM[action]}</Button>
    </>}>
      <p className="text-[14px] text-text-secondary -mt-1">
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
        {action === 'release' && <ReleaseForm p={p} season={season} state={state} form={form} set={set} />}
        {action === 'restructure' && <RestructureForm p={p} season={season} form={form} set={set} />}
        {(action === 'extend' || action === 'resign') && <ContractForm action={action} form={form} set={set} />}
        {action === 'tag' && <TagInfo p={p} state={state} />}
        <Preview preview={preview} season={season} />
      </div>
    </Modal>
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

function ReleaseForm({ p, season, state, form, set }) {
  const pre = releaseImpact(p, season, false);
  const post = releaseImpact(p, season, true);
  const left = POST_JUNE1_LIMIT - state.postJune1Used;
  return (
    <div className="grid gap-3">
      <table className="data-table">
        <thead><tr><th>Designation</th><th className="num">Dead money {season}</th><th className="num">Dead money {season + 1}</th></tr></thead>
        <tbody>
          <tr><td>Before June 1</td><td className="num">{money(pre.now)}</td><td className="num">{money(pre.next)}</td></tr>
          <tr><td>After June 1</td><td className="num">{money(post.now)}</td><td className="num">{money(post.next)}</td></tr>
        </tbody>
      </table>
      <label className="flex items-center gap-2 text-[14px] text-text-primary">
        <input type="checkbox" checked={!!form.postJune1} onChange={set('postJune1')} disabled={left <= 0 && !form.postJune1} />
        Designate as a post-June 1 release
        <span className="text-text-muted text-[13px]">({left > 0 ? `${left} of ${POST_JUNE1_LIMIT} left` : 'none left'})</span>
      </label>
      {pre.estimate && <p className="text-[13px] text-text-muted">Estimated from the contract&apos;s total guarantee, spread evenly over its years.</p>}
    </div>
  );
}

function RestructureForm({ p, season, form, set }) {
  const room = restructureRoom(p, season);
  if (!room.max) return <p className="text-[14px] text-text-secondary">{room.reason}.</p>;
  return (
    <Field label="Salary to convert into a signing bonus" hint={`Up to ${money(room.max)}: base salary above the ${money(SALARY_FLOOR)} floor. Spread over ${room.years} years, ${season} to ${season + room.years - 1}.`}>
      <MoneyInput value={form.amount} onChange={set('amount')} max={room.max / 1e6} />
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
