import { useMemo, useState } from 'react';
import { Panel } from './ui/Card.jsx';
import { PositionBadge } from './ui/Badge.jsx';
import { Skeleton } from './ui/Skeleton.jsx';
import { capPos, lastContractYear, money, pct, sortContracts, spendByPosition } from '../lib/cap.js';

// Masthead figures for the cap view.
export function capFigures(cap) {
  if (!cap) return [];
  const s = cap.season;
  return [
    { label: cap.cap_space < 0 ? `Over the ${s} cap, projected` : `${s} cap space, projected`, value: money(Math.abs(cap.cap_space)) },
    { label: 'Committed, top 51', value: money(cap.committed_top51) },
    { label: 'Under contract', value: cap.under_contract },
    { label: 'Pending free agents', value: cap.pending_free_agents.length },
  ];
}

const COLUMNS = [
  { key: 'name', label: 'Player', align: 'left' },
  { key: 'cap', label: 'Cap number', num: true },
  { key: 'share', label: 'Share of cap', num: true, sortKey: 'cap', hide: 'hidden md:table-cell' },
  { key: 'gtd', label: 'Guaranteed', num: true, hide: 'hidden lg:table-cell' },
  { key: 'apy', label: 'Average per year', num: true, hide: 'hidden lg:table-cell' },
  { key: 'through', label: 'Signed through', num: true, hide: 'hidden sm:table-cell' },
];

export function CapTab({ cap, error }) {
  const [sort, setSort] = useState({ key: 'cap', dir: 'desc' });
  const season = cap?.season;
  const rows = useMemo(() => (cap ? sortContracts(cap.players, season, sort.key, sort.dir) : []), [cap, season, sort]);
  const spend = useMemo(() => (cap ? spendByPosition(cap.players, season) : []), [cap, season]);

  if (error) {
    return (
      <div className="max-w-[1680px] mx-auto px-4 sm:px-6 mt-6">
        <Panel title="Roster and cap">
          <p className="p-4 text-[14px] text-text-secondary">Contract data didn&apos;t load: {error}. Reload the page to try again.</p>
        </Panel>
      </div>
    );
  }
  if (!cap) {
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

  return (
    <div className="max-w-[1680px] mx-auto px-4 sm:px-6 mt-6 grid gap-5 xl:grid-cols-[minmax(0,1.6fr)_minmax(340px,1fr)]">
      <Panel title={`${season} contracts`} meta={`${cap.under_contract} players, largest cap number first`}>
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
              </tr>
            </thead>
            <tbody>
              {rows.map((p) => {
                const y = p.cap[season] || {};
                const through = lastContractYear(p);
                return (
                  <tr key={`${p.id}-${p.name}`}>
                    <td>
                      <span className="flex items-center gap-2 min-w-0">
                        <PositionBadge position={capPos(p.pos)} />
                        <span className="font-semibold truncate">{p.name}</span>
                        {p.est && <span className="text-xs text-text-muted whitespace-nowrap" title="No year-by-year breakdown yet; cap number is the contract's average per year">estimate</span>}
                      </span>
                    </td>
                    <td className="num font-semibold">{money(y.cap)}</td>
                    <td className="num text-text-secondary hidden md:table-cell">{pct(y.cap, cap.cap_limit)}</td>
                    <td className="num text-text-secondary hidden lg:table-cell">{p.est ? '—' : money(y.gtd)}</td>
                    <td className="num text-text-secondary hidden lg:table-cell">{money(p.apy)}</td>
                    <td className="num hidden sm:table-cell">{through}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="px-4 py-3 text-[13px] text-text-muted border-t border-border-subtle max-w-[90ch]">
          Active contracts only. Dead money from released players and January futures signings aren&apos;t included yet, so real cap space will be somewhat lower.
          {cap.estimated_count > 0 && ` ${cap.estimated_count} recent contract${cap.estimated_count === 1 ? ' has' : 's have'} no yearly breakdown yet; their cap number is the average per year.`}
        </p>
      </Panel>

      <div className="grid gap-5 content-start min-w-0">
        <Panel title="Cap outlook" meta={cap.cap_limit_source === 'admin' ? 'Projection' : 'OverTheCap projection'}>
          <table className="data-table">
            <tbody>
              <tr><td>{limitLabel}</td><td className="num font-semibold">{money(cap.cap_limit)}</td></tr>
              <tr><td>Committed to the top 51 contracts</td><td className="num">{money(cap.committed_top51)}</td></tr>
              <tr>
                <td className="font-semibold">Cap space</td>
                <td className={`num font-semibold ${cap.cap_space < 0 ? 'text-bad' : 'text-good'}`}>
                  {cap.cap_space < 0 ? `${money(-cap.cap_space)} over` : money(cap.cap_space)}
                </td>
              </tr>
              {next.map((y) => (
                <tr key={y}><td className="text-text-secondary">Already committed for {y}</td><td className="num text-text-secondary">{money(cap.future_committed[y])}</td></tr>
              ))}
            </tbody>
          </table>
          {cap.cap_note && <p className="px-4 py-3 text-[13px] text-text-muted border-t border-border-subtle">{cap.cap_note}</p>}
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

        <Panel title="Pending free agents" meta={`Contracts ending after the ${season - 1} season`}>
          {cap.pending_free_agents.length === 0 ? (
            <p className="p-4 text-[14px] text-text-muted">No contracts expire this offseason.</p>
          ) : (
            <table className="data-table">
              <thead><tr><th>Player</th><th className="num">{season - 1} cap number</th><th className="num hidden sm:table-cell">Average per year</th></tr></thead>
              <tbody>
                {cap.pending_free_agents.slice(0, 15).map((p) => (
                  <tr key={`${p.id}-${p.name}`}>
                    <td><span className="flex items-center gap-2 min-w-0"><PositionBadge position={capPos(p.pos)} /><span className="font-semibold truncate">{p.name}</span></span></td>
                    <td className="num">{money(p.capLast)}</td>
                    <td className="num text-text-secondary hidden sm:table-cell">{money(p.apy)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {cap.pending_free_agents.length > 15 && (
            <p className="px-4 py-3 text-[13px] text-text-muted border-t border-border-subtle">The 15 highest paid of {cap.pending_free_agents.length} are shown.</p>
          )}
        </Panel>

        <p className="text-[13px] text-text-muted px-1">
          Contracts from <a className="underline hover:text-text-primary" href="https://overthecap.com" target="_blank" rel="noreferrer">OverTheCap</a> via the nflverse dataset{fetched ? `, updated ${fetched}` : ''}. The {season} cap isn&apos;t set until about February; until then every cap figure here is a projection.
        </p>
      </div>
    </div>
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
