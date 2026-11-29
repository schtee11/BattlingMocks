# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Three overlapping groups, all serious about the NFL offseason (confirmed 2026-11-29):

- **Die-hard team fans** who want to run their own franchise's offseason: fix the cap, re-sign or cut players, chase free agents, trade, and draft. Loyal to one team; they come back repeatedly from the end of the season through the draft.
- **Draft and cap obsessives** who read OverTheCap, mock drafts, and trade-value charts across all 32 teams and expect dense, credible data.
- **Content creators** who publish mocks and offseason plans on X, Reddit, and YouTube and need results that are polished and shareable.

They know the domain (pick numbers, comp picks, cap hits, "via IND"), so the interface may use football vocabulary without explanation. Usage is genuinely split between desktop (long planning sessions) and phones (links from social, quick sessions): both get first-class layouts, designed separately rather than one squeezed into the other.

## Product Purpose

GM Desk (gmdesk.net, formerly MockDraft Showdown) is an NFL front-office and offseason simulator. Today it runs seven-round mock drafts for any team against needs-aware CPU teams, with trades, on a live projected draft order, plus personal prospect big boards. It is growing into a GM Suite where one simulation state carries roster and depth chart, salary cap and contracts, releases, restructures, extensions and re-signings, free agency, player and pick trades, the draft, and a shareable offseason summary.

Success: a fan can take their team through a whole offseason, believe the numbers, and want to share the result.

## Positioning

A team-first front-office workspace: the user sits in one franchise's front office and every tool (roster, cap, free agency, trades, draft) is scoped to that team and shares one simulation state, so a transaction anywhere changes cap space, positional needs, and draft capital everywhere. Competitors are single-purpose (a mock draft simulator, a cap table, a trade chart); none join them into one offseason.

## Operating Context

- Season rhythm: the end of the regular season through the April draft is the peak. Draft order is projected weekly from standings and traded picks until ESPN publishes the official order after the Super Bowl.
- Data refreshed by an admin: the consensus big board (NFL Mock Draft Database CSV export), the projected order (ESPN standings plus traded picks from Wikipedia), team needs derived from ESPN rosters. Contract data is planned from nflverse's OverTheCap dataset.
- Current site structure: the mock draft (team picker → 7-round draft room with trade offers → results and grade → export image), Big Boards (personal rankings), an admin panel, and Guide and About pages that are pre-rendered for SEO.

## Capabilities and Constraints

- React 18 + Vite + Tailwind client on Netlify; Express + Postgres API on Railway. The redesign is frontend-only: existing functionality, data integrations, the simulation engine (bot picker, trade logic, grading), and business logic are preserved.
- The draft room must stay fast and fully operable on a phone, including drag-to-rank on big boards.
- The **Round 1 prediction contest is retired from the product** (user decision, 2026-11-29): the predictions page, My Entry, leaderboard, and draft-night live scoring leave the interface. Their routes, server code, and historical data stay in place unless a separate cleanup removes them.
- GM Suite modules other than the draft (roster, cap, free agency, player trades, summaries) are not built yet. Navigation must have room for them without placeholder pages.
- Undecided: whether accounts become required for saving offseason simulations.

## Brand Commitments

- Name: **GM Desk**. Domain: gmdesk.net. No logo yet: the current "GM" square is a placeholder.
- Credibility over gamification: financial realism and credible NFL data first, no artificial points, streaks, or celebration effects.
- The user retired the arcade look (neon, glows, gradients, Oswald caps) and rejected the sterile graphite pass that followed. Professional must not mean monochrome or lifeless.

## Evidence on Hand

- Real data: 1,138-prospect 2027 consensus board, projected 224-pick order with 68 traded picks, ESPN rosters and contracts behind derived team needs, team logos from ESPN, prospect headshots (partial coverage).
- No testimonials, user counts, partnerships, or press. Do not fabricate them.

## Product Principles

1. **One front office, one truth.** Every view reflects the same team state; a change anywhere shows its consequences everywhere.
2. **Credible before clever.** Real figures, real rules, sources named; nothing that makes the simulation feel like a game show.
3. **Density with a reading order.** Show a lot, but always make it obvious what to look at first.
4. **The team is the identity.** The chosen franchise shapes the experience; GM Desk's own identity carries everything else.
5. **Built to be shared.** Every finished piece of work (a mock, an offseason) ends in something worth posting.

## Accessibility & Inclusion

WCAG 2.2 AA: 4.5:1 text contrast in both themes, full keyboard operation of the draft room, visible focus, and no meaning carried by color alone (position and team colors always paired with text).
