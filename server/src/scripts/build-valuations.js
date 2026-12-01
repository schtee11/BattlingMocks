// Rebuilds src/data/valuations-{season}.json from nflverse data and prints
// the back-test. Usage: node src/scripts/build-valuations.js [season]
import { writeFileSync } from 'fs';
import { CURRENT_DRAFT_YEAR } from '../config.js';
import { buildContractsFile, fetchContractRows } from '../services/contracts.js';
import { buildValuations, fetchMarketInputs, valuationsPath } from '../services/valuation.js';

const season = Number(process.argv[2]) || CURRENT_DRAFT_YEAR;
const t0 = Date.now();
const rows = await fetchContractRows();
const file = buildContractsFile(rows, { season });
const inputs = await fetchMarketInputs(season);
const vals = buildValuations(rows, inputs, file, { season });
writeFileSync(valuationsPath(season), JSON.stringify(vals));
const n = Object.keys(vals.players).length;
const fa = file.pending_free_agents.filter((p) => vals.players[p.id]).length;
console.log(`valuations ${season}: ${n} players (${fa}/${file.pending_free_agents.length} pending FAs), pool ${vals.pool_size}, ${Math.round((Date.now() - t0) / 1000)}s`);
console.log('backtest', JSON.stringify(vals.backtest));
process.exit(0);
