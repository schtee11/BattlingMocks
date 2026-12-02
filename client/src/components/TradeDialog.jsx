import { useEffect, useMemo, useState } from 'react';
import { Modal } from './ui/Modal.jsx';
import { Button } from './ui/Button.jsx';
import { PositionBadge } from './ui/Badge.jsx';
import { api } from '../lib/api.js';
import { capPos, money } from '../lib/cap.js';
import { TEAM_IDS, teamName } from '../lib/teams.js';
import { viaOf } from '../lib/draftCapital.js';
import { effectivePicks, partnerState, pickHolder, playerKey, tradeEffect, tradeLedger } from '../lib/offseason.js';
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
  const theirState = useMemo(() => (theirCap && state ? partnerState(theirCap, state) : null), [theirCap, state]);
  const theirPlayers = useMemo(() => {
    if (!theirState) return [];
    const mine = new Set(state.players.map(playerKey));
    return theirState.players.filter((p) => !mine.has(playerKey(p)));
  }, [theirState, state]);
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
  const preview = useMemo(() => (state && move && !empty_ ? tradeLedger(state, move) : null), [state, move, empty_]);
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
            <Side title="You send" side="send" players={ourPlayers} picks={ourPickList} chosen={send} season={season} tags={tags}
              onPlayer={(id) => toggle(setSend, 'players', id)} onPick={(n) => toggle(setSend, 'picks', n)} drafted={!!state.drafted} />
            {partnerCap.error ? (
              <p className="text-[14px] text-bad">The {teamName(partner)} contracts didn&apos;t load: {partnerCap.error}.</p>
            ) : !theirCap ? (
              <p className="text-[14px] text-text-muted">Loading the {teamName(partner)} roster…</p>
            ) : (
              <div className="grid gap-2 content-start min-w-0">
                <Side title={`You get from the ${TEAMS_SHORT(partner)}`} side="get" players={theirPlayers} picks={theirPickList} chosen={get} season={season} tags={tags}
                  onPlayer={(id) => toggle(setGet, 'players', id)} onPick={(n) => toggle(setGet, 'picks', n)} drafted={!!state.drafted} />
                {theirState?.capMoves?.length > 0 && <CpuCapNote team={partner} moves={theirState.capMoves} />}
              </div>
            )}
          </div>
        )}

        {verdict && (
          <div className="border border-border-subtle rounded-md grid md:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] divide-y md:divide-y-0 md:divide-x divide-[color:var(--border-subtle)]" aria-live="polite">
            {preview && !preview.error ? <CapLedger l={preview} season={season} partner={partner} /> : <div className="p-3 text-[13px] text-bad">{preview?.error}.</div>}
            <div className="p-3 grid gap-3 content-start">
              <div>
                <div className="text-[13px] text-text-muted">Will the {TEAMS_SHORT(partner)} say yes?</div>
                <div className="text-[16px] font-semibold mt-0.5">{verdict.reason || interestLabel(verdict.probability)}</div>
              </div>
              <div className="h-2 rounded-full bg-bg-elevated overflow-hidden" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label="Chance they accept">
                <div className={`h-full ${pct >= 65 ? 'bg-good' : pct >= 35 ? 'bg-text-secondary' : 'bg-bad'}`} style={{ width: `${Math.max(pct, 2)}%` }} />
              </div>
              <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-[13px] tabular">
                <dt className="text-text-muted">Value you send</dt><dd className="text-right">{verdict.give.toLocaleString()} pts</dd>
                <dt className="text-text-muted">Value you get</dt><dd className="text-right">{verdict.get.toLocaleString()} pts</dd>
                {verdict.space && <><dt className="text-text-muted">{TEAMS_SHORT(partner)} cap space</dt><dd className="text-right">{spaceText(verdict.space.before)} → <b className={verdict.space.after < 0 ? 'text-bad' : ''}>{spaceText(verdict.space.after)}</b></dd></>}
              </dl>
              {verdict.blocked && <p className="text-[13px] text-bad">Both teams have to be under the cap after a trade. Take salary back from them, or send less.</p>}
              {answer && <p className="banner-error border rounded-md px-3 py-2 text-[14px]" role="status">{answer.text}</p>}
            </div>
          </div>
        )}
        <p className="text-[12px] text-text-muted">
          Cap effect is what each player does to your {season} cap space: a player you send frees his cap number minus the signing bonus he leaves behind as dead money; a player you get costs only his salary (his old team keeps his bonus). Value is in draft-chart points (the first pick is 1,000), from his pay against the top of his position, his age and his years left.
        </p>
      </div>
    </Modal>
  );
}

const spaceText = (v) => (v < 0 ? `${money(-v)} over` : money(v));
const TEAMS_SHORT = (t) => teamName(t).split(' ').slice(-1)[0];

function Side({ title, side, players, picks, chosen, season, tags, onPlayer, onPick, drafted }) {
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
      <div className="border border-border-subtle rounded-md overflow-hidden">
      <div className="flex items-center gap-2 px-3 h-8 bg-bg-elevated text-[12px] text-text-muted border-b border-border-subtle">
        <span className="flex-1">Player</span>
        <span className="w-[76px] text-right">Cap effect</span>
        <span className="w-12 text-right">Value</span>
      </div>
      <ul className="max-h-[260px] overflow-y-auto divide-y divide-[color:var(--border-subtle)]">
        {shown.map((p) => {
          const id = playerKey(p);
          return (
            <li key={id}>
              <label className={`flex items-center gap-2 px-3 min-h-[44px] cursor-pointer ${chosen.players.has(id) ? 'bg-accent/10' : 'hover:bg-bg-elevated'}`}>
                <input type="checkbox" checked={chosen.players.has(id)} onChange={() => onPlayer(id)} />
                <PositionBadge position={capPos(p.pos)} />
                <span className="flex-1 min-w-0 truncate text-[14px] font-semibold">{p.name}</span>
                <Effect v={tradeEffect[side](p, season)} />
                <span className="text-[12px] text-text-secondary tabular w-12 text-right">{playerValue(p, season, tags)}</span>
              </label>
            </li>
          );
        })}
        {shown.length === 0 && <li className="px-3 py-3 text-[13px] text-text-muted">No players match.</li>}
      </ul>
      </div>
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

const signed = (v) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${money(Math.abs(v))}`;
const tone = (v) => (v > 0 ? 'text-good' : v < 0 ? 'text-bad' : 'text-text-muted');

function Effect({ v }) {
  return <span className={`w-[76px] text-right text-[12px] font-semibold tabular whitespace-nowrap ${tone(v)}`}>{v === 0 ? '$0' : signed(v)}</span>;
}

// What a CPU team did to get under the cap before dealing (offseason.js
// cpuCapMoves), so a missing player or a smaller salary makes sense.
function CpuCapNote({ team, moves }) {
  const total = moves.reduce((a, m) => a + m.gain, 0);
  return (
    <details className="text-[13px] text-text-secondary border border-border-subtle rounded-md">
      <summary className="cursor-pointer px-3 py-2">
        The {TEAMS_SHORT(team)} started over the cap. They cleared {money(total)} first with {moves.length} move{moves.length === 1 ? '' : 's'}.
      </summary>
      <ul className="px-3 pb-2 grid gap-0.5">
        {moves.map((m) => <li key={m.player} className="flex gap-2"><span className="flex-1 min-w-0">{m.label}</span><span className="tabular text-good">{money(m.gain, { sign: true })}</span></li>)}
      </ul>
    </details>
  );
}

function LedgerRow({ label, sub, v, strong }) {
  return (
    <li className={`flex items-baseline gap-3 py-1.5 ${strong ? 'font-semibold' : ''}`}>
      <span className="flex-1 min-w-0">
        <span className="block text-[13px] text-text-primary">{label}</span>
        {sub && <span className="block text-[12px] text-text-muted font-normal">{sub}</span>}
      </span>
      <span className={`text-[13px] tabular whitespace-nowrap ${tone(v)}`}>{signed(v)}</span>
    </li>
  );
}

// Your cap, line by line: where the space goes, adding up to the total.
function CapLedger({ l, season, partner }) {
  const max = Math.max(Math.abs(l.before), Math.abs(l.after), 1);
  const bar = (v) => `${Math.max(1.5, (Math.abs(v) / max) * 100)}%`;
  return (
    <div className="p-3 grid gap-2 content-start">
      <div className="text-[13px] text-text-muted">Your {season} cap space</div>
      <div className="grid grid-cols-[48px_minmax(0,1fr)_auto] items-center gap-x-2 gap-y-1.5 text-[13px] tabular">
        <span className="text-text-muted">Now</span>
        <span className="h-3 rounded-sm bg-bg-elevated overflow-hidden"><span className={`block h-full ${l.before < 0 ? 'bg-bad' : 'bg-text-muted'}`} style={{ width: bar(l.before) }} /></span>
        <span className="text-right">{spaceText(l.before)}</span>
        <span className="text-text-muted">After</span>
        <span className="h-3 rounded-sm bg-bg-elevated overflow-hidden"><span className={`block h-full transition-all duration-300 ${l.after < 0 ? 'bg-bad' : 'bg-text-primary'}`} style={{ width: bar(l.after) }} /></span>
        <b className={`text-right ${l.after < 0 ? 'text-bad' : ''}`}>{spaceText(l.after)}</b>
      </div>
      <ul className="divide-y divide-[color:var(--border-subtle)] border-t border-border-subtle mt-1">
        {l.sent.map((x) => (
          <LedgerRow key={`s-${x.key}`} label={`${x.name} leaves`} v={x.net}
            sub={x.dead ? `His ${money(x.capNow)} cap number comes off; ${money(x.dead)} of signing bonus stays as dead money` : `His ${money(x.capNow)} cap number comes off`} />
        ))}
        {l.got.map((x) => (
          <LedgerRow key={`g-${x.key}`} label={`${x.name} arrives`} v={-x.salary}
            sub={x.capThere > x.salary ? `His salary only; ${money(x.capThere - x.salary)} of his ${money(x.capThere)} cap number is bonus the ${TEAMS_SHORT(partner)} keep` : 'His salary'} />
        ))}
        {l.top51 !== 0 && <LedgerRow label="Top-51 shift" v={l.top51} sub="Offseason cap space counts your 51 largest contracts; this changes who is in them" />}
        <LedgerRow label="Change in cap space" v={l.delta} strong />
      </ul>
      {l.nextBefore != null && l.nextAfter !== l.nextBefore && (
        <p className="text-[12px] text-text-muted tabular">{l.nextSeason}: {money(l.nextBefore)} committed → {money(l.nextAfter)} ({signed(l.nextBefore - l.nextAfter)} of room)</p>
      )}
    </div>
  );
}
