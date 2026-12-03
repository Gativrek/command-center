// settings.json and data-folder resolution (SPECS 3.1, 10).
//
// No Electron imports: main.js passes in app.getPath('userData'), and cli.js
// computes the same folder from %APPDATA% so both find the same settings.json.

import { join, dirname } from 'node:path';
import { existsSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { read, writeAtomic, serialize } from './store.js';

export const APP_FOLDER = 'Command Center';
export const DEFAULT_DATA_DIR = 'C:/Data/Claude/command-center';

export const DEFAULTS = Object.freeze({
  dataDir: DEFAULT_DATA_DIR,
  claude: Object.freeze({ command: 'claude', useCc: true, timeoutSec: 300 }),
  workloadWarn: 3,
  heatmapAuthorEmails: Object.freeze([]),
});

/** Where Electron keeps userData for this app; usable without Electron. */
export function defaultUserDataDir(env = process.env) {
  return env.APPDATA ? join(env.APPDATA, APP_FOLDER) : null;
}

export function settingsPath(userDataDir) {
  return join(userDataDir, 'settings.json');
}

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const nonEmptyString = (v) => typeof v === 'string' && v.trim() !== '';

function validBounds(b) {
  return isObj(b) && ['x', 'y', 'width', 'height'].every((k) => Number.isFinite(b[k]))
    && b.width > 0 && b.height > 0;
}

/**
 * Merge raw settings over the defaults, keeping only values of the right type.
 * A bad value falls back to its default rather than failing the whole file:
 * settings are preferences, and a typo in one shouldn't lock the app.
 */
export function normalize(raw) {
  const r = isObj(raw) ? raw : {};
  const c = isObj(r.claude) ? r.claude : {};
  const out = {
    dataDir: nonEmptyString(r.dataDir) ? r.dataDir : DEFAULTS.dataDir,
    claude: {
      command: nonEmptyString(c.command) ? c.command : DEFAULTS.claude.command,
      useCc: typeof c.useCc === 'boolean' ? c.useCc : DEFAULTS.claude.useCc,
      timeoutSec: Number.isInteger(c.timeoutSec) && c.timeoutSec > 0 ? c.timeoutSec : DEFAULTS.claude.timeoutSec,
    },
    workloadWarn: Number.isInteger(r.workloadWarn) && r.workloadWarn > 0 ? r.workloadWarn : DEFAULTS.workloadWarn,
    heatmapAuthorEmails: Array.isArray(r.heatmapAuthorEmails)
      ? r.heatmapAuthorEmails.filter(nonEmptyString)
      : [...DEFAULTS.heatmapAuthorEmails],
  };
  if (validBounds(r.windowBounds)) out.windowBounds = { ...r.windowBounds, maximized: r.windowBounds.maximized === true };
  return out;
}

/**
 * Load settings. Returns { settings, exists }. A missing or unreadable file
 * gives the defaults with exists: false.
 */
export async function loadSettings(userDataDir) {
  try {
    const { data, version } = await read(settingsPath(userDataDir));
    return { settings: normalize(data), exists: version !== null };
  } catch {
    return { settings: normalize(null), exists: false };
  }
}

/** Merge `patch` into the stored settings and save. Returns the new settings. */
export async function saveSettings(userDataDir, patch) {
  const { settings } = await loadSettings(userDataDir);
  const next = normalize({ ...settings, ...patch, claude: { ...settings.claude, ...(patch.claude || {}) } });
  await mkdir(userDataDir, { recursive: true });
  await writeAtomic(settingsPath(userDataDir), Buffer.from(serialize(next), 'utf8'));
  return next;
}

export const hasConfig = (dir) => existsSync(join(dir, 'config.json'));

/**
 * Decide the data folder at app start (SPECS 3.1).
 *   - settings.json exists and its dataDir has config.json → use it;
 *   - no settings.json, but the default folder has config.json → use the
 *     default silently (and record it);
 *   - otherwise → { dataDir: null, needsSetup: true }: show the setup screen.
 */
export async function resolveAppDataDir(userDataDir, { defaultDir = DEFAULT_DATA_DIR } = {}) {
  const { settings, exists } = await loadSettings(userDataDir);
  if (exists) {
    return hasConfig(settings.dataDir)
      ? { dataDir: settings.dataDir, needsSetup: false }
      : { dataDir: null, needsSetup: true, missing: settings.dataDir };
  }
  if (hasConfig(defaultDir)) {
    await saveSettings(userDataDir, { dataDir: defaultDir });
    return { dataDir: defaultDir, needsSetup: false };
  }
  return { dataDir: null, needsSetup: true };
}

const HERE = dirname(dirname(fileURLToPath(import.meta.url)));

/**
 * Data folder for cli.js: env CC_DATA_DIR, then settings.json, then the folder
 * containing cli.js (the repository, in development).
 */
export async function resolveCliDataDir({ env = process.env, fallback = HERE } = {}) {
  if (nonEmptyString(env.CC_DATA_DIR)) return env.CC_DATA_DIR;
  const userData = defaultUserDataDir(env);
  if (userData) {
    const { settings, exists } = await loadSettings(userData);
    if (exists) return settings.dataDir;
  }
  return fallback;
}
