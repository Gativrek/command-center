import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile, rm, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { read, write, ConflictError, versionOf } from '../lib/store.js';

async function tempDir(t) {
  const dir = await mkdtemp(join(tmpdir(), 'cc-store-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

test('read of a missing file gives the fallback and version null', async (t) => {
  const dir = await tempDir(t);
  const r = await read(join(dir, 'nope.json'), { fallback: { a: 1 } });
  assert.deepEqual(r, { data: { a: 1 }, version: null });
});

test('version is the SHA-1 of the file bytes', async (t) => {
  const dir = await tempDir(t);
  const p = join(dir, 'f.json');
  await writeFile(p, '{"a": 1}\n');
  const r = await read(p);
  assert.deepEqual(r.data, { a: 1 });
  assert.equal(r.version, versionOf(Buffer.from('{"a": 1}\n')));
});

test('read tolerates a BOM and names the file on bad JSON', async (t) => {
  const dir = await tempDir(t);
  const p = join(dir, 'f.json');
  await writeFile(p, '﻿{"a": 2}');
  assert.deepEqual((await read(p)).data, { a: 2 });
  await writeFile(p, '{oops');
  await assert.rejects(read(p), (e) => e instanceof SyntaxError && e.message.includes('f.json'));
});

test('write creates a missing file when based on null, pretty-printed with a trailing newline', async (t) => {
  const dir = await tempDir(t);
  const p = join(dir, 'f.json');
  const v = await write(p, { a: [1] }, null);
  const text = await readFile(p, 'utf8');
  assert.equal(text, '{\n  "a": [\n    1\n  ]\n}\n');
  assert.equal(v, versionOf(Buffer.from(text)));
});

test('write succeeds at the current version and returns the new one', async (t) => {
  const dir = await tempDir(t);
  const p = join(dir, 'f.json');
  const v1 = await write(p, { n: 1 }, null);
  const v2 = await write(p, { n: 2 }, v1);
  assert.notEqual(v1, v2);
  assert.deepEqual(await read(p), { data: { n: 2 }, version: v2 });
});

test('write after an outside change throws ConflictError and writes nothing', async (t) => {
  const dir = await tempDir(t);
  const p = join(dir, 'f.json');
  const v1 = await write(p, { n: 1 }, null);
  await writeFile(p, '{"edited": "by hand"}\n');
  await assert.rejects(write(p, { n: 2 }, v1), ConflictError);
  assert.equal(await readFile(p, 'utf8'), '{"edited": "by hand"}\n');
  assert.deepEqual(await readdir(dir), ['f.json'], 'no temp file left behind');
});

test('write based on null conflicts when the file appeared meanwhile', async (t) => {
  const dir = await tempDir(t);
  const p = join(dir, 'f.json');
  await writeFile(p, '{}');
  await assert.rejects(write(p, { n: 1 }, null), ConflictError);
});

test('write based on a version conflicts when the file was deleted', async (t) => {
  const dir = await tempDir(t);
  const p = join(dir, 'f.json');
  const v = await write(p, { n: 1 }, null);
  await rm(p);
  await assert.rejects(write(p, { n: 2 }, v), ConflictError);
});
