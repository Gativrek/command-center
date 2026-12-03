import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { watchDataDir } from '../lib/watch.js';
import { write } from '../lib/store.js';
import { tempDir } from './helpers/repo.js';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function setup(t) {
  const dir = await tempDir(t, 'cc-watch-');
  const calls = [];
  const w = watchDataDir(dir, (names) => calls.push(names.sort()), { delay: 100 });
  t.after(() => w.close());
  await wait(50);   // let the watcher attach
  return { dir, calls, w };
}

test('a write to config.json gives one call', async (t) => {
  const { dir, calls } = await setup(t);
  await writeFile(join(dir, 'config.json'), '{}');
  await wait(400);
  assert.deepEqual(calls, [['config.json']]);
});

test('an atomic store.write gives one call, not one per temp file event', async (t) => {
  const { dir, calls } = await setup(t);
  await write(join(dir, 'projects.json'), { version: 1 }, null);
  await wait(400);
  assert.deepEqual(calls, [['projects.json']]);
});

test('rapid writes to both files collapse into one call naming both', async (t) => {
  const { dir, calls } = await setup(t);
  for (let i = 0; i < 5; i++) {
    await writeFile(join(dir, 'config.json'), `{"n":${i}}`);
    await writeFile(join(dir, 'projects.json'), `{"n":${i}}`);
    await wait(20);
  }
  await wait(400);
  assert.deepEqual(calls, [['config.json', 'projects.json']]);
});

test('other files are ignored', async (t) => {
  const { dir, calls } = await setup(t);
  await writeFile(join(dir, 'notes.json'), '{}');
  await writeFile(join(dir, 'config.json.bak'), '{}');
  await wait(400);
  assert.deepEqual(calls, []);
});

test('nothing fires after close', async (t) => {
  const { dir, calls, w } = await setup(t);
  await writeFile(join(dir, 'config.json'), '{}');
  w.close();
  await wait(400);
  assert.deepEqual(calls, []);
});

test('a missing folder reports an error instead of throwing', async (t) => {
  const dir = await tempDir(t, 'cc-watch-');
  let error = null;
  const w = watchDataDir(join(dir, 'nope'), () => {}, { onError: (e) => { error = e; } });
  w.close();
  assert.ok(error);
});
