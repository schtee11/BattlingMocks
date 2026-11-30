import { TeamLogo } from './ui/TeamLogo.jsx';
import { formatPickLabelCompact } from '../lib/futurePicks.js';

// Trade offers panel — shown beside the user's on-the-clock UI in team_mock.
// Renders one card per bot-team offer. Cards persist until dismissed (no
// auto-expiry) so the user always has a moment to consider, even if they
// move around in the picks UI.
//
// Card framing is from the USER's perspective: "they send X, you send Y".
// That mirrors how a real GM thinks when a phone rings — "what am I getting,
// what am I giving up?" — rather than the modal's neutral arbiter framing.
//
// Each offer carries an `id` (botTeam-userPick-botPick) so the parent can
// track per-card dismissal without losing the overall offer set when it
// recomputes (e.g. the user picks something else and on-clock advances).
//
// `collapsed` + `onToggleCollapsed` hide the offer cards behind a slim bar
// so the user can keep scanning the prospect list without the panel
// dominating vertical space. When no collapse handler is passed, the
// panel always renders expanded (back-compat with any external caller).
export function TradeOffersPanel({
  offers,
  onAccept,
  onDismiss,
  onDismissAll,
  onCounter,
  collapsed = false,
  onToggleCollapsed,
}) {
  if (!offers || offers.length === 0) return null;

  const label = `Incoming Trade ${offers.length > 1 ? 'Offers' : 'Offer'}`;
  const countTag = (
    <span className="font-mono text-xs text-text-muted">×{offers.length}</span>
  );
  const phoneIcon = (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      className="text-gold animate-pulse"
      aria-hidden="true"
    >
      <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z" />
    </svg>
  );

  if (collapsed && onToggleCollapsed) {
    // The best call on one line, so the board stays in view.
    const best = [...offers].sort((a, b) => b.summary.surplusPct - a.summary.surplusPct)[0];
    return (
      <button
        type="button"
        onClick={onToggleCollapsed}
        className="w-full flex items-center gap-2 rounded-xl border border-gold/40 bg-gradient-to-br from-bg-surface/90 to-bg-deep px-3 py-2 hover:border-gold/70 transition"
        title="Expand trade offers"
      >
        {phoneIcon}
        <span className="font-display text-xs font-bold text-gold">
          {label}
        </span>
        {countTag}
        <span className="flex-1 min-w-0 truncate text-left text-xs text-text-secondary">
          Best: <b className="text-text-primary">{best.botTeam}</b> offers {best.theirPicks.map(formatPickLabelCompact).join(' · ')} for {best.yourPicks.map(formatPickLabelCompact).join(' · ')}
          <span className={best.summary.surplusPct >= 0 ? 'text-good' : 'text-bad'}> ({best.summary.surplusPct >= 0 ? '+' : ''}{best.summary.surplusPct}%)</span>
        </span>
        <span className="text-xs font-semibold text-gold shrink-0">See offers</span>
        <svg width="12" height="12" viewBox="0 0 20 20" fill="currentColor" className="text-text-muted" aria-hidden="true">
          <path fillRule="evenodd" d="M5.23 7.21a.75.75 0 011.06.02L10 11.06l3.71-3.83a.75.75 0 111.08 1.04l-4.25 4.39a.75.75 0 01-1.08 0L5.21 8.27a.75.75 0 01.02-1.06z" clipRule="evenodd" />
        </svg>
      </button>
    );
  }

  return (
    <div className="rounded-xl border border-gold/40 bg-gradient-to-br from-bg-surface/90 to-bg-deep p-3 sm:p-4 space-y-3">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          {phoneIcon}
          <span className="font-display text-xs font-bold text-gold">
            {label}
          </span>
          {countTag}
        </div>
        <div className="flex items-center gap-1">
          {offers.length > 1 && (
            <button
              onClick={onDismissAll}
              className="font-display text-xs text-text-muted hover:text-text-secondary transition px-2 py-1"
              title="Dismiss all offers and pick a player instead"
            >
              Dismiss all
            </button>
          )}
          {onToggleCollapsed && (
            <button
              onClick={onToggleCollapsed}
              className="p-1 text-text-muted hover:text-text-secondary transition"
              title="Collapse panel"
              aria-label="Collapse trade offers"
            >
              <svg width="12" height="12" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
                <path fillRule="evenodd" d="M14.77 12.79a.75.75 0 01-1.06-.02L10 8.94l-3.71 3.83a.75.75 0 11-1.08-1.04l4.25-4.39a.75.75 0 011.08 0l4.25 4.39a.75.75 0 01-.02 1.06z" clipRule="evenodd" />
              </svg>
            </button>
          )}
        </div>
      </div>
      <div className="space-y-2">
        {offers.map((o) => (
          <OfferCard
            key={o.id}
            offer={o}
            onAccept={onAccept}
            onDismiss={onDismiss}
            onCounter={onCounter}
          />
        ))}
      </div>
    </div>
  );
}

function OfferCard({ offer, onAccept, onDismiss, onCounter }) {
  const { botTeam, theirPicks, yourPicks, summary } = offer;
  // Surplus shading — within ±2% feels "even", positive = good for user.
  const surplusColor =
    summary.surplusPct >= 4 ? '#22c55e'
    : summary.surplusPct >= 0 ? '#eab308'
    : '#f97316';
  const surplusLabel =
    summary.surplusPct >= 4 ? 'Slight overpay (good for you)'
    : summary.surplusPct >= 0 ? 'Fair'
    : 'Slight discount (good for them)';

  return (
    <div className="rounded-lg border border-border-subtle bg-bg-deep/70 p-3 space-y-2.5 transition hover:border-gold/40">
      <div className="flex items-center gap-2">
        <TeamLogo abbr={botTeam} size="sm" />
        <div className="flex-1 min-w-0">
          <div className="font-display text-xs font-bold text-text-primary">
            {botTeam} wants to move up
          </div>
          <div className="text-xs text-text-muted truncate">{surplusLabel}</div>
        </div>
        <div
          className="font-mono text-xs font-semibold"
          style={{ color: surplusColor }}
          title="User-side surplus vs strict fair value"
        >
          {summary.surplusPct >= 0 ? '+' : ''}{summary.surplusPct}%
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <div className="rounded-md border border-accent/30 bg-accent/[0.06] p-2">
          <div className="font-display text-xs font-semibold text-accent mb-1">
            You Get
          </div>
          <div className="font-mono text-xs text-text-primary leading-tight">
            {theirPicks.map(formatPickLabelCompact).join(' · ')}
          </div>
          <div className="text-xs text-text-muted mt-1">val {summary.theirValue}</div>
        </div>
        <div className="rounded-md border border-border-subtle bg-bg-surface/40 p-2">
          <div className="font-display text-xs font-semibold text-text-muted mb-1">
            You Send
          </div>
          <div className="font-mono text-xs text-text-primary leading-tight">
            {yourPicks.map(formatPickLabelCompact).join(' · ')}
          </div>
          <div className="text-xs text-text-muted mt-1">val {summary.yourValue}</div>
        </div>
      </div>

      <div className="flex gap-2">
        <button
          onClick={() => onDismiss(offer.id)}
          className="font-display font-semibold text-xs text-text-secondary rounded-md px-3 py-1.5 border border-border-subtle hover:border-border-focus transition"
        >
          Reject
        </button>
        {onCounter && (
          <button
            onClick={() => onCounter(offer)}
            title="Adjust the terms and send back a counter-offer"
            className="font-display font-semibold text-xs text-gold rounded-md px-3 py-1.5 border border-gold/40 hover:border-gold hover:bg-gold/[0.06] transition"
          >
            Counter
          </button>
        )}
        <button
          onClick={() => onAccept(offer)}
          className="flex-1 font-display font-bold text-xs text-bg-deep rounded-md px-3 py-1.5 transition hover:brightness-110"
          style={{ background: 'var(--gradient-accent)' }}
        >
          Accept Trade
        </button>
      </div>
    </div>
  );
}
