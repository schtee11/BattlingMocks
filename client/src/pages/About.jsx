import { Link } from 'react-router-dom';
import { Button } from '../components/ui/Button.jsx';
import { usePageMeta } from '../hooks/usePageMeta.js';
import { BRAND_NAME } from '../lib/brand.js';
import { CURRENT_DRAFT_YEAR } from '../lib/draftYear.js';

// Read surface: one column at reading measure, real headings, no cards.
export default function About() {
  usePageMeta({
    title: `About ${BRAND_NAME}`,
    description: `${BRAND_NAME} is a free NFL front-office simulator: run any team's ${CURRENT_DRAFT_YEAR} draft on a live projected order, with trades, needs-aware CPU teams and your own big board.`,
    path: '/about',
  });

  return (
    <article className="max-w-[720px] mx-auto px-4 sm:px-6 py-10 sm:py-14 text-[16px] leading-[1.65] text-text-secondary">
      <h1 className="display-xl text-[36px] sm:text-[44px] text-text-primary">About {BRAND_NAME}</h1>
      <p className="mt-4 text-[18px] text-text-primary">
        {BRAND_NAME} puts you in an NFL front office. Pick a franchise, see its draft capital and needs, and run
        its draft against 31 CPU teams that draft for their own rosters.
      </p>

      <h2 className="text-[22px] font-bold font-semi text-text-primary mt-10">What you can do today</h2>
      <ul className="mt-3 space-y-2 list-disc pl-5">
        <li><b className="text-text-primary">Front office.</b> Your team's picks, their trade-chart value, where that capital ranks in the league, and the best prospect at a position of need around each pick.</li>
        <li><b className="text-text-primary">Draft room.</b> All seven rounds for any team. Propose trades up or down, field offers from CPU teams, and get a grade when you finish.</li>
        <li><b className="text-text-primary">Big board.</b> Rank prospects your way, starting from the consensus board, and draft from your own order.</li>
        <li><b className="text-text-primary">League.</b> The projected {CURRENT_DRAFT_YEAR} order for all seven rounds, every traded pick, and each team's needs.</li>
      </ul>
      <p className="mt-4">
        Roster, salary cap, free agency and player trades are next. They will share one offseason state with the draft,
        so a signing or a trade changes your cap space, needs and picks everywhere.
      </p>

      <h2 className="text-[22px] font-bold font-semi text-text-primary mt-10">Where the data comes from</h2>
      <ul className="mt-3 space-y-2 list-disc pl-5">
        <li><b className="text-text-primary">Draft order:</b> current ESPN standings, with traded picks taken from Wikipedia's draft article, which cites each team's announcement. The official order, including compensatory picks, replaces it after the Super Bowl.</li>
        <li><b className="text-text-primary">Prospects:</b> the NFL Mock Draft Database consensus big board, refreshed weekly.</li>
        <li><b className="text-text-primary">Team needs:</b> derived from ESPN depth charts by scoring each starter's age, contract end and draft pedigree or pay.</li>
      </ul>

      <h2 className="text-[22px] font-bold font-semi text-text-primary mt-10">How CPU teams draft</h2>
      <p className="mt-3">
        Each CPU pick weighs a prospect's consensus rank against the team's top needs, positional value (a quarterback
        is worth reaching for, a running back rarely), how quickly a position is drying up, and runs on a position in
        the picks just made. A little randomness keeps two drafts from playing out the same way.
      </p>

      <h2 className="text-[22px] font-bold font-semi text-text-primary mt-10">Trade value</h2>
      <p className="mt-3">
        Pick values use the Rich Hill trade chart, the modern baseline for NFL pick valuation. Future picks are
        discounted by about one round per year. CPU teams accept a deal based on that value, with a premium for moving
        into the top of the draft and extra reluctance to give up a top pick when a franchise quarterback is on the board.
      </p>

      <h2 className="text-[22px] font-bold font-semi text-text-primary mt-10">Free to use</h2>
      <p className="mt-3">Every feature is free. There is no paywall and no data sale. See the <Link to="/privacy" className="text-accent underline">privacy policy</Link> and <Link to="/terms" className="text-accent underline">terms of use</Link>.</p>

      <div className="mt-10 flex flex-wrap gap-3">
        <Link to="/office"><Button size="lg">Open your front office</Button></Link>
        <Link to="/guide"><Button size="lg" variant="secondary">Read the mock draft guide</Button></Link>
      </div>
    </article>
  );
}
