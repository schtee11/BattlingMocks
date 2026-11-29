import { useCallback, useMemo, useState } from 'react';
import { Panel } from './ui/Card.jsx';
import { Button } from './ui/Button.jsx';
import { PositionBadge } from './ui/Badge.jsx';
import { Skeleton } from './ui/Skeleton.jsx';
import { ConfirmModal } from './ui/ConfirmModal.jsx';
import { MoveDialog } from './MoveDialog.jsx';
import { capPos, lastContractYear, money, pct, sortContracts, spendByPosition } from '../lib/cap.js';
import { playerKey } from '../lib/offseason.js';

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

export function CapTab({ cap, error, off }) {
  const [sort, setSort] = useState({ key: 'cap', dir: 'desc' });
  const [target, setTarget] = useState(null);
  const [showAllFA, setShowAllFA] = useState(false);
  const closeDialog = useCallback(() => setTarget(null), []);

  const state = off?.result?.state;
  const totals = off?.result?.totals;
  const season = cap?.season;
  const rows = useMemo(() => (state ? sortContracts(state.players, season, sort.key, sort.dir) : []), [state, season, sort]);
  const spend = useMemo(() => (state ? spendByPosition(state.players, season) : []), [state, season]);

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
  const confirm = (move) => { off.addMove(move); setTarget(null); };
  const fas = showAllFA ? state.pending : state.pending.slice(0, 15);
  const estimated = state.players.filter((p) => p.est).length;

  return (
    <>
      <OffseasonBar off={off} />
      <div className="max-w-[1680px] mx-auto px-4 sm:px-6 mt-4 grid gap-5 xl:grid-cols-[minmax(0,1.6fr)_minmax(340px,1fr)]">
        <Panel title={`${season} contracts`} meta={`${totals.underContract} players, ${sort.key === 'cap' && sort.dir === 'desc' ? 'largest cap number first' : 'sorted'}`}>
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
                    <tr key={playerKey(p)}>
                      <td className="max-w-0 w-full">
                        <span className="flex items-center gap-2 min-w-0">
                          <PositionBadge position={capPos(p.pos)} />
                          <span className="font-semibold truncate">{p.name}</span>
                          {p.moves?.length > 0 && <span className="hidden sm:inline text-xs font-semibold text-accent whitespace-nowrap">{p.moves.join(', ')}</span>}
                          {p.est && <span className="text-xs text-text-muted whitespace-nowrap" title="No year-by-year breakdown yet; cap number is the contract's average per year">estimate</span>}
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
                {next.map((y) => (
                  <tr key={y}><td className="text-text-secondary">Already committed for {y}</td><td className="num text-text-secondary">{money(totals.future[y])}</td></tr>
                ))}
              </tbody>
            </table>
            {cap.cap_note && <p className="px-4 py-3 text-[13px] text-text-muted border-t border-border-subtle">{cap.cap_note}</p>}
          </Panel>

          <Panel title="Pending free agents" meta={`Contracts ending after the ${season - 1} season`}>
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
      <MoveDialog target={target} state={state} onClose={closeDialog} onConfirm={confirm} />
    </>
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

// The move log, newest last, with each move's effect on this season's space.
function MovesPanel({ off, season }) {
  const ledger = off.result?.ledger || [];
  const net = ledger.reduce((a, l) => a + l.delta, 0);
  return (
    <Panel title="Moves" meta={ledger.length ? `${money(net, { sign: true })} of ${season} cap space` : null}>
      {ledger.length === 0 ? (
        <p className="p-4 text-[14px] text-text-muted max-w-[52ch]">
          No moves yet. Open Moves on any contract to release, restructure or extend it, or Re-sign on a pending free agent.
        </p>
      ) : (
        <ol className="divide-y divide-[color:var(--border-subtle)]">
          {ledger.map((l, i) => (
            <li key={`${i}-${l.move.at || ''}`} className="flex items-center gap-3 px-4 py-2 min-h-[44px]">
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
              <Button size="xs" variant="ghost" onClick={() => off.removeMove(i)} aria-label={`Undo: ${l.label}`}>Undo</Button>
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
