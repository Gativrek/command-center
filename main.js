// Electron main process (SPECS 2). Window, app:// scheme, IPC.
//
// The renderer gets no Node access: contextIsolation and sandbox on,
// nodeIntegration off, and everything it may do goes through preload.cjs.
// Nothing here writes to git or inside a project folder; the only files this
// process writes are config.json (via the decide/undo rules) and settings.json.

import { app, BrowserWindow, ipcMain, protocol, shell, dialog, screen, Menu, nativeTheme, session } from 'electron';
import { join, dirname, resolve, relative, isAbsolute, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readFile } from 'node:fs/promises';

import { buildState } from './lib/derive.js';
import { read, write, ConflictError } from './lib/store.js';
import { applyDecide, applyUndo, DecisionError } from './lib/decisions.js';
import {
  APP_FOLDER, DEFAULT_DATA_DIR, loadSettings, saveSettings, resolveAppDataDir, hasConfig,
} from './lib/settings.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const PUBLIC = join(HERE, 'public');
const APP_ORIGIN = 'app://cc';

const CSP = "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:";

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
};

// userData must be fixed before 'ready'. Pin it to %APPDATA%/Command Center in
// dev and packaged builds alike, so cli.js finds the same settings.json.
app.setPath('userData', join(app.getPath('appData'), APP_FOLDER));
app.setAppUserModelId('io.github.gativrek.commandcenter');

protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true } },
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
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#0e1418' : '#eceff2',
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(HERE, 'preload.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webSecurity: true,
      spellcheck: false,
    },
  });

  win.once('ready-to-show', () => {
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

handle('cc:state.get', async () => buildState((await readConfig()).data));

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

handle('cc:setup.status', async () => ({ ...setupInfo, dataDir, defaultDir: DEFAULT_DATA_DIR }));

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
  await saveSettings(userData(), { dataDir: dir });
  dataDir = dir;
  setupInfo = { needsSetup: false };
  return { chosen: true, dataDir };
});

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

    setupInfo = await resolveAppDataDir(userData());
    dataDir = setupInfo.dataDir;

    await createWindow();
  });

  app.on('window-all-closed', () => app.quit());
}
