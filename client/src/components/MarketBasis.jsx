import { useEffect, useState } from 'react';
import { money } from '../lib/cap.js';
import { api } from '../lib/api.js';

// Why a player asks what he asks: the real contracts his price comes from.
// Valuations are built on the server from nflverse data (OverTheCap
// contracts, PFR snap counts, player stats); see server/src/services/valuation.js.

const PROD_LABEL = {
  QB: 'EPA per play', RB: 'yards and EPA', WR: 'receiving EPA', TE: 'receiving EPA',
  ED: 'pass rush (pressures and sacks)', IDL: 'pass rush and run stops', LB: 'tackles and impact plays',
  CB: 'passes defended and interceptions', S: 'passes defended, interceptions and tackles',
};
const GROUP = {
  QB: 'QB', RB: 'RB', FB: 'RB', WR: 'WR', TE: 'TE', LT: 'OT', RT: 'OT', OT: 'OT', T: 'OT', LG: 'IOL', RG: 'IOL', C: 'IOL', G: 'IOL', IOL: 'IOL',
  IDL: 'IDL', DT: 'IDL', ED: 'ED', EDGE: 'ED', DE: 'ED', LB: 'LB', OLB: 'LB', ILB: 'LB', CB: 'CB', S: 'S', FS: 'S', SS: 'S',
};
const PLURAL = { QB: 'QBs', RB: 'RBs', WR: 'WRs', TE: 'TEs', ED: 'edge rushers', IDL: 'interior linemen', LB: 'linebackers', CB: 'corners', S: 'safeties' };
const pct = (v) => `${Math.round(v * 100)}%`;
const ordinal = (n) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th'}`;

export function MarketBasis({ player, meta: metaIn, ask = null }) {
  // The free-agent list carries asks only; the deals load per player.
  const [full, setFull] = useState(null);
  const needsFetch = !!player?.valuation && !player.valuation.comps && player.id != null;
  useEffect(() => {
    setFull(null);
    if (!needsFetch) return;
    let live = true;
    api.getValuation(player.id).then((r) => live && setFull(r)).catch(() => {});
    return () => { live = false; };
  }, [needsFetch, player?.id]);
  const v = full?.valuation || player?.valuation;
  const meta = metaIn || full?.meta;
  if (!v) {
    return (
      <p className="text-[12px] text-text-muted">
        No recent snaps or comparable contracts on record for him, so this ask is a rough estimate from his current pay and age.
      </p>
    );
  }
  const g = GROUP[String(player.pos || '').toUpperCase()];
  // The real ask can sit above his market: no player extends for less than
  // he's paid now.
  const shown = ask ?? v.apy;
  const aboveMarket = ask != null && ask > v.apy + 100_000;
  const [lo, hi] = v.range || [];
  const wide = lo > 0 && hi / lo > 2.2;
  const bt = meta?.backtest?.[0];
  // Seasons by name: the latest may still be in progress.
  const lastYear = meta?.window?.to;
  const lastSeason = lastYear ? meta?.snap_seasons?.[lastYear] : null;
  const soFar = lastSeason && lastSeason.games < 17;
  const yr = lastYear ?? 'last season';
  const priorLine = v.prior_share != null && lastYear ? `; ${lastYear - 1}: ${pct(v.prior_share)}${v.prior_games ? ` (${v.prior_games} games)` : ''}` : '';
  const snapLine = v.last_games
    ? `played ${pct(v.last_share)} of his team’s snaps in ${yr}${soFar ? ' so far' : ''} (${v.last_games}${soFar ? ` of ${lastSeason.games}` : ''} games)${priorLine}`
    : `hasn’t played in ${yr}${soFar ? ` (${lastSeason.games} games so far)` : ''}, so he’s priced mostly on ${lastYear ? lastYear - 1 : 'the season before'}${priorLine}`;
  const prodLine = v.prod != null && PROD_LABEL[g]
    ? `${ordinal(Math.max(1, Math.round(v.prod * 100)))} percentile among ${PLURAL[g] || 'players at his position'} in ${PROD_LABEL[g]}`
    : null;

  return (
    <details className="rounded-md border border-border-subtle bg-bg-deep/40 group">
      <summary className="cursor-pointer list-none px-3 py-2 flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-[13px]">
        <span className="font-semibold text-text-primary">Why he&apos;s asking {money(shown)}</span>
        <span className="text-text-secondary">
          {lo != null && hi != null ? `Comparable deals: ${money(lo)}–${money(hi)} a year at today’s cap` : 'From comparable deals'}
        </span>
        <span className="ml-auto text-accent text-[12px] group-open:hidden">Show the deals</span>
        <span className="ml-auto text-accent text-[12px] hidden group-open:inline">Hide</span>
      </summary>
      <div className="px-3 pb-3 grid gap-2.5 text-[13px]">
        <p className="text-text-secondary">
          <b className="text-text-primary">His profile:</b> age {v.age} next season · {snapLine}
          {prodLine ? ` · ${prodLine}` : ''}
          {v.prev_pct != null ? ` · last deal paid ${pct(v.prev_pct).replace('%', '')}% of the cap` : ' · coming off his rookie contract'}.
        </p>
        {!v.comps && <p className="text-text-muted">Loading the deals…</p>}
        <div className={v.comps ? 'overflow-x-auto' : 'hidden'}>
          <table className="data-table text-[13px]">
            <thead>
              <tr><th>Comparable deal</th><th className="num">Signed</th><th className="num">Deal</th><th className="num">At today&apos;s cap</th></tr>
            </thead>
            <tbody>
              {(v.comps || []).map((c) => (
                <tr key={`${c.name}-${c.year}`}>
                  <td>
                    <span className="block whitespace-nowrap text-text-primary">{c.name}</span>
                    <span className="block text-[11.5px] text-text-muted whitespace-nowrap">age {c.age}, {pct(c.role)} of snaps before</span>
                  </td>
                  <td className="num">{c.year}</td>
                  <td className="num whitespace-nowrap">{c.years} yr, {money(c.apy)}</td>
                  <td className="num">{money(c.now)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {aboveMarket && (
          <p className="text-text-secondary">
            <b className="text-text-primary">His market is about {money(v.apy)}</b>, but he&apos;s paid {money(player.apy)} a year now and won&apos;t sign for less, so he&apos;s asking {money(ask)}.
          </p>
        )}
        {wide && <p className="text-text-secondary"><b className="text-text-primary">Wide market.</b> Deals for players like him range a lot, so treat his ask as a midpoint.</p>}
        <p className="text-[12px] text-text-muted">
          {v.basis === 'model'
            ? 'For role players the ask comes from a model fit on every veteran deal since ' + (meta?.window?.from ?? 'recent years') + ' (age, snaps, production, previous pay, draft slot); these are his closest comparables.'
            : v.basis === 'depth'
              ? 'Players like him, mostly backups, signed near the league minimum, so his ask is the middle of those deals.'
              : `His ask is the middle of what his closest comparables signed for, as a share of the cap, priced at next season’s cap.`}
          {' '}Older deals are scaled to today&apos;s cap.
          {bt?.median_error != null && ` Tested on ${bt.year} signings using only earlier deals, the typical miss was ${bt.all_deals?.median_error != null ? `${pct(bt.all_deals.median_error)} across all deals and ` : ''}${pct(bt.median_error)} on deals over 1% of the cap.`}
          {' '}Sources: OverTheCap contracts, Pro Football Reference snap counts and nflverse stats.
        </p>
      </div>
    </details>
  );
}
