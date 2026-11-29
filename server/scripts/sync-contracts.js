#!/usr/bin/env node
// Downloads nflverse's OverTheCap contracts file and rewrites
// src/data/contracts-YYYY.json (the committed fallback the cap pages read when
// no admin refresh is stored in the database).
//
// Usage: node scripts/sync-contracts.js [season] [--file path/to.parquet] [--dry]
import { writeFileSync } from 'fs';
import { buildContractsFile, contractsPath, fetchContractRows } from '../src/services/contracts.js';
import { CURRENT_DRAFT_YEAR } from '../src/config.js';

const args = process.argv.slice(2);
const dry = args.includes('--dry');
const fileIdx = args.indexOf('--file');
const fromFile = fileIdx >= 0 ? args[fileIdx + 1] : null;
const season = Number.parseInt(args.find((a) => /^\d{4}$/.test(a)), 10) || CURRENT_DRAFT_YEAR;

const rows = await fetchContractRows({ fromFile });
const data = buildContractsFile(rows, { season });

const byTeam = new Map();
for (const p of data.players) byTeam.set(p.team, (byTeam.get(p.team) || 0) + 1);
const est = data.players.filter((p) => p.est).length;
const m = (v) => `$${(v / 1e6).toFixed(1)}M`;

console.log(`${data.players.length} contracts with a ${season} cap number across ${byTeam.size} teams (${est} estimated from APY)`);
console.log(`${data.pending_free_agents.length} pending free agents (contracts ending ${season - 1})`);
console.log('OTC cap projection:', Object.entries(data.otc_cap_projection).map(([y, v]) => `${y} ${m(v)}`).join(', '));
if (data.unmatched_teams.length) console.log('unmatched team names:', data.unmatched_teams.join(', '));
const thin = [...byTeam].filter(([, n]) => n < 35).map(([t, n]) => `${t} ${n}`);
if (thin.length) console.log('teams with fewer than 35 contracts:', thin.join(', '));

if (!dry) {
  writeFileSync(contractsPath(season), JSON.stringify(data));
  console.log(`wrote ${contractsPath(season)}`);
}
process.exit(0);
