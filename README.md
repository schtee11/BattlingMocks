# GM Desk

NFL front-office simulator at [gmdesk.net](https://gmdesk.net) (formerly MockDraft Showdown):
7-round mock drafts with trades on a live projected order, prospect big boards, and a
Round 1 prediction contest scored live on draft night.

## Stack
- **Frontend:** React + Vite + Tailwind + React Router, dnd-kit, react-hot-toast
- **Backend:** Node 20 + Express + `pg`
- **Database:** PostgreSQL

## Local Development

### Server
```bash
cd server
cp .env.example .env   # fill in DATABASE_URL, ADMIN_KEY
npm install
npm run migrate        # create schema
npm run seed           # load prospects + draft order from /server/src/data
npm run dev            # http://localhost:3001
```

### Client
```bash
cd client
cp .env.example .env   # VITE_API_URL=http://127.0.0.1:3001
npm install
npm run dev            # http://localhost:5173
```

## Managing Data

The site runs one draft year at a time, set in **`server/src/config.js`** (`CURRENT_DRAFT_YEAR`, or the `DRAFT_YEAR` env var) and mirrored in **`client/src/lib/draftYear.js`** (`VITE_DRAFT_YEAR`), which also holds the draft date and location shown in the UI. Season data lives in `server/src/data/*-<year>.json`:

- **Prospects** — `prospects-<year>.json` (`rank`, `name`, `position`, `school`). Players are scoped by `draft_year`, so a new class never overwrites last year's rows (old mocks still point at them).
- **Round 1 order** — `draft-order-<year>.json`. Traded picks carry `original_team`. Editable in-app via the `/admin` Draft Order tab; pull the real 7-round order from ESPN with **Sync all rounds** once it's published.
- **Team needs / roster scores** — `team-needs-<year>.json`, `position-scores-<year>.json`. Editable in `/admin`.

On every deploy, `npm run migrate` fills in whatever the current year is missing from those files (prospects, R1 order, placeholder R2–R7 order, needs, roster scores) and, the first time it sees a new year, unlocks submissions. It never overwrites data that already exists, so admin edits survive redeploys. Mocks, actual picks, boards and prediction slots are all tagged with `draft_year`, so last season's leaderboard stays available (`/api/leaderboard?year=2026`).

### Weekly data refresh (during the season)
- **Consensus big board** — export the CSV from NFL Mock Draft Database and upload it in `/admin` → **Player Ranks** with **Full board** checked (players who fell off are unranked, never deleted). To make it the default for fresh installs too: `node server/scripts/import-big-board.js <file.csv>` → commit `prospects-<year>.json`; the next deploy applies it once (keyed by file hash). Names match ignoring punctuation and Jr./II-style suffixes.
- **Projected draft order** — `/admin` → **Draft Order** → scope **Projected** → Sync. Builds all 7 rounds from live ESPN standings plus every traded pick, scanned live from Wikipedia's "<year> NFL draft" article (fallback: `pick-trades-<year>.json`; put corrections under `manual` there). After the Super Bowl switch to the ESPN **R1** / **R2–R7** syncs (they include comp picks). `node server/scripts/sync-pick-trades.js` + `build-projected-order.js` refresh the committed files; a changed 224-pick `draft-order-<year>.json` is applied once on deploy unless an official order is already synced.
- **Team needs** — `/admin` → **Draft Order** → **Derive from rosters** suggests each team's needs from ESPN depth charts (starter age, contract end, draft round / pay) with reasons; review, edit, Save. Never applied automatically. `node server/scripts/derive-team-needs.js` regenerates `team-needs-<year>.json` for fresh installs.

### Rolling over to a new season
1. Add `prospects-`, `draft-order-`, `team-needs-` and `position-scores-<year>.json` under `server/src/data/`.
2. Bump `CURRENT_DRAFT_YEAR` in `server/src/config.js` and `client/src/lib/draftYear.js` (and the draft date/location there).
3. Deploy. Then optionally run **Sync all rounds** (with R1) and **Sync prospects from ESPN** in `/admin` to fill depth.

- **Admin panel:** navigate to `/admin`, enter your `ADMIN_KEY`.

## Scoring

- Correct player in Round 1: **5 pts**
- Right player, within 5 slots: **8 pts**
- Exact pick match: **15 pts**
- Miss: **0 pts**
- Max: **480 pts**

Run via `POST /api/admin/score` (or the Scoring tab in `/admin`). Idempotent — safe to re-run as more actuals come in.

## Deployment

### Railway (server)
- Start command: `npm start` (runs `migrate && node src/index.js`)
- Env vars: `DATABASE_URL`, `ADMIN_KEY`, `FRONTEND_URL`, `PORT`

### Netlify (client)
- Base directory: `client/`
- Build command: `npm run build`
- Publish dir: `dist`
- Env vars: `VITE_API_URL`
- SPA redirects handled by `netlify.toml`
