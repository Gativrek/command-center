// Ask Claude (SPECS 9): run one turn of the Claude Code CLI in the data
// folder. The user's text goes to stdin only, never into the arguments; the
// arguments are all app-controlled strings.

import { spawn, execFile } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { readFile, rm } from 'node:fs/promises';
import { dirname, join, extname, isAbsolute } from 'node:path';
import { writeAtomic } from './store.js';
import { validate as validateProjects } from './projects.js';

export const IN_APP_PROMPT = 'You are running inside the Command Center desktop app, not a terminal. '
  + 'The derived state is attached to the first message as JSON; do not run commands to get it. '
  + 'AskUserQuestion is not available: ask your questions as plain text and end your turn; the answer arrives as the next message. '
  + 'Do not launch or restart the app; it reloads by itself when config.json or projects.json changes. '
  + 'Edit only config.json and projects.json.';

/** The prompt with the two files' full paths: without them Claude may not find them (no search tools). */
export function inAppPrompt(dir) {
  const d = String(dir).replace(/\\/g, '/').replace(/\/+$/, '');
  return `${IN_APP_PROMPT} They are ${d}/config.json and ${d}/projects.json.`;
}

export const TOOLS = 'Read,Edit';
export const ALLOWED_TOOLS = 'Read,Edit(./config.json),Edit(./projects.json)';
const SHIM_TARGET = join('node_modules', '@anthropic-ai', 'claude-code', 'bin', 'claude.exe');
const STDERR_LINES = 20;

export class ClaudeError extends Error {
  constructor(message, code = 'CLAUDE') {
    super(message);
    this.code = code;
  }
}

/* ── Command resolution (9.3) ──────────────────────────────────────────── */

function runWhere(command) {
  return new Promise((done) => {
    execFile('where', [command], { encoding: 'utf8', windowsHide: true, timeout: 5000 }, (err, out) =>
      done(err ? [] : out.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)));
  });
}

/** An npm .cmd shim for Claude Code calls the claude.exe beside it: use that directly. */
function shimTarget(cmdPath, { exists, readText }) {
  const target = join(dirname(cmdPath), SHIM_TARGET);
  if (!exists(target)) return null;
  let text = '';
  try {
    text = readText(cmdPath);
  } catch {
    return null;
  }
  return /claude-code[\\/]bin[\\/]claude\.exe/i.test(text) ? target : null;
}

/**
 * { path, shell, via } for settings.claude.command, or null when it can't be
 * found. `.exe` and Claude Code's npm shim run without a shell; only an
 * unrecognised `.cmd` needs one.
 */
export async function resolveCommand(command, {
  where = runWhere, exists = existsSync, readText = (p) => readFileSync(p, 'utf8'),
} = {}) {
  if (typeof command !== 'string' || !command.trim()) return null;
  const c = command.trim();
  let candidates;
  if (isAbsolute(c) || /[\\/]/.test(c)) {
    candidates = extname(c) ? [c] : [`${c}.exe`, `${c}.cmd`];
    candidates = candidates.filter((p) => exists(p));
  } else {
    candidates = await where(c);
  }
  const found = candidates.find((p) => /\.(exe|cmd)$/i.test(p));
  if (!found) return null;
  if (/\.exe$/i.test(found)) return { path: found, shell: false, via: found };
  const target = shimTarget(found, { exists, readText });
  if (target) return { path: target, shell: false, via: found };
  return { path: found, shell: true, via: found };
}

/* ── Arguments and stdin (9.3) ─────────────────────────────────────────── */

/**
 * The CLI arguments. The app picks the session id (a UUID) on the first turn
 * with --session-id, so a turn killed before it printed anything can still be
 * resumed; later turns pass --resume with the same id.
 */
export function buildArgs({ session = null, resume = false, prompt = IN_APP_PROMPT } = {}) {
  const args = [
    '-p', '--output-format', 'json',
    '--tools', TOOLS,
    '--permission-mode', 'dontAsk',
    '--allowedTools', ALLOWED_TOOLS,
    '--append-system-prompt', prompt,
  ];
  if (session) {
    if (!/^[A-Za-z0-9-]+$/.test(session)) throw new ClaudeError('Invalid session id.');
    args.push(resume ? '--resume' : '--session-id', session);
  }
  return args;
}

/** First turn: optional "/cc ", the text, then the state. Later turns: the text only. */
export function buildStdin({ text, first, useCc, state }) {
  if (!first) return text;
  return `${useCc ? '/cc ' : ''}${text}\n\n<state>${JSON.stringify(state)}</state>`;
}

/** cmd.exe quoting for the shell fallback: every argument is app-controlled. */
export function quoteForCmd(arg) {
  if (/[\r\n%!^&|<>"]/.test(arg)) throw new ClaudeError('An argument has characters the shell fallback cannot pass safely.');
  return `"${arg}"`;
}

/* ── Running a turn (9.3, 9.6) ─────────────────────────────────────────── */

export function killTree(pid) {
  return new Promise((done) => {
    execFile('taskkill', ['/pid', String(pid), '/T', '/F'], { windowsHide: true }, () => done());
  });
}

/**
 * Start one turn. Returns { done, stop }. `done` resolves to
 * { code, stdout, stderr, reason } where reason is 'exit', 'timeout' or 'stopped'.
 * resolved: resolveCommand output, optionally with `prefixArgs` (tests).
 */
export function runTurn({ resolved, cwd, args, stdin, timeoutMs, env = process.env, kill = killTree }) {
  const all = [...(resolved.prefixArgs || []), ...args];
  const child = resolved.shell
    ? spawn(quoteForCmd(resolved.path), all.map(quoteForCmd), { cwd, env, shell: true, windowsHide: true })
    : spawn(resolved.path, all, { cwd, env, shell: false, windowsHide: true });
  let stdout = '';
  let stderr = '';
  let reason = 'exit';
  child.stdout.setEncoding('utf8');
  child.stderr.setEncoding('utf8');
  child.stdout.on('data', (d) => { stdout += d; });
  child.stderr.on('data', (d) => { stderr = (stderr + d).slice(-64 * 1024); });
  child.stdin.on('error', () => {});   // a CLI that exits early closes stdin under us
  child.stdin.end(stdin, 'utf8');

  const end = (why) => {
    if (reason !== 'exit') return;
    reason = why;
    if (child.pid) kill(child.pid);
  };
  const timer = setTimeout(() => end('timeout'), timeoutMs);
  const done = new Promise((resolve) => {
    child.on('error', (err) => {
      clearTimeout(timer);
      resolve({ code: null, stdout, stderr: `${stderr}${err.message}`, reason: 'exit' });
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({ code, stdout, stderr, reason });
    });
  });
  return { done, stop: () => end('stopped') };
}

/**
 * The reply to show (9.5): { ok, text, sessionId, cost }. On failure the
 * text is the CLI's result text, or the last 20 lines of stderr.
 */
export function parseResult({ code, stdout, stderr, reason }, { timeoutSec } = {}) {
  let json = null;
  const out = String(stdout || '').trim();
  try {
    json = JSON.parse(out);
  } catch {
    // The CLI can print warnings around the JSON line: take the last line that parses.
    for (const line of out.split(/\r?\n/).reverse()) {
      try { json = JSON.parse(line); break; } catch { json = null; }
    }
  }
  const sessionId = typeof json?.session_id === 'string' ? json.session_id : null;
  const cost = typeof json?.total_cost_usd === 'number' ? json.total_cost_usd : null;
  if (reason === 'timeout') return { ok: false, text: `Timed out after ${timeoutSec ?? '?'} s and was stopped. You can send another message to continue.`, sessionId, cost };
  if (reason === 'stopped') return { ok: false, text: 'Stopped. You can send another message to continue.', sessionId, cost };
  if (json && code === 0 && !json.is_error) return { ok: true, text: String(json.result ?? ''), sessionId, cost };
  const tail = String(stderr || '').trim().split(/\r?\n/).slice(-STDERR_LINES).join('\n');
  const text = (json && typeof json.result === 'string' && json.result) || tail || `Claude Code exited with code ${code}.`;
  return { ok: false, text, sessionId, cost };
}

/* ── Safety net (9.4) ──────────────────────────────────────────────────── */

export const GUARDED = ['config.json', 'projects.json'];

async function readBytes(path) {
  try {
    return await readFile(path);
  } catch (err) {
    if (err.code === 'ENOENT') return null;
    throw err;
  }
}

/** The bytes of both files before a turn ({ name: Buffer | null }). */
export async function snapshot(dir) {
  const snap = {};
  for (const name of GUARDED) snap[name] = await readBytes(join(dir, name));
  return snap;
}

const same = (a, b) => (a === null || b === null ? a === b : a.equals(b));

async function restore(dir, snap) {
  for (const name of GUARDED) {
    const path = join(dir, name);
    if (snap[name] === null) await rm(path, { force: true });
    else await writeAtomic(path, snap[name]);
  }
}

/** Why the file can't stay, or null. */
function problemWith(name, bytes) {
  if (bytes === null) return null;
  let data;
  try {
    data = JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/, ''));
  } catch (err) {
    return `${name} is not valid JSON (${err.message})`;
  }
  if (name === 'projects.json') {
    const problem = validateProjects(data);
    if (problem) return `projects.json: ${problem}`;
  }
  return null;
}

/** Lines added and removed between two texts (longest common subsequence). */
export function lineDiff(before, after) {
  const a = before ? before.split(/\r?\n/) : [];
  const b = after ? after.split(/\r?\n/) : [];
  let prev = new Uint32Array(b.length + 1);
  let row = new Uint32Array(b.length + 1);
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      row[j] = a[i - 1] === b[j - 1] ? prev[j - 1] + 1 : Math.max(prev[j], row[j - 1]);
    }
    [prev, row] = [row, prev];
  }
  const common = prev[b.length];
  return { added: b.length - common, removed: a.length - common };
}

/** Top-level keys whose values differ. */
export function changedKeys(before, after) {
  let x = {};
  let y = {};
  try { x = JSON.parse(before || '{}'); } catch { /* checked elsewhere */ }
  try { y = JSON.parse(after || '{}'); } catch { /* checked elsewhere */ }
  const keys = new Set([...Object.keys(x ?? {}), ...Object.keys(y ?? {})]);
  return [...keys].filter((k) => JSON.stringify(x?.[k]) !== JSON.stringify(y?.[k]));
}

/**
 * After a turn: { restored: reason } when Claude's edit was invalid (both
 * files are put back), otherwise { changes, after } where changes lists each
 * edited file and `after` holds the post-turn bytes for Undo.
 */
export async function checkTurn(dir, snap) {
  const after = await snapshot(dir);
  const changed = GUARDED.filter((n) => !same(snap[n], after[n]));
  if (!changed.length) return { changes: [], after };
  for (const name of changed) {
    const problem = problemWith(name, after[name]);
    if (problem) {
      await restore(dir, snap);
      return { restored: `Claude's edit was invalid and was undone: ${problem}.` };
    }
  }
  const text = (b) => (b === null ? '' : b.toString('utf8'));
  const changes = changed.map((file) => ({
    file, keys: changedKeys(text(snap[file]), text(after[file])), ...lineDiff(text(snap[file]), text(after[file])),
  }));
  return { changes, after };
}

/** Undo a turn: only while both files still hold exactly what the turn left. */
export async function undoTurn(dir, snap, after) {
  const now = await snapshot(dir);
  if (!GUARDED.every((n) => same(now[n], after[n]))) {
    throw new ClaudeError('Changed since; undo by hand or ask Claude.', 'CONFLICT');
  }
  await restore(dir, snap);
}
