import { useEffect, useMemo, useState } from 'react';
import { Modal } from './ui/Modal.jsx';
import { Button } from './ui/Button.jsx';
import { PositionBadge } from './ui/Badge.jsx';
import { api } from '../lib/api.js';
import { capPos, money } from '../lib/cap.js';
import { TEAM_IDS, teamName } from '../lib/teams.js';
import { viaOf } from '../lib/draftCapital.js';
import { effectivePicks, partnerState, pickHolder, playerKey, previewMove } from '../lib/offseason.js';
import { decideTrade, evaluateTrade, interestLabel, playerValue } from '../lib/tradeValue.js';

// Build a trade with one CPU team: tick players and picks on each side and
// the panel shows both values in draft-chart points, how likely they are to
// say yes, and what it does to each team's cap. The answer is fixed by the
// offer, so proposing the same deal twice gets the same reply, and a team
// that would take a deal takes any better one. The partner's side reflects
// earlier trades with it: players and picks change hands only once.

const ROUND = ['', '1st', '2nd', '3rd', '4th', '5th', '6th', '7th'];
const empty = () => ({ players: new Set(), picks: new Set() });

export function TradeDialog({ open, onClose, state, order, ourPicks, onTrade, initialPartner = '', seed = 'unsaved' }) {
  const [partner, setPartner] = useState(initialPartner);
  const [partnerCap, setPartnerCap] = useState({ team: null, data: null, error: null });
  const [send, setSend] = useState(empty);
  const [get, setGet] = useState(empty);
  const [answer, setAnswer] = useState(null); // { ok, text }
  const season = state?.season;
  const tags = state?.tagEstimates;

  useEffect(() => { if (open) { setSend(empty()); setGet(empty()); setAnswer(null); } }, [open]);
  useEffect(() => {
    setGet(empty());
    setAnswer(null);
    if (!partner) return undefined;
    let live = true;
    setPartnerCap({ team: partner, data: null, error: null });
    api.getTeamCap(partner)
      .then((d) => live && setPartnerCap({ team: partner, data: d, error: null }))
      .catch((e) => live && setPartnerCap({ team: partner, data: null, error: e.message || 'didn’t load' }));
    return () => { live = false; };
  }, [partner]);

  const ourPlayers = useMemo(() => (state ? [...state.players].sort((a, b) => (b.cap[season]?.cap || 0) - (a.cap[season]?.cap || 0)) : []), [state, season]);
  const ourPickList = useMemo(() => (state && !state.drafted ? effectivePicks(ourPicks, state) : []), [state, ourPicks]);
  const theirCap = partnerCap.team === partner ? partnerCap.data : null;
  const theirPlayers = useMemo(() => {
    if (!theirCap || !state) return [];
    const mine = new Set(state.players.map(playerKey));
    return partnerState(theirCap, state).players.filter((p) => !mine.has(playerKey(p)));
  }, [theirCap, state]);
  const theirPickList = useMemo(() => {
    if (!partner || !state || state.drafted) return [];
    return (order || [])
      .filter((r) => pickHolder(r, state) === partner)
      .map((r) => ({ pick_number: r.pick_number, round: r.round ?? 1, via: r.team !== partner ? r.team : viaOf(r.team_name) }))
      .sort((a, b) => a.pick_number - b.pick_number);
  }, [partner, state, order]);

  const move = useMemo(() => {
    if (!partner) return null;
    const pk = (list, set) => list.filter((p) => set.has(p.pick_number)).map((p) => ({ pick: p.pick_number, round: p.round }));
    return {
      type: 'trade',
      partner,
      send: { players: ourPlayers.filter((p) => send.players.has(playerKey(p))).map(playerKey), picks: pk(ourPickList, send.picks) },
      receive: { players: theirPlayers.filter((p) => get.players.has(playerKey(p))), picks: pk(theirPickList, get.picks) },
    };
  }, [partner, send, get, ourPlayers, ourPickList, theirPlayers, theirPickList]);

  const sentPlayers = useMemo(() => ourPlayers.filter((p) => send.players.has(playerKey(p))), [ourPlayers, send]);
  const empty_ = !move || (!move.send.players.length && !move.send.picks.length && !move.receive.players.length && !move.receive.picks.length);
  const preview = useMemo(() => (state && move && !empty_ ? previewMove(state, move) : null), [state, move, empty_]);
  const verdict = useMemo(() => (state && move && !empty_ ? evaluateTrade({ state, move, sentPlayers, partnerCap: theirCap }) : null), [state, move, empty_, sentPlayers, theirCap]);

  if (!open || !state) return null;

  const toggle = (setter, kind, id) => {
    setAnswer(null);
    setter((s) => {
      const next = { players: new Set(s.players), picks: new Set(s.picks) };
      if (next[kind].has(id)) next[kind].delete(id); else next[kind].add(id);
      return next;
    });
  };
  const propose = () => {
    if (!verdict || preview?.error) return;
    const d = decideTrade({ seed, team: state.team, move, verdict });
    if (d.ok) { onTrade(move); return; }
    setAnswer({ ok: false, text: d.reason || `The ${teamName(partner)} said no. They'd want about ${d.short.toLocaleString()} more points of value: add to your side or ask for less.` });
  };
  const pct = verdict ? Math.round(verdict.probability * 100) : 0;

  return (
    <Modal open={open} onClose={onClose} size="2xl" title="Make a trade" footer={<>
      <Button variant="ghost" onClick={onClose}>Cancel</Button>
      <Button onClick={propose} disabled={empty_ || !!preview?.error || !!verdict?.blocked || !theirCap}>Propose trade</Button>
    </>}>
      <div className="grid gap-4 text-text-primary">
        <label className="flex flex-wrap items-center gap-2">
          <span className="text-[14px] font-semibold">Trade with</span>
          <select className="field w-full sm:w-[280px]" value={partner} onChange={(e) => setPartner(e.target.value)}>
            <option value="">Choose a team</option>
            {TEAM_IDS.filter((t) => t !== state.team).sort((a, b) => teamName(a).localeCompare(teamName(b))).map((t) => <option key={t} value={t}>{teamName(t)}</option>)}
          </select>
        </label>

        {partner && (
          <div className="grid gap-4 md:grid-cols-2">
            <Side title="You send" players={ourPlayers} picks={ourPickList} chosen={send} season={season} tags={tags}
              onPlayer={(id) => toggle(setSend, 'players', id)} onPick={(n) => toggle(setSend, 'picks', n)} drafted={!!state.drafted} />
            {partnerCap.error ? (
              <p className="text-[14px] text-bad">The {teamName(partner)} contracts didn&apos;t load: {partnerCap.error}.</p>
            ) : !theirCap ? (
              <p className="text-[14px] text-text-muted">Loading the {teamName(partner)} roster…</p>
            ) : (
              <Side title={`You get from the ${TEAMS_SHORT(partner)}`} players={theirPlayers} picks={theirPickList} chosen={get} season={season} tags={tags}
                onPlayer={(id) => toggle(setGet, 'players', id)} onPick={(n) => toggle(setGet, 'picks', n)} drafted={!!state.drafted} />
            )}
          </div>
        )}

        {verdict && (
          <div className="border border-border-subtle rounded-md p-3 grid gap-3" aria-live="polite">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <span className="text-[15px] font-semibold">{verdict.reason || interestLabel(verdict.probability)}</span>
              <span className="text-[13px] text-text-secondary tabular">You send {verdict.give.toLocaleString()} points, get {verdict.get.toLocaleString()}</span>
            </div>
            <div className="h-2 rounded-full bg-bg-elevated overflow-hidden" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label="Chance they accept">
              <div className={`h-full ${pct >= 65 ? 'bg-good' : pct >= 35 ? 'bg-accent' : 'bg-bad'}`} style={{ width: `${Math.max(pct, 2)}%` }} />
            </div>
            <div className="grid gap-1 sm:grid-cols-2 text-[13px] text-text-secondary tabular">
              {preview && !preview.error && (
                <span>Your {season} cap space: {money(preview.before.capSpace)} → <b className={preview.after.capSpace < 0 ? 'text-bad' : 'text-text-primary'}>{money(preview.after.capSpace)}</b>{preview.after.dead > preview.before.dead ? ` (includes ${money(preview.after.dead - preview.before.dead)} dead money)` : ''}</span>
              )}
              {verdict.space && <span>Their cap space: {spaceText(verdict.space.before)} → {spaceText(verdict.space.after)}</span>}
            </div>
            {preview?.error && <p className="text-[13px] text-bad">{preview.error}.</p>}
            {verdict.blocked && <p className="text-[13px] text-bad">Both teams have to be under the cap after a trade. Take salary back from them, or send less.</p>}
            {answer && <p className="banner-error border rounded-md px-3 py-2 text-[14px]" role="status">{answer.text}</p>}
          </div>
        )}
        <p className="text-[12px] text-text-muted">
          Values are in draft-chart points (the first pick is 1,000). A player&apos;s value comes from his pay against the top of his position, his age and his years left. A player you trade away leaves his remaining signing bonus on your cap as dead money.
        </p>
      </div>
    </Modal>
  );
}

const spaceText = (v) => (v < 0 ? `${money(-v)} over` : money(v));
const TEAMS_SHORT = (t) => teamName(t).split(' ').slice(-1)[0];

function Side({ title, players, picks, chosen, season, tags, onPlayer, onPick, drafted }) {
  const [q, setQ] = useState('');
  const shown = q ? players.filter((p) => p.name.toLowerCase().includes(q.toLowerCase()) || String(p.pos).toLowerCase() === q.toLowerCase()) : players;
  const count = chosen.players.size + chosen.picks.size;
  return (
    <section className="min-w-0 grid gap-2 content-start">
      <h4 className="text-[14px] font-bold flex items-center justify-between gap-2">
        <span>{title}</span>
        {count > 0 && <span className="text-[12px] font-semibold text-accent">{count} selected</span>}
      </h4>
      <input className="field" type="search" placeholder="Find a player or position" aria-label={`${title}: find a player`} value={q} onChange={(e) => setQ(e.target.value)} />
      <ul className="border border-border-subtle rounded-md max-h-[260px] overflow-y-auto divide-y divide-[color:var(--border-subtle)]">
        {shown.map((p) => {
          const id = playerKey(p);
          return (
            <li key={id}>
              <label className={`flex items-center gap-2 px-3 min-h-[44px] cursor-pointer ${chosen.players.has(id) ? 'bg-accent/10' : 'hover:bg-bg-elevated'}`}>
                <input type="checkbox" checked={chosen.players.has(id)} onChange={() => onPlayer(id)} />
                <PositionBadge position={capPos(p.pos)} />
                <span className="flex-1 min-w-0 truncate text-[14px] font-semibold">{p.name}</span>
                <span className="text-[12px] text-text-muted tabular whitespace-nowrap">{money(p.cap[season]?.cap)}</span>
                <span className="text-[12px] text-text-secondary tabular w-12 text-right">{playerValue(p, season, tags)}</span>
              </label>
            </li>
          );
        })}
        {shown.length === 0 && <li className="px-3 py-3 text-[13px] text-text-muted">No players match.</li>}
      </ul>
      {drafted ? (
        <p className="text-[12px] text-text-muted">The draft is done, so this year&apos;s picks are off the table.</p>
      ) : picks.length > 0 && (
        <div className="flex flex-wrap gap-1.5" role="group" aria-label={`${title}: draft picks`}>
          {picks.map((p) => (
            <button key={p.pick_number} type="button" aria-pressed={chosen.picks.has(p.pick_number)} onClick={() => onPick(p.pick_number)}
              className={`min-h-[36px] px-2.5 rounded-md border text-[13px] tabular ${chosen.picks.has(p.pick_number) ? 'border-accent bg-accent/15 text-text-primary font-semibold' : 'border-border-subtle text-text-secondary hover:border-border-focus'}`}>
              {ROUND[p.round] || p.round} · #{p.pick_number}{p.via ? ` (${p.via})` : ''}
            </button>
          ))}
        </div>
      )}
    </section>
  );
}
