import { Link } from 'react-router-dom';
import { Button } from '../components/ui/Button.jsx';
import { usePageMeta } from '../hooks/usePageMeta.js';
import { BRAND_NAME } from '../lib/brand.js';
import { CURRENT_DRAFT_YEAR, DRAFT_DATES_LABEL, DRAFT_LOCATION } from '../lib/draftYear.js';

// Read surface: a guide at reading measure, sectioned by real headings.
export default function Guide() {
  usePageMeta({
    title: `How to run a ${CURRENT_DRAFT_YEAR} NFL mock draft`,
    description: `A guide to running a ${CURRENT_DRAFT_YEAR} NFL mock draft for your team: reading draft capital and needs, trading up and down with the value chart, and using your own big board.`,
    path: '/guide',
  });

  const H2 = ({ children }) => <h2 className="text-[22px] font-bold font-semi text-text-primary mt-10">{children}</h2>;

  return (
    <article className="max-w-[720px] mx-auto px-4 sm:px-6 py-10 sm:py-14 text-[16px] leading-[1.65] text-text-secondary">
      <h1 className="display-xl text-[36px] sm:text-[44px] text-text-primary">How to run a {CURRENT_DRAFT_YEAR} NFL mock draft</h1>
      <p className="mt-4 text-[18px] text-text-primary">
        A team mock draft is the offseason in miniature: you own one team's picks, the other 31 teams draft for their
        own needs, and every decision costs you something later in the draft.
      </p>

      <H2>1. Start in the front office</H2>
      <p className="mt-3">
        Pick your franchise and open its front office. Check three things before you draft: how many picks you have and
        where they fall, how your draft capital ranks against the league, and your top needs. The need-fit column shows the
        best consensus prospect at a need around each of your picks, a quick read on whether your board lines up with your roster.
      </p>

      <H2>2. Draft for need, but respect the board</H2>
      <ul className="mt-3 space-y-2 list-disc pl-5">
        <li>Lead with needs. A top-ranked quarterback rarely goes to a team with a starter locked in.</li>
        <li>Respect positional value. Quarterbacks, tackles, edge rushers and receivers go earlier than their raw rank because the league pays a premium for them.</li>
        <li>Watch for runs. When three tackles go in a few picks, the next team that needs one will reach; so should you if you can't wait.</li>
        <li>Use your own board. Pick it in the draft room and the prospect list follows your order.</li>
      </ul>

      <H2>3. Trade with the chart</H2>
      <p className="mt-3">
        Trades in the draft room use the Rich Hill value chart, and the trade window shows whether a deal is fair before you send it.
      </p>
      <ul className="mt-3 space-y-2 list-disc pl-5">
        <li>Trading down usually adds value: more picks means more chances to hit.</li>
        <li>Trade up only for a specific player you're sure won't reach you. Moving into the top of the draft costs a premium.</li>
        <li>Future picks are worth about a round less than this year's, so next year's first is close to this year's second.</li>
        <li>CPU teams also call you with offers when you're on the clock. Accept, counter or dismiss them.</li>
      </ul>

      <H2>4. Read the projected order correctly</H2>
      <p className="mt-3">
        Until the season ends, the draft order is a projection: current standings, with every traded pick applied. It moves
        every week. The official order, with compensatory picks, comes out after the Super Bowl.
      </p>

      <H2>Questions</H2>
      <dl className="mt-3 space-y-4">
        <div><dt className="font-semibold text-text-primary">Is {BRAND_NAME} free?</dt><dd className="mt-1">Yes, every feature, with unlimited saved mocks.</dd></div>
        <div><dt className="font-semibold text-text-primary">Does it cover all seven rounds?</dt><dd className="mt-1">Yes. CPU teams make every pick you don't own.</dd></div>
        <div><dt className="font-semibold text-text-primary">When is the {CURRENT_DRAFT_YEAR} NFL Draft?</dt><dd className="mt-1">{DRAFT_DATES_LABEL}, on the National Mall in {DRAFT_LOCATION}.</dd></div>
      </dl>

      <div className="mt-10 flex flex-wrap gap-3">
        <Link to="/team-mock"><Button size="lg">Open the draft room</Button></Link>
        <Link to="/league"><Button size="lg" variant="secondary">See the projected order</Button></Link>
      </div>
    </article>
  );
}
