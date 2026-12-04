#!/usr/bin/env node
// `npm run state`: print the derived state as JSON and exit (replaces
// `server.js --print`). Runs without Electron. The data folder comes from
// CC_DATA_DIR, then settings.json, then this folder (SPECS 3.1).
//
// `npm run state -- --heatmap` prints the heatmap totals and today's All and
// Public counts instead (SPECS 2.1). It reads git directly and neither reads
// nor writes the app's heatmap cache.
//
// `npm run state -- --roadmap <folder> [file]` prints the roadmap's phases with
// their tick dates (SPECS 7), read from git without the app's cache. The file
// defaults to ROADMAP.md.

import { join } from 'node:path';
import { buildState } from './lib/derive.js';
import { read } from './lib/store.js';
import { resolveCliDataDir, defaultUserDataDir, loadSettings } from './lib/settings.js';
import { buildHeatmap, resolveAuthorEmails } from './lib/heatmap.js';
import { localToday } from './lib/dates.js';
import { loadRoadmap } from './lib/roadmap.js';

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

async function roadmapSummary(folder, file = 'ROADMAP.md') {
  const r = await loadRoadmap(folder.replace(/\\/g, '/'), file);
  if (r.error) throw new Error(r.error);
  return {
    file, history: r.history,
    phases: r.phases.map((p) => ({
      title: p.title, group: p.group, status: p.status, start: p.start, end: p.end, undated: p.undated,
      checked: p.items.filter((i) => i.checked).length, total: p.items.length,
    })),
  };
}

try {
  const i = process.argv.indexOf('--roadmap');
  if (i >= 0) {
    if (!process.argv[i + 1]) throw new Error('Usage: npm run state -- --roadmap <folder> [file]');
    console.log(JSON.stringify(await roadmapSummary(process.argv[i + 1], process.argv[i + 2]), null, 2));
    process.exit();
  }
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
