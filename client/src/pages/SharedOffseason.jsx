import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../lib/api.js';
import { usePageMeta } from '../hooks/usePageMeta.js';
import { TEAMS, teamName } from '../lib/teams.js';
import { headline } from '../lib/offseasonSummary.js';
import { TeamMasthead } from '../components/TeamMasthead.jsx';
import { OffseasonSummary, summaryFigures } from '../components/OffseasonSummary.jsx';
import { Button } from '../components/ui/Button.jsx';
import { Skeleton } from '../components/ui/Skeleton.jsx';

// A shared offseason: read-only, as it was when its owner shared it.
export default function SharedOffseason() {
  const { slug } = useParams();
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    let live = true;
    setData(null);
    setError(null);
    api.getSharedOffseason(slug)
      .then((r) => live && setData(r))
      .catch((e) => live && setError(/not found/i.test(e.message || '') ? 'missing' : 'failed'));
    return () => { live = false; };
  }, [slug]);

  const s = data?.summary;
  usePageMeta({
    title: s ? `${teamName(s.team)} ${s.season} offseason: ${s.name}` : 'Shared offseason',
    description: s ? `${headline(s) || 'An offseason plan'} on GM Desk, the NFL offseason simulator.` : 'An offseason plan on GM Desk, the NFL offseason simulator.',
  });

  if (error) {
    return (
      <div className="max-w-md mx-auto px-4 py-24 text-center">
        <h1 className="text-[22px] font-bold text-text-primary">{error === 'missing' ? 'This offseason isn’t shared anymore' : 'Couldn’t load this offseason'}</h1>
        <p className="text-[14px] text-text-secondary mt-2">{error === 'missing' ? 'Its owner may have taken the link down or deleted the plan.' : 'Try again in a moment.'}</p>
        <div className="mt-5"><Link to="/office"><Button>Run your own offseason</Button></Link></div>
      </div>
    );
  }
  if (!s) return <div className="max-w-[1680px] mx-auto px-4 sm:px-6 py-8"><Skeleton className="h-40" /><Skeleton className="h-64 mt-5" /></div>;

  const known = !!TEAMS[s.team];
  const asOf = new Date(data.updated_at || s.at).toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' });
  return (
    <div className="pb-12">
      {known ? (
        <TeamMasthead team={s.team} subtitle={`${s.name} · ${s.season} offseason, as of ${asOf}`} figures={summaryFigures(s)} />
      ) : (
        <h1 className="max-w-[1680px] mx-auto px-4 sm:px-6 pt-6 text-[26px] font-bold">{s.name}</h1>
      )}
      <div className="max-w-[1680px] mx-auto px-4 sm:px-6 mt-6">
        <OffseasonSummary summary={s} />
        <section className="mt-8 flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-border-subtle pt-5">
          <p className="flex-1 min-w-[240px] text-[14px] text-text-secondary">
            Built on GM Desk: re-sign, trade, sign free agents and draft a class against the real {s.season} cap. Contract figures come from OverTheCap data and were current when this was shared.
          </p>
          <Link to="/office"><Button>Run your own offseason</Button></Link>
        </section>
      </div>
    </div>
  );
}
