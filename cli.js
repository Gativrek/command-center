#!/usr/bin/env node
// `npm run state`: print the derived state as JSON and exit (replaces
// `server.js --print`). Runs without Electron. The data folder comes from
// CC_DATA_DIR, then settings.json, then this folder (SPECS 3.1).
//
// `npm run state -- --heatmap` prints the heatmap totals and today's All and
// Public counts instead (SPECS 2.1). It reads git directly and neither reads
// nor writes the app's heatmap cache.

import { join } from 'node:path';
import { buildState } from './lib/derive.js';
import { read } from './lib/store.js';
import { resolveCliDataDir, defaultUserDataDir, loadSettings } from './lib/settings.js';
import { buildHeatmap, resolveAuthorEmails } from './lib/heatmap.js';
import { localToday } from './lib/dates.js';

async function heatmapSummary(state) {
  const userData = defaultUserDataDir();
  const { settings } = userData ? await loadSettings(userData) : { settings: { heatmapAuthorEmails: [] } };
  const { emails, source } = await resolveAuthorEmails(settings.heatmapAuthorEmails);
  const today = localToday();
  const { heatmap, stats } = await buildHeatmap({ state, emails, today, cache: null });
  const todayCell = heatmap.days.find((d) => d.date === today);
  return {
    range: { start: heatmap.start, end: heatmap.end, today },
    authors: { emails, source },
    repos: stats,
    today: { all: todayCell.all, public: todayCell.public },
    totals: heatmap.totals,
  };
}

try {
  const dataDir = await resolveCliDataDir();
  const { data: cfg, version } = await read(join(dataDir, 'config.json'));
  if (version === null) throw new Error(`No config.json in ${dataDir}.`);
  const state = await buildState(cfg);
  const out = process.argv.includes('--heatmap') ? await heatmapSummary(state) : state;
  console.log(JSON.stringify(out, null, 2));
} catch (err) {
  console.error(err.message);
  process.exitCode = 1;
}
