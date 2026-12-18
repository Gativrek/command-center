// Electron main process (SPECS 2). Window, app:// scheme, IPC.
//
// The renderer gets no Node access: contextIsolation and sandbox on,
// nodeIntegration off, and everything it may do goes through preload.cjs.
// Nothing here writes to git or inside a project folder; the only files this
// process writes are config.json (via the decide/undo rules) and settings.json.

import { app, BrowserWindow, ipcMain, protocol, shell, dialog, screen, Menu, nativeTheme, session } from 'electron';
import { join, dirname, basename, resolve, relative, isAbsolute, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { readFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';

import { buildState, mapLimit, CONCURRENCY } from './lib/derive.js';
import { sinceLine } from './lib/since.js';
import { readProject, git as runGit } from './lib/git.js';
import {
  validate, emptyProjects, createProject, updateProject, moveProject, deleteProject, ignoreFolder, projectDot, suggestions,
  addMilestone, updateMilestone, deleteMilestone, setMilestoneDone, ProjectError,
} from './lib/projects.js';
import { listDocs, listRoadmapChoices, firstFile, ROADMAP_PATHS, readDoc, resolveDoc, DocPathError } from './lib/docs.js';
import { read, write, writeAtomic, serialize, ConflictError } from './lib/store.js';
import { buildHeatmap, resolveAuthorEmails } from './lib/heatmap.js';
import { watchDataDir } from './lib/watch.js';
import { loadRoadmap, parse as parseRoadmap } from './lib/roadmap.js';
import { nextSteps, timelineLanes, workloadWeeks, calendarMonth } from './lib/overview.js';
import { localToday, isISODate } from './lib/dates.js';
import { applyDecide, applyUndo, DecisionError } from './lib/decisions.js';
import {
  APP_FOLDER, DEFAULT_DATA_DIR, loadSettings, saveSettings, resolveAppDataDir, hasConfig, checkSettingsPatch, SettingsError, starterConfig,
} from './lib/settings.js';
import {
  resolveCommand, buildArgs, inAppPrompt, buildStdin, runTurn, parseResult, snapshot, checkTurn, undoTurn, quoteForCmd, ClaudeError,
} from './lib/claude.js';
import { listArtwork, artworkFile } from './lib/artwork.js';
import { randomUUID } from 'node:crypto';
import { execFile } from 'node:child_process';

const HERE = dirname(fileURLToPath(import.meta.url));
const PUBLIC = join(HERE, 'public');
const APP_ORIGIN = 'app://cc';

// art: serves images from the artwork folder the owner picks (read-only, images only).
const CSP = "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: art:";

// Vendor files the renderer may load (SPECS 2.2). Nothing else from
// node_modules is reachable.
const VENDOR = {
  '/vendor/marked.js': join(HERE, 'node_modules/marked/lib/marked.esm.js'),
  '/vendor/dompurify.js': join(HERE, 'node_modules/dompurify/dist/purify.es.mjs'),
};

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

// Development aid: CC_HIDDEN=1 (unpackaged only) runs without ever showing a
// window, with its own userData, so it neither shares the single-instance lock
// with nor focuses a copy of the app that is open. Used for automated checks.
const HIDDEN = process.env.CC_HIDDEN === '1' && !app.isPackaged;

// userData must be fixed before 'ready'. Pin it to %APPDATA%/Command Center in
// dev and packaged builds alike, so cli.js finds the same settings.json.
app.setPath('userData', HIDDEN ? join(tmpdir(), 'command-center-hidden') : join(app.getPath('appData'), APP_FOLDER));
app.setAppUserModelId('io.github.gativrek.commandcenter');

protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true } },
  { scheme: 'art', privileges: { standard: true, secure: true } },
]);

let win = null;
let dataDir = null;   // null until resolved; the renderer shows setup meanwhile
let setupInfo = { needsSetup: true };

const userData = () => app.getPath('userData');
const configPath = () => join(dataDir, 'config.json');

/* ── app:// ────────────────────────────────────────────────────────────── */

function insideDir(dir, path) {
  const rel = relative(dir, path);
  return rel !== '' && !rel.startsWith('..') && !isAbsolute(rel);
}

async function serveApp(request) {
  const url = new URL(request.url);
  if (url.host !== 'cc' || request.method !== 'GET') return new Response('Not found', { status: 404 });

  const pathname = decodeURIComponent(url.pathname);
  let file = VENDOR[pathname];
  if (!file) {
    file = resolve(PUBLIC, `.${pathname === '/' ? '/index.html' : pathname}`);
    if (!insideDir(PUBLIC, file)) return new Response('Not found', { status: 404 });
  }
  try {
    const body = await readFile(file);
    return new Response(body, {
      headers: {
        'content-type': TYPES[extname(file)] || 'application/octet-stream',
        'content-security-policy': CSP,
        'cache-control': 'no-store',
      },
    });
  } catch {
    return new Response('Not found', { status: 404 });
  }
}

/* ── art:// ─────────────────────────────────────────────────────────────
   The artwork folder's own images, read-only (SPECS 4.1). art://img/<name>. */

async function serveArt(request) {
  const url = new URL(request.url);
  if (url.host !== 'img' || request.method !== 'GET') return new Response('Not found', { status: 404 });
  const { settings } = await loadSettings(userData());
  const file = artworkFile(settings.artworkDir, url.pathname);
  if (!file) return new Response('Not found', { status: 404 });
  try {
    return new Response(await readFile(file.path), { headers: { 'content-type': file.type, 'cache-control': 'no-store' } });
  } catch {
    return new Response('Not found', { status: 404 });
  }
}

/* ── Window ────────────────────────────────────────────────────────────── */

const DEFAULT_SIZE = { width: 1280, height: 880 };

// Saved bounds are used only if they still land on a connected display, so a
// window last seen on an unplugged monitor doesn't open off-screen.
function onScreen(b) {
  return screen.getAllDisplays().some(({ workArea: a }) =>
    b.x < a.x + a.width - 80 && b.x + b.width > a.x + 80 && b.y >= a.y - 10 && b.y < a.y + a.height - 80);
}

async function createWindow() {
  const { settings } = await loadSettings(userData());
  const saved = settings.windowBounds && onScreen(settings.windowBounds) ? settings.windowBounds : null;

  win = new BrowserWindow({
    ...(saved ? { x: saved.x, y: saved.y, width: saved.width, height: saved.height } : DEFAULT_SIZE),
    minWidth: 720,
    minHeight: 520,
    show: false,
    title: 'Command Center',
    icon: join(HERE, 'assets/command-center.ico'),
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#14181a' : '#e7ebe9',
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(HERE, 'preload.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webSecurity: true,
      spellcheck: false,
      offscreen: HIDDEN,   // hidden runs still paint, so they can be screenshotted
    },
  });

  win.once('ready-to-show', () => {
    if (HIDDEN) return;
    if (saved?.maximized) win.maximize();
    win.show();
  });

  // Save bounds before the window goes away: hold the close until the write lands.
  let boundsSaved = false;
  win.on('close', (event) => {
    if (boundsSaved) return;
    event.preventDefault();
    const b = win.getNormalBounds();
    saveSettings(userData(), { windowBounds: { ...b, maximized: win.isMaximized() } })
      .catch(() => {})
      .finally(() => { boundsSaved = true; win.close(); });
  });
  win.on('closed', () => { win = null; });

  // Dev convenience: F12 toggles DevTools when running unpackaged.
  if (!app.isPackaged) {
    win.webContents.on('before-input-event', (event, input) => {
      if (input.type === 'keyDown' && input.key === 'F12') win.webContents.toggleDevTools();
    });
  }

  await win.loadURL(`${APP_ORIGIN}/index.html`);
}

/* ── Navigation lockdown ───────────────────────────────────────────────── */

function openIfHttps(url) {
  try {
    if (new URL(url).protocol === 'https:') shell.openExternal(url);
  } catch { /* not a URL: ignore */ }
}

app.on('web-contents-created', (_e, contents) => {
  contents.on('will-navigate', (event, url) => {
    if (fromApp({ url })) return;   // the app's own pages (a reload) are fine
    event.preventDefault();
    openIfHttps(url);
  });
  contents.on('will-redirect', (event) => event.preventDefault());
  contents.setWindowOpenHandler(({ url }) => {
    openIfHttps(url);
    return { action: 'deny' };
  });
  contents.on('will-attach-webview', (event) => event.preventDefault());
});

/* ── IPC ───────────────────────────────────────────────────────────────── */

// Node's URL gives custom schemes an origin of "null", so compare the parts.
function fromApp(frame) {
  try {
    const u = new URL(frame.url);
    return u.protocol === 'app:' && u.host === 'cc';
  } catch {
    return false;
  }
}

// Every handler returns { ok, value } or { ok: false, error, code }, so error
// messages reach the renderer intact instead of Electron's wrapped text.
function handle(channel, fn) {
  ipcMain.handle(channel, async (event, args) => {
    if (!fromApp(event.senderFrame)) {
      return { ok: false, error: 'Refused: unknown sender.', code: 'SENDER' };
    }
    try {
      return { ok: true, value: await fn(args) };
    } catch (err) {
      const code = err instanceof ConflictError ? 'CONFLICT'
        : err instanceof DecisionError ? 'DECISION'
          : err instanceof ProjectError ? 'PROJECT'
            : err instanceof DocPathError ? 'DOC'
          : err.code || 'ERROR';
      return { ok: false, error: err.message, code };
    }
  });
}

function requireDataDir() {
  if (!dataDir) throw Object.assign(new Error('No data folder chosen yet.'), { code: 'SETUP' });
}

async function readConfig() {
  requireDataDir();
  const r = await read(configPath());
  if (r.version === null) throw Object.assign(new Error(`No config.json in ${dataDir}.`), { code: 'SETUP' });
  return r;
}

// One state build serves every caller that asks while it runs: the Shipping
// view and the heatmap both need it on each refresh, and git is the slow part.
let stateRun = null;
function sharedState() {
  stateRun ||= readConfig().then(({ data }) => buildState(data)).then(withShipDates).finally(() => { stateRun = null; });
  return stateRun;
}

// Ship dates for the shelf (SPECS 5.6). Git can't say when something shipped,
// so the app notes the day a Last mile title turns up published. Kept in
// userData/cache; without that file the shelf simply shows no dates.
const shelfHistoryPath = () => join(userData(), 'cache', 'shelf-history.json');
async function withShipDates(state) {
  const history = await read(shelfHistoryPath()).then((r) => r.data || {}, () => ({}));
  const shipped = { ...(history.shipped || {}) };
  const before = new Set(history.lastMile || []);
  const today = localToday();
  for (const book of state.proof.shelf) if (before.has(book.name) && !shipped[book.name]) shipped[book.name] = today;
  const lastMile = state.lastMile.map((m) => m.title);
  if (JSON.stringify({ lastMile, shipped }) !== JSON.stringify({ lastMile: history.lastMile || [], shipped: history.shipped || {} })) {
    try {
      await mkdir(dirname(shelfHistoryPath()), { recursive: true });
      await writeAtomic(shelfHistoryPath(), Buffer.from(JSON.stringify({ lastMile, shipped }), 'utf8'));
    } catch { /* the cache is optional */ }
  }
  for (const book of state.proof.shelf) book.shippedOn = shipped[book.name] || null;
  return state;
}

// Since you were last here (SPECS 8.7). previousSeen is read once at start,
// before this launch is recorded; the line is worked out once per launch.
let previousSeen = null;
let sinceRun = null;
async function computeSince() {
  if (!previousSeen) return { line: null };
  const state = await sharedState();
  const list = [...state.repos, ...state.watched].filter((r) => r.git?.isRepo);
  const repos = await mapLimit(list, CONCURRENCY, async (r) => ({
    name: r.name,
    commits: Number(await runGit(r.git.path, ['rev-list', '--count', `--since=${previousSeen}`, 'HEAD'])) || 0,
  }));
  const seenDay = localToday(new Date(previousSeen));
  const ticks = [];
  const { data } = await readProjects().catch(() => ({ data: null }));
  for (const p of data?.projects || []) {
    if (p.archived || !p.folder || !p.roadmap) continue;
    const roadmap = await roadmapFor(p).catch(() => null);
    const count = (roadmap?.phases || []).flatMap((ph) => ph.items).filter((i) => i.checked && i.date && i.date > seenDay).length;
    ticks.push({ project: p.name, count });
  }
  return { line: sinceLine(previousSeen, { repos, ticks }) };
}
handle('cc:since.get', () => (sinceRun ||= computeSince().catch(() => ({ line: null }))));

handle('cc:state.get', () => sharedState());

// Heatmap (SPECS 8.6). Cached per repo by HEAD sha in userData/cache (3.6);
// a cache that can't be read or written only costs a slower load.
const heatCachePath = () => join(userData(), 'cache', 'heatmap.json');
let heatRun = null;

async function computeHeatmap() {
  const state = await sharedState();
  const { settings } = await loadSettings(userData());
  const { emails } = await resolveAuthorEmails(settings.heatmapAuthorEmails);
  const cache = await read(heatCachePath()).then((r) => r.data, () => null);
  // Project folders outside every root count too (heatmapRepos de-duplicates).
  const projects = await readProjects().catch(() => ({ data: null }));
  const extraFolders = (projects.data?.projects || []).map((p) => p.folder).filter(Boolean);
  const { heatmap, cache: next, stats } = await buildHeatmap({ state, emails, cache, extraFolders, today: localToday() });
  try {
    await mkdir(dirname(heatCachePath()), { recursive: true });
    await writeAtomic(heatCachePath(), Buffer.from(JSON.stringify(next), 'utf8'));
  } catch { /* the cache is optional */ }
  return { heatmap, stats, emails };
}

handle('cc:heatmap.get', () => {
  heatRun ||= computeHeatmap().finally(() => { heatRun = null; });
  return heatRun;
});

/* ── Projects (SPECS 3.3, 3.4, 6) ──────────────────────────────────────── */

const projectsPath = () => join(dataDir, 'projects.json');

const badArgs = (msg) => Object.assign(new Error(msg), { code: 'ARGS' });
const str = (v, name) => {
  if (typeof v !== 'string' || !v) throw badArgs(`${name} must be a non-empty string.`);
  return v;
};

/**
 * { data, version } for a valid file (a missing file is an empty one with
 * version null), or { invalid: reason, version } when it can't be used.
 * The app never writes over an invalid file.
 */
async function readProjects() {
  requireDataDir();
  let r;
  try {
    r = await read(projectsPath(), { fallback: emptyProjects() });
  } catch (err) {
    return { invalid: err.message, data: null, version: undefined };
  }
  const problem = validate(r.data);
  return problem ? { invalid: problem, data: null, version: r.version } : r;
}

async function validProjects() {
  const r = await readProjects();
  if (r.invalid) throw new ProjectError(`projects.json can't be used until it is fixed: ${r.invalid}`);
  return r;
}

async function projectById(id) {
  str(id, 'Project id');
  const { data } = await validProjects();
  const p = data.projects.find((x) => x.id === id);
  if (!p) throw new ProjectError(`No project with id "${id}".`);
  return p;
}

/**
 * Apply a change based on the version the renderer last read. store.write
 * re-reads the file and refuses with ConflictError if it changed since.
 */
async function changeProjects(args, apply) {
  if (!args || typeof args !== 'object') throw badArgs('Expected an object.');
  if (args.baseVersion !== null && typeof args.baseVersion !== 'string') throw badArgs('baseVersion is required.');
  const { data } = await validProjects();
  const result = apply(data);
  const next = result.data ?? result;
  const problem = validate(next);
  if (problem) throw new ProjectError(problem);
  const version = await write(projectsPath(), next, args.baseVersion);
  return { version, ...(result.id ? { id: result.id } : {}) };
}

handle('cc:projects.get', async () => {
  const r = await readProjects();
  const today = localToday();
  const dots = {};
  for (const p of r.data?.projects || []) dots[p.id] = projectDot(p, today);
  return { data: r.data, version: r.version ?? null, invalid: r.invalid ?? null, dots, today };
});

handle('cc:projects.create', (args) => changeProjects(args, (data) => {
  const folder = typeof args.folder === 'string' && args.folder ? args.folder : null;
  // SPECS 3.3: the roadmap is set at creation when ROADMAP.md exists at the folder root or in docs/.
  const roadmap = folder ? firstFile(folder, ROADMAP_PATHS) : null;
  return createProject(data, { name: args.name, folder, deadline: args.deadline || null, roadmap });
}));

handle('cc:projects.update', (args) => changeProjects(args, (data) => updateProject(data, str(args.id, 'Project id'), args.patch)));

handle('cc:projects.move', (args) => changeProjects(args, (data) => moveProject(data, str(args.id, 'Project id'),
  args.beforeId == null ? null : str(args.beforeId, 'Project id'))));

handle('cc:projects.delete', (args) => changeProjects(args, (data) => deleteProject(data, str(args.id, 'Project id'))));

handle('cc:projects.ignore', (args) => changeProjects(args, (data) => ignoreFolder(data, str(args.folder, 'Folder'))));

// Milestones (SPECS 6.3). Main supplies today for ticks: the renderer never dates anything.
const milestoneIds = (args) => [str(args.id, 'Project id'), str(args.milestoneId, 'Milestone id')];

handle('cc:milestones.add', (args) => changeProjects(args, (data) =>
  addMilestone(data, str(args.id, 'Project id'), { title: args.title, start: args.start || null, end: args.end, note: args.note || '' })));

handle('cc:milestones.update', (args) => changeProjects(args, (data) => updateMilestone(data, ...milestoneIds(args), args.patch)));

handle('cc:milestones.delete', (args) => changeProjects(args, (data) => deleteMilestone(data, ...milestoneIds(args))));

handle('cc:milestones.setDone', (args) => changeProjects(args, (data) =>
  setMilestoneDone(data, ...milestoneIds(args), args.done, localToday())));

// Header line, docs and root .md files for the project view (SPECS 6.1, 6.4, 6.7).
handle('cc:project.info', async (id) => {
  const p = await projectById(id);
  if (!p.folder) return { folder: null, folderExists: false, git: null, docs: [], mdFiles: [] };
  const folderExists = existsSync(p.folder);
  if (!folderExists) return { folder: p.folder, folderExists, git: null, docs: [], mdFiles: [] };
  const [git, docs] = await Promise.all([readProject(dirname(p.folder), basename(p.folder)), listDocs(p.folder)]);
  // The last five commits, for the Revisions block (SPECS 6.1).
  const log = git.isRepo ? await runGit(p.folder, ['log', '-5', '--format=%h%x1f%as%x1f%s']) : null;
  const revisions = (log || '').split(/\r?\n/).filter(Boolean).map((line) => {
    const [hash, date, subject] = line.split('\x1f');
    return { hash, date, subject: subject || '' };
  });
  return { folder: p.folder, folderExists, git: git.isRepo ? git : null, docs, mdFiles: listRoadmapChoices(p.folder), revisions };
});

// Roadmap phases with tick dates (SPECS 6.2, 6.5, 7). The history cache lives
// in userData/cache (3.6); reads run one at a time so they never race on it.
const roadmapCachePath = () => join(userData(), 'cache', 'roadmap-history.json');
let roadmapQueue = Promise.resolve();

function roadmapFor(p) {
  const run = roadmapQueue.then(async () => {
    const cache = await read(roadmapCachePath()).then((r) => r.data || {}, () => ({}));
    const { cache: next, ...roadmap } = await loadRoadmap(p.folder, p.roadmap, { cache });
    if (next !== cache) {
      try {
        await mkdir(dirname(roadmapCachePath()), { recursive: true });
        await writeAtomic(roadmapCachePath(), Buffer.from(JSON.stringify(next), 'utf8'));
      } catch { /* the cache is optional */ }
    }
    return { ...roadmap, today: localToday() };
  });
  roadmapQueue = run.catch(() => {});
  return run;
}

handle('cc:roadmap.get', async (id) => roadmapFor(await projectById(id)));
// Overview (SPECS 8). Roadmaps are parsed only (no tick history); git is asked
// for the latest commit only of projects whose card has no date.
async function overviewProjects() {
  const r = await readProjects();
  return (r.data?.projects || []).filter((p) => !p.archived);
}

handle('cc:overview.get', async () => {
  const today = localToday();
  const projects = await overviewProjects();
  const roadmaps = {};
  await Promise.all(projects.map(async (p) => {
    if (!p.folder || !p.roadmap) return;
    try {
      const doc = await readDoc(p.folder, p.roadmap);
      roadmaps[p.id] = doc.text == null ? null : parseRoadmap(doc.text);
    } catch {
      roadmaps[p.id] = null;   // missing or unreadable: the card just has no roadmap line
    }
  }));
  const first = nextSteps(projects, { roadmaps, today });
  const lastCommit = {};
  await Promise.all(first.cards.filter((c) => !c.overdueSince && !c.nextDate).map(async (c) => {
    const folder = projects.find((p) => p.id === c.id)?.folder;
    lastCommit[c.id] = folder ? (await runGit(folder, ['log', '-1', '--format=%cI'])) || null : null;
  }));
  const { settings } = await loadSettings(userData());
  return {
    today,
    workloadWarn: settings.workloadWarn,
    nextSteps: nextSteps(projects, { roadmaps, lastCommit, today }),
    lanes: timelineLanes(projects, today),
  };
});

handle('cc:overview.workload', async (args) => {
  const start = str(args?.start, 'Start');
  const end = str(args?.end, 'End');
  if (!isISODate(start) || !isISODate(end) || start > end) throw badArgs('Expected a start and end date, YYYY-MM-DD.');
  const { settings } = await loadSettings(userData());
  return workloadWeeks(await overviewProjects(), { start, end, warn: settings.workloadWarn });
});

handle('cc:overview.calendar', async (args) => {
  const month = str(args?.month, 'Month');
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw badArgs('Month must be YYYY-MM.');
  return calendarMonth(await overviewProjects(), month, localToday());
});

handle('cc:docs.read', async (args) => {
  const p = await projectById(args?.id);
  return readDoc(p.folder, str(args.relPath, 'Document'));
});

// Opening only ever uses paths derived from a stored project, never one the page supplies whole.
async function openPath(path) {
  const error = await shell.openPath(path);
  if (error) throw new Error(error);
  return true;
}

handle('cc:docs.open', async (args) => {
  const p = await projectById(args?.id);
  const { path } = await resolveDoc(p.folder, str(args.relPath, 'Document'));
  return openPath(path);
});

handle('cc:project.openFolder', async (id) => {
  const p = await projectById(id);
  if (!p.folder) throw new ProjectError('This project has no folder.');
  return openPath(p.folder);
});

handle('cc:dialog.pickFolder', async (args) => {
  const result = await dialog.showOpenDialog(win, {
    title: typeof args?.title === 'string' ? args.title.slice(0, 120) : 'Choose a folder',
    properties: ['openDirectory'],
  });
  return result.canceled || !result.filePaths.length ? null : result.filePaths[0].replace(/\\/g, '/');
});

handle('cc:suggestions.get', async () => {
  const [state, projects] = await Promise.all([sharedState(), readProjects()]);
  if (projects.invalid) return [];
  return suggestions(state, projects.data, firstFile);
});

handle('cc:decide', async (args) => {
  const { data: cfg, version } = await readConfig();
  const next = applyDecide(cfg, await buildState(cfg), args);
  await write(configPath(), next, version);
  return true;
});

handle('cc:undo', async (args) => {
  const { data: cfg, version } = await readConfig();
  await write(configPath(), applyUndo(cfg, args), version);
  return true;
});

// SPECS 3.7: one check at startup; each git call already treats failure as "can't tell".
const gitFound = new Promise((done) => {
  execFile('git', ['--version'], { windowsHide: true, timeout: 10000 }, (err) => done(!err));
});

handle('cc:setup.status', async () => ({ ...setupInfo, dataDir, defaultDir: DEFAULT_DATA_DIR, gitFound: await gitFound }));

handle('cc:setup.choose', async () => {
  const result = await dialog.showOpenDialog(win, {
    title: 'Choose the folder that holds config.json',
    properties: ['openDirectory'],
  });
  if (result.canceled || !result.filePaths.length) return { chosen: false };
  const dir = result.filePaths[0].replace(/\\/g, '/');
  if (!hasConfig(dir)) {
    throw Object.assign(new Error(`There's no config.json in ${dir}.`), { code: 'SETUP' });
  }
  return useDataDir(dir);
});

async function useDataDir(dir) {
  await saveSettings(userData(), { dataDir: dir });
  dataDir = dir;
  setupInfo = { needsSetup: false };
  startWatching();
  return { chosen: true, dataDir };
}

// A new user has no config.json: pick or make a data folder, then (optionally)
// the folder their code lives in, and start from a minimal config.json there.
// A folder that already has config.json is simply used; nothing is overwritten.
handle('cc:setup.create', async () => {
  const data = await dialog.showOpenDialog(win, {
    title: 'Choose or create a folder for your Command Center data',
    buttonLabel: 'Use this folder',
    properties: ['openDirectory', 'createDirectory', 'promptToCreate'],
  });
  if (data.canceled || !data.filePaths.length) return { chosen: false };
  const dir = data.filePaths[0].replace(/\\/g, '/');
  if (hasConfig(dir)) return { ...(await useDataDir(dir)), existing: true };

  const code = await dialog.showOpenDialog(win, {
    title: 'Choose the folder your code projects live in (Cancel to add it later)',
    buttonLabel: 'Track this folder',
    properties: ['openDirectory'],
  });
  const codeDir = code.canceled || !code.filePaths.length ? null : code.filePaths[0];
  await mkdir(dir, { recursive: true });
  await writeAtomic(join(dir, 'config.json'), Buffer.from(serialize(starterConfig(codeDir)), 'utf8'));
  return useDataDir(dir);
});

/* ── Ask Claude (SPECS 9) ──────────────────────────────────────────────── */

// One conversation at a time, held here. The app picks the session id, so a
// stopped turn can still be resumed. Turns with changes keep their snapshots
// for Undo until New conversation.
const convo = { session: null, turns: 0, running: null, undo: new Map() };
let turnSeq = 0;

async function claudeSettings() {
  return (await loadSettings(userData())).settings.claude;
}

handle('cc:claude.status', async () => {
  const c = await claudeSettings();
  const resolved = await resolveCommand(c.command);
  return {
    found: !!resolved, command: c.command, path: resolved?.path ?? null, useCc: c.useCc,
    running: !!convo.running, turns: convo.turns,
  };
});

handle('cc:claude.send', async (args) => {
  requireDataDir();
  const text = typeof args?.text === 'string' ? args.text.trim() : '';
  if (!text) throw badArgs('Type a message first.');
  if (text.length > 20000) throw badArgs('That message is too long.');
  if (convo.running) throw new ClaudeError('A turn is already running.', 'BUSY');
  const c = await claudeSettings();
  const resolved = await resolveCommand(c.command);
  if (!resolved) throw new ClaudeError('Claude Code CLI not found.', 'NOTFOUND');

  const first = convo.turns === 0;
  convo.session ||= randomUUID();
  const state = first ? await sharedState() : null;
  const snap = await snapshot(dataDir);
  const run = runTurn({
    resolved, cwd: dataDir,
    args: buildArgs({ session: convo.session, resume: !first, prompt: inAppPrompt(dataDir) }),
    stdin: buildStdin({ text, first, useCc: typeof args.useCc === 'boolean' ? args.useCc : c.useCc, state }),
    timeoutMs: c.timeoutSec * 1000,
  });
  convo.running = run;
  convo.turns += 1;
  let outcome;
  try {
    outcome = await run.done;
  } finally {
    convo.running = null;
  }
  // The safety net runs whatever ended the turn, Stop and timeout included (9.4).
  const checked = await checkTurn(dataDir, snap);
  const reply = parseResult(outcome, { timeoutSec: c.timeoutSec });
  const turnId = ++turnSeq;
  if (checked.changes?.length) convo.undo.set(turnId, { snap, after: checked.after });
  return { turnId, reply, changes: checked.changes ?? [], restored: checked.restored ?? null };
});

handle('cc:claude.stop', () => {
  convo.running?.stop();
  return !!convo.running;
});

handle('cc:claude.undo', async (args) => {
  const entry = convo.undo.get(args?.turnId);
  if (!entry) throw new ClaudeError('Nothing to undo for that turn.', 'ARGS');
  if (convo.running) throw new ClaudeError('Wait for the running turn to finish.', 'BUSY');
  await undoTurn(dataDir, entry.snap, entry.after);
  convo.undo.delete(args.turnId);
  return true;
});

handle('cc:claude.reset', () => {
  if (convo.running) throw new ClaudeError('Stop the running turn first.', 'BUSY');
  Object.assign(convo, { session: null, turns: 0 });
  convo.undo.clear();
  return true;
});

/* ── Settings (SPECS 10) ───────────────────────────────────────────────── */

handle('cc:settings.get', async () => {
  const { settings } = await loadSettings(userData());
  const { windowBounds, ...rest } = settings;
  return { settings: { ...rest, dataDir: dataDir ?? rest.dataDir }, hidden: HIDDEN };
});

handle('cc:settings.save', async (patch) => {
  const clean = checkSettingsPatch(patch);
  if (clean.dataDir && !hasConfig(clean.dataDir)) throw new SettingsError(`There's no config.json in ${clean.dataDir}.`);
  const next = await saveSettings(userData(), clean);
  if (clean.dataDir && clean.dataDir !== dataDir) {
    if (convo.running) convo.running.stop();
    Object.assign(convo, { session: null, turns: 0 });
    convo.undo.clear();   // snapshots belong to the old folder
    dataDir = clean.dataDir;
    stateRun = null;
    startWatching();
  }
  // Everything that reads settings or the data folder refreshes.
  win?.webContents.send('cc:changed', ['config.json', 'projects.json']);
  const { windowBounds, ...rest } = next;
  return { ...rest, dataDir };
});

handle('cc:art.list', async () => {
  const { settings } = await loadSettings(userData());
  return { ...(await listArtwork(settings.artworkDir)), minutes: settings.artworkMinutes };
});

handle('cc:art.openFolder', async () => {
  const { settings } = await loadSettings(userData());
  if (settings.artworkDir && existsSync(settings.artworkDir)) await shell.openPath(settings.artworkDir);
  return null;
});

handle('cc:settings.checkClaude', async (args) => {
  const command = typeof args?.command === 'string' ? args.command : '';
  checkSettingsPatch({ claude: { command } });
  const resolved = await resolveCommand(command);
  if (!resolved) return { found: false };
  const version = await new Promise((done) => {
    const cb = (err, out) => done(err ? null : String(out).trim().split(/\r?\n/)[0]);
    const child = resolved.shell
      ? execFile(quoteForCmd(resolved.path), ['"--version"'], { shell: true, cwd: tmpdir(), windowsHide: true, timeout: 15000 }, cb)
      : execFile(resolved.path, ['--version'], { cwd: tmpdir(), windowsHide: true, timeout: 15000 }, cb);
    child.stdin?.end();   // nothing to read: a command that waits on stdin answers at once
  });
  return { found: true, path: resolved.path, via: resolved.via, version };
});

/* ── Live refresh (SPECS 3.5) ──────────────────────────────────────────── */

let watcher = null;

function startWatching() {
  watcher?.close();
  watcher = null;
  if (!dataDir) return;
  watcher = watchDataDir(dataDir, (names) => win?.webContents.send('cc:changed', names), {
    onError: () => { watcher = null; },   // folder gone: setup handles it on the next start
  });
}

/* ── Start ─────────────────────────────────────────────────────────────── */

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.focus();
  });

  app.whenReady().then(async () => {
    Menu.setApplicationMenu(null);
    session.defaultSession.setPermissionRequestHandler((_wc, _perm, cb) => cb(false));
    protocol.handle('app', serveApp);
    protocol.handle('art', serveArt);

    if (HIDDEN && process.env.CC_DATA_DIR) {
      // Automated checks run against a throwaway data folder (SPECS 3.1).
      dataDir = process.env.CC_DATA_DIR.replace(/\\/g, '/');
      setupInfo = { needsSetup: !hasConfig(dataDir) };
    } else {
      setupInfo = await resolveAppDataDir(userData());
      dataDir = setupInfo.dataDir;
    }
    startWatching();

    // Remember the previous launch for the since line, then record this one.
    if (!HIDDEN) {
      const { settings } = await loadSettings(userData());
      previousSeen = settings.lastSeen || null;
      saveSettings(userData(), { lastSeen: new Date().toISOString() }).catch(() => {});
    }

    await createWindow();
  });

  app.on('window-all-closed', () => app.quit());
}
