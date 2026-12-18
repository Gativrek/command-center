import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm, mkdir, readFile, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  normalize, loadSettings, saveSettings, resolveAppDataDir, resolveCliDataDir, DEFAULTS, APP_FOLDER, starterConfig,
} from '../lib/settings.js';
import { buildState } from '../lib/derive.js';

async function tempDir(t) {
  const dir = await mkdtemp(join(tmpdir(), 'cc-settings-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

test('normalize fills defaults and drops values of the wrong type', () => {
  const s = normalize({
    dataDir: '', claude: { command: 42, useCc: false, timeoutSec: -1 },
    workloadWarn: 'many', heatmapAuthorEmails: ['a@b.c', 3, ''],
    windowBounds: { x: 1, y: 2, width: 0, height: 5 },
  });
  assert.equal(s.dataDir, DEFAULTS.dataDir);
  assert.deepEqual(s.claude, { command: 'claude', useCc: false, timeoutSec: 300 });
  assert.equal(s.workloadWarn, 3);
  assert.deepEqual(s.heatmapAuthorEmails, ['a@b.c']);
  assert.equal(s.windowBounds, undefined);
});

test('normalize keeps valid window bounds', () => {
  const s = normalize({ windowBounds: { x: -5, y: 10, width: 800, height: 600, maximized: true } });
  assert.deepEqual(s.windowBounds, { x: -5, y: 10, width: 800, height: 600, maximized: true });
});

test('load of a missing or corrupt file gives defaults and exists: false', async (t) => {
  const ud = await tempDir(t);
  assert.equal((await loadSettings(ud)).exists, false);
  await writeFile(join(ud, 'settings.json'), '{bad');
  const r = await loadSettings(ud);
  assert.equal(r.exists, false);
  assert.equal(r.corrupt, true);
  assert.equal(r.settings.workloadWarn, 3);
});

test('a corrupt settings.json is copied aside before defaults replace it', async (t) => {
  const base = await tempDir(t);
  const ud = join(base, 'ud');
  const def = join(base, 'data');
  await mkdir(ud);
  await mkdir(def);
  await writeFile(join(def, 'config.json'), '{}');
  const original = '{"dataDir": "D:/mine", "heatmapAuthorEmails": ["me@example.com"],';
  await writeFile(join(ud, 'settings.json'), original);

  assert.deepEqual(await resolveAppDataDir(ud, { defaultDir: def }), { dataDir: def, needsSetup: false });
  const kept = (await readdir(ud)).filter((f) => f.startsWith('settings.json.corrupt-'));
  assert.equal(kept.length, 1, 'one copy, even though settings were loaded twice');
  assert.equal(await readFile(join(ud, kept[0]), 'utf8'), original);
  assert.equal((await loadSettings(ud)).settings.dataDir, def, 'then replaced with a working file');
});

test('save merges a patch, including nested claude settings', async (t) => {
  const ud = join(await tempDir(t), 'nested', 'userData');
  await saveSettings(ud, { workloadWarn: 4 });
  const s = await saveSettings(ud, { claude: { timeoutSec: 60 } });
  assert.equal(s.workloadWarn, 4);
  assert.deepEqual(s.claude, { command: 'claude', useCc: true, timeoutSec: 60 });
  assert.ok((await readFile(join(ud, 'settings.json'), 'utf8')).endsWith('}\n'));
});

test('first run uses the default folder silently when it has config.json', async (t) => {
  const base = await tempDir(t);
  const ud = join(base, 'ud');
  const def = join(base, 'data');
  await mkdir(def);
  await writeFile(join(def, 'config.json'), '{}');
  assert.deepEqual(await resolveAppDataDir(ud, { defaultDir: def }), { dataDir: def, needsSetup: false });
  assert.equal((await loadSettings(ud)).settings.dataDir, def, 'recorded in settings.json');
});

test('first run without config.json in the default folder needs setup', async (t) => {
  const base = await tempDir(t);
  const r = await resolveAppDataDir(join(base, 'ud'), { defaultDir: join(base, 'nothing') });
  assert.deepEqual(r, { dataDir: null, needsSetup: true });
});

test('a saved dataDir without config.json needs setup and names the missing folder', async (t) => {
  const base = await tempDir(t);
  const ud = join(base, 'ud');
  await saveSettings(ud, { dataDir: join(base, 'gone') });
  const r = await resolveAppDataDir(ud, { defaultDir: join(base, 'nothing') });
  assert.equal(r.needsSetup, true);
  assert.equal(r.missing, join(base, 'gone'));
});

test('cli data folder: env, then settings.json, then fallback', async (t) => {
  const appdata = await tempDir(t);
  const env = { APPDATA: appdata };
  assert.equal(await resolveCliDataDir({ env, fallback: 'FALLBACK' }), 'FALLBACK');
  await saveSettings(join(appdata, APP_FOLDER), { dataDir: 'D:/from-settings' });
  assert.equal(await resolveCliDataDir({ env, fallback: 'FALLBACK' }), 'D:/from-settings');
  assert.equal(await resolveCliDataDir({ env: { ...env, CC_DATA_DIR: 'E:/env' }, fallback: 'FALLBACK' }), 'E:/env');
});

test('checkSettingsPatch cleans good values and refuses bad ones with a message', async () => {
  const { checkSettingsPatch } = await import('../lib/settings.js');
  assert.deepEqual(checkSettingsPatch({
    dataDir: 'C:\\Data\\cc\\', claude: { command: ' claude ', useCc: false, timeoutSec: 120 }, workloadWarn: 4,
    heatmapAuthorEmails: [' me@x.com ', '', 'me@x.com', 'other@y.org'],
  }), {
    dataDir: 'C:/Data/cc', claude: { command: 'claude', useCc: false, timeoutSec: 120 }, workloadWarn: 4,
    heatmapAuthorEmails: ['me@x.com', 'other@y.org'],
  });
  const bad = [
    [{ dataDir: 'relative/path' }, /full path/],
    [{ claude: { command: 'claude & calc' } }, /shell characters/],
    [{ claude: { command: '' } }, /command name/],
    [{ claude: { timeoutSec: 5 } }, /10 to 3600/],
    [{ claude: { useCc: 'yes' } }, /on or off/],
    [{ claude: { other: 1 } }, /can't be set/],
    [{ workloadWarn: 0 }, /1 to 50/],
    [{ heatmapAuthorEmails: ['not an email'] }, /email address/],
    [{ windowBounds: {} }, /can't be set/],
  ];
  for (const [patch, re] of bad) assert.throws(() => checkSettingsPatch(patch), (err) => err.code === 'SETTINGS' && re.test(err.message), JSON.stringify(patch));
});

test('a new data folder starts with one track root, or none', async () => {
  assert.deepEqual(starterConfig('C:\\Users\\me\\Code\\').roots, [{ path: 'C:/Users/me/Code', label: 'Code', mode: 'track' }]);
  const empty = starterConfig(null);
  assert.deepEqual(empty.roots, []);
  assert.deepEqual([empty.repos, empty.stalls, empty.github.enabled], [[], [], false]);
  // The app can build its state from the starter with no root at all.
  const state = await buildState(empty);
  assert.deepEqual([state.repos.length, state.undeclared.length, state.lastMile.length], [0, 0, 0]);
});
