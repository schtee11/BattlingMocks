import { Link } from 'react-router-dom';
import { usePageMeta } from '../hooks/usePageMeta.js';
import { BRAND_NAME, SITE_DOMAIN } from '../lib/brand.js';

// DRAFT: plain-language privacy policy written from what the code does.
// It needs the owner's review (and a contact address) before launch; it is
// not legal advice. Keep it in step with lib/telemetry.js, the auth cookies
// in server/src/middleware/requireAuth.js and what the app stores locally.
export const PRIVACY_UPDATED = 'December 5, 2026';
export const CONTACT = '[contact email to be added]';

const H2 = ({ children }) => <h2 className="text-[22px] font-bold font-semi text-text-primary mt-10">{children}</h2>;
const B = ({ children }) => <b className="text-text-primary">{children}</b>;

export function DraftNotice() {
  return (
    <p role="note" className="mt-4 rounded-lg border border-border-subtle bg-panel px-4 py-3 text-[14px] text-text-primary">
      Draft for review. This page hasn't been checked by a lawyer yet and may change before launch.
    </p>
  );
}

export default function Privacy() {
  usePageMeta({
    title: `Privacy policy · ${BRAND_NAME}`,
    description: `What ${BRAND_NAME} collects, why, and what you can do about it.`,
    path: '/privacy',
  });

  return (
    <article className="max-w-[720px] mx-auto px-4 sm:px-6 py-10 sm:py-14 text-[16px] leading-[1.65] text-text-secondary">
      <h1 className="display-xl text-[36px] sm:text-[44px] text-text-primary">Privacy policy</h1>
      <p className="mt-2 text-[14px] text-text-muted">Last updated {PRIVACY_UPDATED}</p>
      <DraftNotice />

      <p className="mt-6 text-[18px] text-text-primary">
        {BRAND_NAME} ({SITE_DOMAIN}) is a free NFL offseason simulator. We collect as little as we can, we don't run ads,
        and we don't sell or rent your information to anyone.
      </p>

      <H2>What we collect</H2>
      <ul className="mt-3 space-y-2 list-disc pl-5">
        <li>
          <B>If you sign in.</B> You sign in with Google or Discord; we never see your password. From Google we receive your
          name, email address, profile picture and an account id. From Discord we receive your username, profile picture
          and an account id. We use these to create your account and show your display name.
        </li>
        <li>
          <B>What you make.</B> Your offseasons, draft boards and mock drafts, so they're there when you come back.
        </li>
        <li>
          <B>Links you share.</B> When you share an offseason, we store a fixed summary of it (your team, moves, draft class
          and cap figures). Anyone with the link can see it. You can take a link down at any time from the Summary tab.
          If you share without signing in, we keep a scrambled (hashed) form of your IP address for a short time to limit
          abuse, never the address itself.
        </li>
        <li>
          <B>Usage counts.</B> We count page views on our own server: the page's path, the day, and the website that sent
          you (just its name, like reddit.com). No cookies, no user ids, no IP addresses are stored. If your browser sends
          Do Not Track or Global Privacy Control, we don't count you at all.
        </li>
        <li>
          <B>Error reports.</B> When something breaks in your browser, the app sends us the error message, where in our code
          it happened and the page path, so we can fix it. It doesn't include who you are.
        </li>
        <li>
          <B>Server logs.</B> Our hosting providers keep standard request logs (such as IP address, time and page requested)
          for security and troubleshooting, and we use IP addresses briefly to limit abuse.
        </li>
      </ul>

      <H2>Cookies and storage on your device</H2>
      <ul className="mt-3 space-y-2 list-disc pl-5">
        <li><B>Sign-in cookies.</B> If you sign in, two cookies keep you signed in (one lasts 15 minutes, one 7 days), plus a short-lived cookie during sign-in that protects against forged sign-ins. They can't be read by scripts on the page.</li>
        <li><B>Your browser's storage.</B> If you don't sign in, your offseasons are saved in your browser. We also remember your team, light or dark mode, and a few display choices. On phones that block sign-in cookies, a sign-in token is kept here too.</li>
        <li>We don't use advertising or third-party tracking cookies.</li>
      </ul>

      <H2>Who else is involved</H2>
      <ul className="mt-3 space-y-2 list-disc pl-5">
        <li><B>Google and Discord</B>, if you sign in with them. Their own privacy policies apply to your accounts there.</li>
        <li><B>Netlify</B> hosts the website and <B>Railway</B> runs our server and database.</li>
        <li>Player photos and team logos are fetched through our server, so those image hosts don't see your visit.</li>
      </ul>
      <p className="mt-3">We'll share information if the law requires it, or to protect the site and its users from abuse.</p>

      <H2>How long we keep it</H2>
      <p className="mt-3">
        Account information and what you've made are kept until you ask us to delete them. Usage counts are kept as daily
        totals. Error reports are kept while they help us fix problems.
      </p>

      <H2>Your choices</H2>
      <ul className="mt-3 space-y-2 list-disc pl-5">
        <li>Use {BRAND_NAME} without signing in; everything stays in your browser.</li>
        <li>Take down any link you've shared from the Summary tab.</li>
        <li>Ask us for a copy of your information, or to delete your account and everything in it, at {CONTACT}.</li>
        <li>Depending on where you live, you may have other rights over your information; contact us and we'll help.</li>
      </ul>

      <H2>Children</H2>
      <p className="mt-3">{BRAND_NAME} isn't meant for children under 13, and we don't knowingly collect their information.</p>

      <H2>Changes</H2>
      <p className="mt-3">If we change this policy, we'll update the date at the top. Big changes will be called out on the site.</p>

      <H2>Contact</H2>
      <p className="mt-3">Questions or requests: {CONTACT}. See also our <Link to="/terms" className="text-accent underline">terms of use</Link>.</p>
    </article>
  );
}
