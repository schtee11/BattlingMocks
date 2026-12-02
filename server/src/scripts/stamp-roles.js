// Stamps depth chart spots and roster status (services/roles.js) on the
// committed contracts file, so local runs and the file fallback match what
// the weekly refresh stores. Usage: node src/scripts/stamp-roles.js [season]
import { readFileSync, writeFileSync } from 'fs';
import { CURRENT_DRAFT_YEAR } from '../config.js';
import { contractsPath } from '../services/contracts.js';
import { applyRoles, fetchRoles } from '../services/roles.js';

const season = Number(process.argv[2]) || CURRENT_DRAFT_YEAR;
const path = contractsPath(season);
const data = JSON.parse(readFileSync(path, 'utf8'));
const roles = await fetchRoles(season);
const n = applyRoles(data, roles);
const all = [...data.players, ...data.pending_free_agents];
writeFileSync(path, JSON.stringify(data));
console.log(`${path}: ${n} of ${all.length} players placed on a depth chart (as of ${roles.asOf}); ${all.filter((p) => p.status === 'reserve').length} on a reserve list, ${all.filter((p) => p.status === 'retired').length} retired`);
process.exit(0);
