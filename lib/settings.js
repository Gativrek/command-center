// settings.json and data-folder resolution (SPECS 3.1, 10).
//
// No Electron imports: main.js passes in app.getPath('userData'), and cli.js
// computes the same folder from %APPDATA% so both find the same settings.json.

import { join, dirname } from 'node:path';
import { existsSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { read, readBytes, writeAtomic, serialize, versionOf } from './store.js';

export const APP_FOLDER = 'Command Center';
export const DEFAULT_DATA_DIR = 'C:/Data/Claude/command-center';

export const DEFAULTS = Object.freeze({
  dataDir: DEFAULT_DATA_DIR,
  claude: Object.freeze({ command: 'claude', useCc: true, timeoutSec: 300 }),
  workloadWarn: 3,
  heatmapAuthorEmails: Object.freeze([]),
  artworkDir: null,
  artworkMinutes: 10,
  skyMotion: true,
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
    artworkDir: nonEmptyString(r.artworkDir) ? r.artworkDir : null,
    artworkMinutes: Number.isInteger(r.artworkMinutes) && r.artworkMinutes >= 1 && r.artworkMinutes <= 60 ? r.artworkMinutes : DEFAULTS.artworkMinutes,
    skyMotion: typeof r.skyMotion === 'boolean' ? r.skyMotion : DEFAULTS.skyMotion,
  };
  // When the app was last opened (SPECS 8.7). Written by main, not by the Settings view.
  if (typeof r.lastSeen === 'string' && !Number.isNaN(Date.parse(r.lastSeen))) out.lastSeen = r.lastSeen;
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
    // The file is there but isn't valid JSON. The next save would replace it
    // with defaults, so keep a copy first. The app starts even if this fails.
    await keepCorrupt(settingsPath(userDataDir));
    return { settings: normalize(null), exists: false, corrupt: true };
  }
}

// Contents already copied in this run, so repeated loads don't pile up copies.
const keptCorrupt = new Set();

async function keepCorrupt(path) {
  try {
    const bytes = await readBytes(path);
    if (!bytes) return;
    const id = `${path}\n${versionOf(bytes)}`;
    if (keptCorrupt.has(id)) return;
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    await writeAtomic(`${path}.corrupt-${stamp}`, bytes);
    keptCorrupt.add(id);
  } catch {
    // Keeping the copy is best effort.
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
 * The config.json a new data folder starts with (SPECS 3.1): one track root
 * when the user picked a code folder, otherwise none, and nothing declared.
 */
export function starterConfig(codeDir = null) {
  const path = nonEmptyString(codeDir) ? codeDir.replace(/\\/g, '/').replace(/\/+$/, '') : null;
  return {
    roots: path ? [{ path, label: path.split('/').pop() || path, mode: 'track' }] : [],
    github: { enabled: false, user: '' },
    repos: [],
    stalls: [],
  };
}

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

export class SettingsError extends Error {
  constructor(message) {
    super(message);
    this.code = 'SETTINGS';
  }
}

const EMAIL = /^[^\s@]+@[^\s@]+$/;

/**
 * Check a patch from the Settings view (SPECS 10). Unlike normalize(), which
 * forgives a hand-edited file, this refuses a bad value with a message, so
 * nothing is saved. Returns the cleaned patch.
 */
export function checkSettingsPatch(patch) {
  if (!isObj(patch)) throw new SettingsError('Expected settings.');
  const out = {};
  for (const key of Object.keys(patch)) {
    if (!['dataDir', 'claude', 'workloadWarn', 'heatmapAuthorEmails', 'artworkDir', 'artworkMinutes', 'skyMotion'].includes(key)) throw new SettingsError(`"${key}" can't be set here.`);
  }
  if ('dataDir' in patch) {
    const d = typeof patch.dataDir === 'string' ? patch.dataDir.trim().replace(/\\/g, '/').replace(/\/+$/, '') : '';
    if (!/^[A-Za-z]:\//.test(d)) throw new SettingsError('Data folder must be a full path, like C:/Data/Claude/command-center.');
    out.dataDir = d;
  }
  if ('artworkDir' in patch) {
    if (patch.artworkDir === null || patch.artworkDir === '') {
      out.artworkDir = null;
    } else {
      const d = typeof patch.artworkDir === 'string' ? patch.artworkDir.trim().replace(/\\/g, '/').replace(/\/+$/, '') : '';
      if (!/^[A-Za-z]:\//.test(d)) throw new SettingsError('Artwork folder must be a full path, like C:/Users/you/Pictures/Art.');
      out.artworkDir = d;
    }
  }
  if ('artworkMinutes' in patch) {
    if (!Number.isInteger(patch.artworkMinutes) || patch.artworkMinutes < 1 || patch.artworkMinutes > 60) throw new SettingsError('Artwork rotation must be a whole number of minutes from 1 to 60.');
    out.artworkMinutes = patch.artworkMinutes;
  }
  if ('skyMotion' in patch) {
    if (typeof patch.skyMotion !== 'boolean') throw new SettingsError('Expected on or off for the sky.');
    out.skyMotion = patch.skyMotion;
  }
  if ('claude' in patch) {
    const c = patch.claude;
    if (!isObj(c)) throw new SettingsError('Expected Claude settings.');
    out.claude = {};
    for (const key of Object.keys(c)) {
      if (!['command', 'useCc', 'timeoutSec'].includes(key)) throw new SettingsError(`"claude.${key}" can't be set here.`);
    }
    if ('command' in c) {
      const cmd = typeof c.command === 'string' ? c.command.trim() : '';
      if (!cmd || cmd.length > 260 || /[\r\n"%^&|<>]/.test(cmd)) throw new SettingsError('Claude command must be a command name or a full path, without quotes or shell characters.');
      out.claude.command = cmd;
    }
    if ('useCc' in c) {
      if (typeof c.useCc !== 'boolean') throw new SettingsError('Use /cc must be on or off.');
      out.claude.useCc = c.useCc;
    }
    if ('timeoutSec' in c) {
      if (!Number.isInteger(c.timeoutSec) || c.timeoutSec < 10 || c.timeoutSec > 3600) throw new SettingsError('Timeout must be a whole number of seconds from 10 to 3600.');
      out.claude.timeoutSec = c.timeoutSec;
    }
  }
  if ('workloadWarn' in patch) {
    if (!Number.isInteger(patch.workloadWarn) || patch.workloadWarn < 1 || patch.workloadWarn > 50) throw new SettingsError('Workload warning must be a whole number from 1 to 50.');
    out.workloadWarn = patch.workloadWarn;
  }
  if ('heatmapAuthorEmails' in patch) {
    const list = patch.heatmapAuthorEmails;
    if (!Array.isArray(list) || !list.every((e) => typeof e === 'string')) throw new SettingsError('Author emails must be a list.');
    const emails = [...new Set(list.map((e) => e.trim()).filter(Boolean))];
    const bad = emails.find((e) => !EMAIL.test(e));
    if (bad) throw new SettingsError(`"${bad}" doesn't look like an email address.`);
    out.heatmapAuthorEmails = emails;
  }
  return out;
}
