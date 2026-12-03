#!/usr/bin/env node
// `npm run state`: print the derived state as JSON and exit (replaces
// `server.js --print`). Runs without Electron. The data folder comes from
// CC_DATA_DIR, then settings.json, then this folder (SPECS 3.1).

import { join } from 'node:path';
import { buildState } from './lib/derive.js';
import { read } from './lib/store.js';
import { resolveCliDataDir } from './lib/settings.js';

try {
  const dataDir = await resolveCliDataDir();
  const { data: cfg, version } = await read(join(dataDir, 'config.json'));
  if (version === null) throw new Error(`No config.json in ${dataDir}.`);
  console.log(JSON.stringify(await buildState(cfg), null, 2));
} catch (err) {
  console.error(err.message);
  process.exitCode = 1;
}
