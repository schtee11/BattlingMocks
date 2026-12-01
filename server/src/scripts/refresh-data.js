// Runs one data refresh (services/refresh.js refreshData) in its own process
// and prints the summary as JSON on the last line. The scheduler forks this
// so the refresh's memory spike (about 1.5 GB while parsing nflverse files)
// can never take the web server down with it.
import { refreshData } from '../services/refresh.js';
import { pool } from '../db/pool.js';

const season = Number(process.argv[2]) || undefined;
try {
  const summary = await refreshData({ season });
  console.log(JSON.stringify({ ok: true, summary }));
} catch (e) {
  console.log(JSON.stringify({ ok: false, error: e.message, summary: e.summary || null }));
} finally {
  await pool.end().catch(() => {});
  process.exit(0);
}
