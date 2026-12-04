import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tempDir } from './helpers/repo.js';
import {
  resolveCommand, buildArgs, buildStdin, runTurn, parseResult, quoteForCmd, IN_APP_PROMPT, ALLOWED_TOOLS, inAppPrompt,
} from '../lib/claude.js';

const FAKE = fileURLToPath(new URL('./helpers/fake-claude.mjs', import.meta.url));
const NODE = { path: process.execPath, shell: false, prefixArgs: [FAKE] };
const log = (dir) => readFileSync(join(dir, 'fake-claude.log.json'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));

/* ── Resolution ─────────────────────────────────────────────────────────── */

test('resolve: first .exe or .cmd from where; extensionless scripts skipped', async () => {
  const where = async () => ['C:\\npm\\claude', 'C:\\bin\\claude.exe', 'C:\\npm\\claude.cmd'];
  assert.deepEqual(await resolveCommand('claude', { where }), { path: 'C:\\bin\\claude.exe', shell: false, via: 'C:\\bin\\claude.exe' });
  assert.equal(await resolveCommand('claude', { where: async () => ['C:\\npm\\claude'] }), null);
  assert.equal(await resolveCommand('claude', { where: async () => [] }), null);
  assert.equal(await resolveCommand('  '), null);
});

test('resolve: the npm shim runs its claude.exe without a shell; other .cmd files need one', async () => {
  const shim = 'C:\\npm\\claude.cmd';
  const exe = join('C:\\npm', 'node_modules', '@anthropic-ai', 'claude-code', 'bin', 'claude.exe');
  const shimText = '@ECHO off\r\n"%dp0%\\node_modules\\@anthropic-ai\\claude-code\\bin\\claude.exe"   %*\r\n';
  const opts = (text, has = true) => ({ where: async () => ['C:\\npm\\claude', shim], exists: (p) => has && p === exe, readText: () => text });
  assert.deepEqual(await resolveCommand('claude', opts(shimText)), { path: exe, shell: false, via: shim });
  assert.deepEqual(await resolveCommand('claude', opts('@echo off\r\nnode other.js %*')), { path: shim, shell: true, via: shim });
  assert.deepEqual(await resolveCommand('claude', opts(shimText, false)), { path: shim, shell: true, via: shim });
});

test('resolve: a full path is used as given', async () => {
  const exists = (p) => p === 'D:/tools/claude.exe';
  assert.deepEqual(await resolveCommand('D:/tools/claude', { exists }), { path: 'D:/tools/claude.exe', shell: false, via: 'D:/tools/claude.exe' });
  assert.equal(await resolveCommand('D:/tools/missing.exe', { exists }), null);
});

/* ── Arguments and stdin ──────────────────────────────────────────────────── */

test('arguments: locked tools, dontAsk, allowed edits, the in-app prompt, session id then --resume', () => {
  const first = buildArgs();
  assert.deepEqual(first.slice(0, 9), ['-p', '--output-format', 'json', '--tools', 'Read,Edit', '--permission-mode', 'dontAsk', '--allowedTools', ALLOWED_TOOLS]);
  assert.equal(ALLOWED_TOOLS, 'Read,Edit(./config.json),Edit(./projects.json)');
  assert.deepEqual(first.slice(9), ['--append-system-prompt', IN_APP_PROMPT]);
  assert.deepEqual(buildArgs({ session: 'abc-123' }).slice(-2), ['--session-id', 'abc-123']);
  assert.deepEqual(buildArgs({ session: 'abc-123', resume: true }).slice(-2), ['--resume', 'abc-123']);
  assert.throws(() => buildArgs({ session: 'x; rm -rf' }), /session/);
  assert.ok(inAppPrompt('C:\\Data\\cc\\').endsWith(' They are C:/Data/cc/config.json and C:/Data/cc/projects.json.'));
  assert.ok(inAppPrompt('C:/Data/cc').startsWith(IN_APP_PROMPT));
});

test('stdin: /cc and the state on the first turn, text only afterwards', () => {
  assert.equal(buildStdin({ text: 'hi', first: true, useCc: true, state: { a: 1 } }), '/cc hi\n\n<state>{"a":1}</state>');
  assert.equal(buildStdin({ text: 'hi', first: true, useCc: false, state: {} }), 'hi\n\n<state>{}</state>');
  assert.equal(buildStdin({ text: 'yes', first: false, useCc: true, state: {} }), 'yes');
});

test('the shell fallback quotes app strings and refuses anything cmd would interpret', () => {
  assert.equal(quoteForCmd('Edit(./config.json)'), '"Edit(./config.json)"');
  for (const a of buildArgs({ session: 'abc', resume: true })) assert.doesNotThrow(() => quoteForCmd(a), a);
  assert.throws(() => quoteForCmd('100%'), /shell fallback/);
  assert.throws(() => quoteForCmd('a"b'), /shell fallback/);
});

/* ── Turns against the fake CLI ─────────────────────────────────────────── */

const turn = (dir, text, extra = {}) => runTurn({
  resolved: NODE, cwd: dir, args: buildArgs({ session: extra.session ?? 's-1', resume: !!extra.resume }), stdin: buildStdin({ text, first: !extra.resume, useCc: true, state: { ok: true } }), timeoutMs: extra.timeoutMs ?? 20000,
});

test('a turn: user text on stdin only, reply and session parsed, --resume next turn', async (t) => {
  const dir = await tempDir(t);
  const nasty = 'hello" & del /q * %PATH% | rm -rf /';
  const r1 = parseResult(await turn(dir, nasty).done);
  assert.deepEqual([r1.ok, r1.sessionId, r1.cost], [true, 's-1', 0.0123]);
  assert.deepEqual(log(dir)[0].argv.slice(-2), ['--session-id', 's-1']);
  assert.match(r1.text, /You said: \/cc hello/);
  const [call] = log(dir);
  assert.ok(!call.argv.some((a) => a.includes('hello')), 'user text never in argv');
  assert.match(call.stdin, /<state>\{"ok":true\}<\/state>$/);
  const r2 = parseResult(await turn(dir, 'second', { session: 's-1', resume: true }).done);
  assert.equal(r2.ok, true);
  assert.deepEqual(log(dir)[1].argv.slice(-2), ['--resume', 's-1']);
  assert.equal(log(dir)[1].stdin, 'second');
});

test('failures: non-zero exit shows the last 20 stderr lines; is_error shows the result', async (t) => {
  const dir = await tempDir(t);
  const fail = parseResult(await turn(dir, 'FAIL').done);
  assert.equal(fail.ok, false);
  assert.equal(fail.text.split('\n').length, 20);
  assert.match(fail.text, /^err line 6\n[\s\S]*err line 25$/);
  const isErr = parseResult(await turn(dir, 'IS_ERROR').done);
  assert.deepEqual([isErr.ok, isErr.text], [false, 'Something went wrong on the CLI side.']);
});

test('timeout and Stop kill the process tree', async (t) => {
  const dir = await tempDir(t);
  const started = Date.now();
  const timedOut = await turn(dir, 'HANG', { timeoutMs: 800 }).done;
  assert.equal(timedOut.reason, 'timeout');
  assert.ok(Date.now() - started < 10000);
  assert.match(parseResult(timedOut, { timeoutSec: 1 }).text, /Timed out after 1 s/);
  const run = turn(dir, 'HANG');
  setTimeout(run.stop, 500);
  const stopped = await run.done;
  assert.equal(stopped.reason, 'stopped');
  assert.match(parseResult(stopped).text, /^Stopped/);
});

test('the .cmd shell fallback runs with quoted arguments', async (t) => {
  const dir = await tempDir(t);
  const cmd = join(dir, 'fake claude.cmd');
  writeFileSync(cmd, `@echo off\r\n"${process.execPath}" "${FAKE}" %*\r\n`);
  const r = parseResult(await runTurn({ resolved: { path: cmd, shell: true }, cwd: dir, args: buildArgs(), stdin: 'via cmd', timeoutMs: 20000 }).done);
  assert.equal(r.ok, true, r.text);
  assert.deepEqual(log(dir)[0].argv.slice(-2), ['--append-system-prompt', IN_APP_PROMPT], 'the prompt arrives as one argument');
});

/* ── Safety net (SPECS 9.4, 12) ─────────────────────────────────────────── */

import { snapshot, checkTurn, undoTurn, lineDiff, changedKeys } from '../lib/claude.js';

const CONFIG = `${JSON.stringify({ repoRoot: 'C:/Code', stalls: [] }, null, 2)}\n`;
const PROJECTS = `${JSON.stringify({ version: 1, projects: [{ id: 'a', name: 'A', folder: null, deadline: null, roadmap: null, notes: '', archived: false, milestones: [] }], ignoredFolders: [] }, null, 2)}\n`;

async function dataDir(t) {
  const dir = await tempDir(t);
  writeFileSync(join(dir, 'config.json'), CONFIG);
  writeFileSync(join(dir, 'projects.json'), PROJECTS);
  return dir;
}
const read = (dir, f) => readFileSync(join(dir, f), 'utf8');

async function guardedTurn(dir, text) {
  const snap = await snapshot(dir);
  await turn(dir, text).done;
  return { snap, result: await checkTurn(dir, snap) };
}

test('a valid edit: a Changes line per file, with keys and line counts', async (t) => {
  const dir = await dataDir(t);
  const { result } = await guardedTurn(dir, 'EDIT_CONFIG and EDIT_PROJECTS');
  assert.equal(result.restored, undefined);
  assert.deepEqual(result.changes.map((c) => [c.file, c.keys.join(','), c.added, c.removed]), [
    ['config.json', 'note', 2, 1],   // the new key, plus a comma on the line above
    ['projects.json', 'projects', 1, 1],
  ]);
  assert.match(read(dir, 'config.json'), /edited by fake claude/);
});

test('no edit: no changes', async (t) => {
  const dir = await dataDir(t);
  const { result } = await guardedTurn(dir, 'just talk');
  assert.deepEqual(result.changes, []);
});

test('an invalid edit is restored: broken JSON, or projects.json failing its rules', async (t) => {
  for (const kind of ['CORRUPT', 'BAD_PROJECTS', 'EDIT_PROJECTS and CORRUPT']) {
    const dir = await dataDir(t);
    const { result } = await guardedTurn(dir, kind);
    assert.match(result.restored, /^Claude's edit was invalid and was undone: /, kind);
    assert.equal(read(dir, 'config.json'), CONFIG, `${kind}: config restored`);
    assert.equal(read(dir, 'projects.json'), PROJECTS, `${kind}: projects restored, even if valid`);
  }
});

test('the safety net also covers a stopped turn', async (t) => {
  const dir = await dataDir(t);
  const snap = await snapshot(dir);
  writeFileSync(join(dir, 'config.json'), '{ "half": ');   // as if killed mid-edit
  const result = await checkTurn(dir, snap);
  assert.match(result.restored, /config\.json is not valid JSON/);
  assert.equal(read(dir, 'config.json'), CONFIG);
});

test('undo restores both files; refused once either changed since', async (t) => {
  const dir = await dataDir(t);
  const first = await guardedTurn(dir, 'EDIT_CONFIG');
  await undoTurn(dir, first.snap, first.result.after);
  assert.equal(read(dir, 'config.json'), CONFIG);

  const second = await guardedTurn(dir, 'EDIT_CONFIG');
  writeFileSync(join(dir, 'projects.json'), PROJECTS.replace('"A"', '"A2"'));   // the app or a hand edit, later
  await assert.rejects(undoTurn(dir, second.snap, second.result.after), (err) => err.code === 'CONFLICT' && /Changed since; undo by hand or ask Claude/.test(err.message));
  assert.match(read(dir, 'config.json'), /edited by fake claude/, 'nothing restored');
});

test('lineDiff and changedKeys', () => {
  assert.deepEqual(lineDiff('a\nb\nc', 'a\nc\nd\ne'), { added: 2, removed: 1 });
  assert.deepEqual(lineDiff('', 'x'), { added: 1, removed: 0 });
  assert.deepEqual(changedKeys('{"a":1,"b":[1]}', '{"a":1,"b":[2],"c":0}'), ['b', 'c']);
});
