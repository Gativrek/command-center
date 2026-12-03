import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, writeFile, symlink } from 'node:fs/promises';
import { join } from 'node:path';
import { listDocs, listRootMarkdown, rootFile, readDoc, resolveDoc, DocPathError, MAX_DOC_BYTES } from '../lib/docs.js';
import { tempDir } from './helpers/repo.js';

async function project(t) {
  const base = await tempDir(t, 'cc-docs-');
  const folder = join(base, 'proj');
  await mkdir(join(folder, 'docs'), { recursive: true });
  await writeFile(join(folder, 'readme.md'), '# Hi\n');
  await writeFile(join(folder, 'ROADMAP.md'), '- [ ] a\n');
  await writeFile(join(folder, 'Kickoff.MD'), 'k');
  await writeFile(join(folder, 'notes.md'), 'n');
  await writeFile(join(folder, 'secret.txt'), 'no');
  await writeFile(join(folder, 'docs', 'guide.md'), 'g');
  await writeFile(join(base, 'outside.md'), 'outside');
  await mkdir(join(base, 'elsewhere'));
  await writeFile(join(base, 'elsewhere', 'leak.md'), 'leak');
  return { base, folder };
}

const rejects = (p, re) => assert.rejects(p, (e) => e instanceof DocPathError && re.test(e.message));

test('listDocs finds the named docs case-insensitively, in SPECS order', async (t) => {
  const { folder } = await project(t);
  const docs = await listDocs(folder);
  assert.deepEqual(docs.map((d) => [d.name, d.relPath]), [
    ['README.md', 'readme.md'], ['KICKOFF.md', 'Kickoff.MD'], ['ROADMAP.md', 'ROADMAP.md'],
  ]);
  assert.deepEqual(await listDocs(join(folder, 'missing')), []);
  assert.deepEqual(await listDocs(null), []);
});

test('listRootMarkdown and rootFile', async (t) => {
  const { folder } = await project(t);
  assert.deepEqual(listRootMarkdown(folder), ['Kickoff.MD', 'notes.md', 'readme.md', 'ROADMAP.md']);
  assert.equal(rootFile(folder, ['ROADMAP.md', 'KICKOFF.md']), 'ROADMAP.md');
  assert.equal(rootFile(folder, ['kickoff.md']), 'Kickoff.MD');
  assert.equal(rootFile(folder, ['GOALS.md']), null);
});

test('reads .md files inside the folder, nested ones included', async (t) => {
  const { folder } = await project(t);
  assert.equal((await readDoc(folder, 'readme.md')).text, '# Hi\n');
  assert.equal((await readDoc(folder, 'docs/guide.md')).text, 'g');
  assert.equal((await readDoc(folder, 'docs/../notes.md')).text, 'n', '.. that stays inside is fine');
});

test('refuses .. escapes, absolute paths, drive syntax and non-.md files', async (t) => {
  const { base, folder } = await project(t);
  await rejects(readDoc(folder, '../outside.md'), /inside the project folder/);
  await rejects(readDoc(folder, 'docs/../../outside.md'), /inside the project folder/);
  await rejects(readDoc(folder, join(base, 'outside.md')), /inside the project folder/);
  await rejects(readDoc(folder, 'C:outside.md'), /inside the project folder/);
  await rejects(readDoc(folder, 'readme.md:stream.md'), /inside the project folder/);
  await rejects(readDoc(folder, 'secret.txt'), /Only \.md/);
  await rejects(readDoc(folder, 'nope.md'), /not found/);
  await rejects(readDoc(folder, ''), /No document/);
  await rejects(readDoc(null, 'readme.md'), /no folder/);
  await rejects(readDoc(join(base, 'gone'), 'readme.md'), /folder was not found/);
});

test('refuses a directory link (junction) that leads outside', async (t) => {
  const { base, folder } = await project(t);
  await symlink(join(base, 'elsewhere'), join(folder, 'linked'), 'junction');
  await rejects(readDoc(folder, 'linked/leak.md'), /inside the project folder/);
});

test('refuses a file link that leads outside, or to a non-.md file', async (t) => {
  const { base, folder } = await project(t);
  try {
    await symlink(join(base, 'outside.md'), join(folder, 'link.md'), 'file');
    await symlink(join(folder, 'secret.txt'), join(folder, 'secret.md'), 'file');
  } catch (err) {
    if (err.code === 'EPERM') return t.skip('file symlinks need Developer Mode or admin on Windows');
    throw err;
  }
  await rejects(readDoc(folder, 'link.md'), /inside the project folder/);
  await rejects(readDoc(folder, 'secret.md'), /Only \.md/);
});

test('files over 2 MB are not read', async (t) => {
  const { folder } = await project(t);
  await writeFile(join(folder, 'big.md'), Buffer.alloc(MAX_DOC_BYTES + 1, 0x61));
  assert.deepEqual(await readDoc(folder, 'big.md'), { tooLarge: true, size: MAX_DOC_BYTES + 1 });
  assert.equal((await resolveDoc(folder, 'big.md')).size, MAX_DOC_BYTES + 1);
});
