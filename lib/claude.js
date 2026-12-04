// Ask Claude (SPECS 9): run one turn of the Claude Code CLI in the data
// folder. The user's text goes to stdin only, never into the arguments; the
// arguments are all app-controlled strings.

import { spawn, execFile } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, extname, isAbsolute } from 'node:path';

export const IN_APP_PROMPT = 'You are running inside the Command Center desktop app, not a terminal. '
  + 'The derived state is attached to the first message as JSON; do not run commands to get it. '
  + 'AskUserQuestion is not available: ask your questions as plain text and end your turn; the answer arrives as the next message. '
  + 'Do not launch or restart the app; it reloads by itself when config.json or projects.json changes. '
  + 'Edit only config.json and projects.json.';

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

export function buildArgs({ resume = null, prompt = IN_APP_PROMPT } = {}) {
  const args = [
    '-p', '--output-format', 'json',
    '--tools', TOOLS,
    '--permission-mode', 'dontAsk',
    '--allowedTools', ALLOWED_TOOLS,
    '--append-system-prompt', prompt,
  ];
  if (resume) {
    if (!/^[A-Za-z0-9-]+$/.test(resume)) throw new ClaudeError('Invalid session id.');
    args.push('--resume', resume);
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
    const last = out.split(/\r?\n/).at(-1);
    try { json = JSON.parse(last); } catch { json = null; }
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
