#!/usr/bin/env node
// Writes src/data/draft-order-YYYY.json from live ESPN standings + pick-trades-YYYY.json.
// Usage: node scripts/build-projected-order.js [year]   (defaults to DRAFT_YEAR)
// Fresh databases seed from this file; live sites should use the admin
// "Projected order" sync button, which runs the same logic against the DB.
import { writeFileSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';
import { computeProjectedOrder } from '../src/services/projectedOrder.js';
import { CURRENT_DRAFT_YEAR as DRAFT_YEAR } from '../src/config.js';

const year = Number.parseInt(process.argv[2], 10) || DRAFT_YEAR;
const { standings, order, applied } = await computeProjectedOrder(year);
const out = join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'data', `draft-order-${year}.json`);
const lines = order.map((r) => '  ' + JSON.stringify(r));
writeFileSync(out, '[\n' + lines.join(',\n') + '\n]\n');
console.log(`wrote ${order.length} picks → ${out}`);
console.log('R1:', order.filter((r) => r.round === 1).map((r) => `${r.pick_number}.${r.team}${r.original_team ? '(' + r.original_team + ')' : ''}`).join(' '));
console.log(`applied ${applied.length} trades`);
