#!/usr/bin/env node
// Convert a consensus big board CSV export (e.g. NFL Mock Draft Database's
// "consensus-big-board-2027-YYYYMMDD.csv") into server/src/data/prospects-YYYY.json.
//
// Usage:
//   node scripts/import-big-board.js <path/to/board.csv> [--year 2027]
//
// The year defaults to the first 4-digit 20xx in the filename. The JSON file
// is what fresh databases auto-seed from on deploy; on an existing database,
// use the admin "Player Ranks" tab (upload the same CSV) or hit
// POST /api/admin/import-prospects to apply the refreshed ranks.
//
// Accepted headers (case/spacing-insensitive):
//   rank | consensus_rank | overall | ovr
//   name | player | player_name | full_name
//   position | pos
//   school | college | team

import { readFileSync, writeFileSync } from 'fs';
import { basename, dirname, join, resolve } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));

function splitCsvLine(line) {
  const out = [];
  let cur = '';
  let q = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (q) {
      if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; }
      else if (ch === '"') q = false;
      else cur += ch;
    } else if (ch === '"') q = true;
    else if (ch === ',') { out.push(cur.trim()); cur = ''; }
    else cur += ch;
  }
  out.push(cur.trim());
  return out;
}

export function parseBoardCsv(text) {
  const lines = text.replace(/^﻿/, '').replace(/\r\n?/g, '\n').split('\n').filter((l) => l.trim());
  if (lines.length < 2) throw new Error('CSV needs a header row and at least one player');
  const headers = splitCsvLine(lines[0]).map((h) => h.toLowerCase().trim().replace(/[\s-]+/g, '_'));
  const idx = (aliases) => headers.findIndex((h) => aliases.includes(h));
  const iRank = idx(['rank', 'consensus_rank', 'overall', 'overall_rank', 'ovr']);
  const iName = idx(['name', 'player', 'player_name', 'full_name']);
  const iPos = idx(['position', 'pos']);
  const iSchool = idx(['school', 'college', 'team']);
  if (iRank < 0 || iName < 0 || iPos < 0) {
    throw new Error(`missing required column(s); found headers: ${headers.join(', ')}`);
  }

  const players = [];
  const seen = new Set();
  const problems = [];
  for (let i = 1; i < lines.length; i++) {
    const c = splitCsvLine(lines[i]);
    const name = (c[iName] || '').trim();
    const rank = Number.parseInt(c[iRank], 10);
    const position = (c[iPos] || '').trim().toUpperCase();
    if (!name || !Number.isInteger(rank) || !position) {
      problems.push(`line ${i + 1}: skipped (${lines[i].slice(0, 60)})`);
      continue;
    }
    const key = name.toLowerCase();
    if (seen.has(key)) {
      problems.push(`line ${i + 1}: duplicate name "${name}" skipped`);
      continue;
    }
    seen.add(key);
    players.push({ rank, name, position, school: iSchool >= 0 ? (c[iSchool] || '').trim() || null : null });
  }
  players.sort((a, b) => a.rank - b.rank);
  return { players, problems };
}

function main() {
  const args = process.argv.slice(2);
  const csvPath = args.find((a) => !a.startsWith('--'));
  if (!csvPath) {
    console.error('usage: node scripts/import-big-board.js <board.csv> [--year 2027]');
    process.exit(1);
  }
  const yi = args.indexOf('--year');
  const year = yi >= 0
    ? Number.parseInt(args[yi + 1], 10)
    : Number.parseInt(basename(csvPath).match(/20\d{2}/)?.[0], 10);
  if (!Number.isInteger(year)) {
    console.error('could not infer year from filename; pass --year YYYY');
    process.exit(1);
  }

  const { players, problems } = parseBoardCsv(readFileSync(resolve(csvPath), 'utf8'));
  const out = join(__dirname, '..', 'src', 'data', `prospects-${year}.json`);
  writeFileSync(out, JSON.stringify(players, null, 2) + '\n');

  const byPos = {};
  for (const p of players) byPos[p.position] = (byPos[p.position] || 0) + 1;
  console.log(`wrote ${players.length} prospects → ${out}`);
  console.log('by position:', Object.entries(byPos).map(([k, v]) => `${k} ${v}`).join(', '));
  if (problems.length) {
    console.warn(`${problems.length} row(s) skipped:`);
    for (const p of problems.slice(0, 20)) console.warn('  ' + p);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
