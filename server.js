import { createServer } from 'node:http';
import { readFile, writeFile, rename } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildState } from './lib/derive.js';

const ROOT = fileURLToPath(new URL('.', import.meta.url));
const PUBLIC = join(ROOT, 'public');
const CONFIG = join(ROOT, 'config.json');
const PORT = Number(process.env.PORT) || 3000;

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
};

// Config is read per request, not cached: editing config.json and hitting
// refresh is the whole editing workflow, so a restart to see your own edit
// would be a bug.
async function loadConfig() {
  return JSON.parse(await readFile(CONFIG, 'utf8'));
}

// Write to a temp file, then rename over the original, so a crash mid-write
// can never leave a half-written config.json behind.
async function saveConfig(cfg) {
  const tmp = `${CONFIG}.tmp`;
  await writeFile(tmp, `${JSON.stringify(cfg, null, 2)}\n`, 'utf8');
  await rename(tmp, CONFIG);
}

function sendJson(res, status, body) {
  res.writeHead(status, { 'content-type': TYPES['.json'], 'cache-control': 'no-store' });
  res.end(JSON.stringify(body, null, 2));
}

async function readJsonBody(req, limit = 4096) {
  let raw = '';
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > limit) throw new Error('Request body too large.');
  }
  return JSON.parse(raw || '{}');
}

/**
 * The only writes the page can make. Deliberately narrow:
 *   - two decisions, both of which only *quiet* a project;
 *   - only for a project that is currently waiting on a decision;
 *   - undo only removes entries those two decisions created.
 * Nothing here touches git or runs a command — the dashboard stays report-only.
 */
const DECISIONS = new Set(['quiet', 'local']);

// A page on any other site could try to POST to localhost. Requiring our own
// Origin, plus a JSON content type (which forces a CORS preflight this server
// never answers), shuts that door.
function isSameOrigin(req) {
  const allowed = new Set([`http://localhost:${PORT}`, `http://127.0.0.1:${PORT}`]);
  return allowed.has(req.headers.origin) && (req.headers['content-type'] || '').startsWith('application/json');
}

async function handleDecide(req, res) {
  const body = await readJsonBody(req);
  if (!DECISIONS.has(body.decision)) {
    return sendJson(res, 400, { error: `Unknown decision "${body.decision}". Expected "quiet" or "local".` });
  }

  const cfg = await loadConfig();
  const state = await buildState(cfg);
  const target = state.undeclared.find((u) => u.root === body.root && u.dir === body.dir);
  if (!target) {
    return sendJson(res, 409, { error: `${body.dir} isn't waiting on a decision anymore. Refresh the page.` });
  }

  cfg.repos = cfg.repos || [];
  cfg.repos.push({
    root: target.root,
    dir: target.dir,
    name: target.dir,
    visibility: body.decision,
    decidedAt: new Date().toISOString().slice(0, 10),
  });
  await saveConfig(cfg);
  sendJson(res, 200, { ok: true });
}

async function handleUndo(req, res) {
  const body = await readJsonBody(req);
  const cfg = await loadConfig();
  const index = (cfg.repos || []).findIndex(
    (r) => r.root === body.root && r.dir === body.dir && DECISIONS.has(r.visibility)
  );
  if (index < 0) {
    return sendJson(res, 404, { error: `No quiet or local-only decision for ${body.dir} to undo.` });
  }
  cfg.repos.splice(index, 1);
  await saveConfig(cfg);
  sendJson(res, 200, { ok: true });
}

async function serveStatic(pathname, res) {
  const rel = pathname === '/' ? 'index.html' : decodeURIComponent(pathname.slice(1));
  const path = join(PUBLIC, normalize(rel));

  if (!path.startsWith(PUBLIC)) {
    res.writeHead(403).end('Forbidden');
    return;
  }
  try {
    const body = await readFile(path);
    res.writeHead(200, { 'content-type': TYPES[extname(path)] || 'application/octet-stream' });
    res.end(body);
  } catch {
    res.writeHead(404).end('Not found');
  }
}

const server = createServer(async (req, res) => {
  // Strip the query string before routing — otherwise a plain cache-buster
  // like /icon.svg?v=2 looks for a file named "icon.svg?v=2".
  const pathname = req.url.split('?')[0];

  try {
    if (pathname === '/api/state' && req.method === 'GET') {
      return sendJson(res, 200, await buildState(await loadConfig()));
    }

    if (pathname === '/api/decide' || pathname === '/api/undo') {
      if (req.method !== 'POST') return sendJson(res, 405, { error: 'Use POST.' });
      if (!isSameOrigin(req)) return sendJson(res, 403, { error: 'Only the dashboard page itself can make decisions.' });
      return pathname === '/api/decide' ? await handleDecide(req, res) : await handleUndo(req, res);
    }

    await serveStatic(pathname, res);
  } catch (err) {
    sendJson(res, 500, { error: err.message });
  }
});

// `npm run state` prints the derived state and exits — useful for checking the
// derivation without a browser.
if (process.argv.includes('--print')) {
  console.log(JSON.stringify(await buildState(await loadConfig()), null, 2));
} else {
  server.listen(PORT, '127.0.0.1', () => {
    console.log(`Command center → http://localhost:${PORT}`);
  });
}
