import { Link } from 'react-router-dom';
import { usePageMeta } from '../hooks/usePageMeta.js';
import { BRAND_NAME, SITE_DOMAIN } from '../lib/brand.js';
import { CONTACT, DraftNotice } from './Privacy.jsx';

// DRAFT: plain-language terms of use. Needs the owner's review (contact
// address, governing law) before launch; not legal advice.
const UPDATED = 'December 5, 2026';

const H2 = ({ children }) => <h2 className="text-[22px] font-bold font-semi text-text-primary mt-10">{children}</h2>;

export default function Terms() {
  usePageMeta({
    title: `Terms of use · ${BRAND_NAME}`,
    description: `The rules for using ${BRAND_NAME}.`,
    path: '/terms',
  });

  return (
    <article className="max-w-[720px] mx-auto px-4 sm:px-6 py-10 sm:py-14 text-[16px] leading-[1.65] text-text-secondary">
      <h1 className="display-xl text-[36px] sm:text-[44px] text-text-primary">Terms of use</h1>
      <p className="mt-2 text-[14px] text-text-muted">Last updated {UPDATED}</p>
      <DraftNotice />

      <p className="mt-6 text-[18px] text-text-primary">
        By using {BRAND_NAME} ({SITE_DOMAIN}) you agree to these terms. If you don't agree, please don't use the site.
      </p>

      <H2>What {BRAND_NAME} is</H2>
      <p className="mt-3">
        {BRAND_NAME} is a free simulator for fun and discussion. Contracts, cap figures, draft orders, prospect rankings and
        team needs are projections built from public sources and our own models. They can be wrong or out of date, and
        nothing here is professional, financial or betting advice.
      </p>

      <H2>Not affiliated with the NFL</H2>
      <p className="mt-3">
        {BRAND_NAME} is an independent fan project. It isn't affiliated with, endorsed by or sponsored by the National
        Football League, its teams, players or their associations. Team names, logos and player names belong to their owners
        and are used only to identify them.
      </p>

      <H2>Your account</H2>
      <p className="mt-3">
        You can use most of {BRAND_NAME} without an account. If you sign in with Google or Discord, keep that account secure;
        you're responsible for what's done with it here. Pick a display name that isn't offensive or someone else's.
      </p>

      <H2>What you share</H2>
      <p className="mt-3">
        Your offseasons and boards are yours. When you share a link, you let us store and show that summary to anyone who has
        the link, until you take it down. Don't use names or text in shared links that are hateful, harassing, illegal or
        that impersonate someone. We may remove links that break these terms.
      </p>

      <H2>Fair use of the site</H2>
      <ul className="mt-3 space-y-2 list-disc pl-5">
        <li>Don't try to break, overload or get around the site's security or limits.</li>
        <li>Don't scrape or copy the site's data in bulk, or use it to build a competing service.</li>
        <li>Don't use the site for anything unlawful.</li>
      </ul>
      <p className="mt-3">We may suspend access for anyone who does.</p>

      <H2>No warranty</H2>
      <p className="mt-3">
        {BRAND_NAME} is provided as is, without warranties of any kind. We may change, pause or stop any part of it at any
        time, and we can't promise it will always be available or error free. Keep your own copy of anything important;
        offseasons saved only in your browser are lost if you clear its data.
      </p>

      <H2>Limits on liability</H2>
      <p className="mt-3">
        To the extent the law allows, we aren't liable for indirect or consequential losses, or for any loss of data, arising
        from your use of {BRAND_NAME}. Because the service is free, our total liability to you is limited to $50.
      </p>

      <H2>Changes</H2>
      <p className="mt-3">
        We may update these terms. We'll change the date at the top, and continuing to use the site means you accept the new
        terms.
      </p>

      <H2>Law</H2>
      <p className="mt-3">These terms are governed by the laws of [state or country to be added].</p>

      <H2>Contact</H2>
      <p className="mt-3">
        Questions: {CONTACT}. How we handle your information is in our <Link to="/privacy" className="text-accent underline">privacy policy</Link>.
      </p>
    </article>
  );
}
