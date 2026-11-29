#!/usr/bin/env node
// Derives every team's needs from ESPN rosters (depth chart + age + contract
// + draft pedigree) and writes src/data/team-needs-YYYY.json, which fresh
// databases seed from. Live sites: use Admin → Draft Order → "Derive from
// rosters", which runs the same model and lets you edit before saving.
//
// Usage: node scripts/derive-team-needs.js [year] [--dry]
import { readFileSync, writeFileSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';
import { deriveTeamNeeds, toTeamNeedsFile } from '../src/services/teamNeeds.js';
import { CURRENT_DRAFT_YEAR as DRAFT_YEAR } from '../src/config.js';

const args = process.argv.slice(2);
const dry = args.includes('--dry');
const year = Number.parseInt(args.find((a) => /^\d{4}$/.test(a)), 10) || DRAFT_YEAR;

const teams = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'data', 'nfl-teams.json'), 'utf8'));
const names = new Map(teams.map((t) => [t.id, `${t.city} ${t.name}`]));

const t0 = Date.now();
const derived = await deriveTeamNeeds(year, { onProgress: (d, n) => process.stdout.write(`\r  players ${d}/${n}`) });
console.log(`\nderived needs for ${derived.teams.length} teams from the ${derived.season} rosters in ${Math.round((Date.now() - t0) / 1000)}s\n`);
for (const t of derived.teams) {
  console.log(`${t.team.padEnd(4)} ${t.detail.slice(0, 5).map((d) => `${d.position}(${d.score.toFixed(2)})`).join(' ')}`);
  console.log(`     ${t.detail.slice(0, 2).map((d) => `${d.position}: ${d.reason}`).join(' · ')}`);
}

if (!dry) {
  const file = toTeamNeedsFile(derived, names);
  writeFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'data', `team-needs-${year}.json`), '[\n' + file.map((t) => '  ' + JSON.stringify(t)).join(',\n') + '\n]\n');
  console.log(`\nwrote ${join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'data', `team-needs-${year}.json`)}`);
}
