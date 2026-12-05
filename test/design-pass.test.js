// Helpers added with the design pass: artwork folder (SPECS 4.1), the since
// line (8.7), main language for the shelf (5.6) and the new settings keys.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { listArtwork, artworkFile, isImageName } from '../lib/artwork.js';
import { sinceLabel, sinceLine } from '../lib/since.js';
import { languageOf } from '../lib/git.js';
import { normalize, checkSettingsPatch, DEFAULTS } from '../lib/settings.js';

async function tempDir(t) {
  const dir = await mkdtemp(join(tmpdir(), 'cc-design-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

/* ── Artwork ─────────────────────────────────────────────────────────────── */

test('listArtwork reports unset, missing and empty folders', async (t) => {
  assert.equal((await listArtwork(null)).problem, 'unset');
  const dir = await tempDir(t);
  assert.equal((await listArtwork(join(dir, 'nope'))).problem, 'missing');
  await writeFile(join(dir, 'notes.txt'), 'x');
  assert.equal((await listArtwork(dir)).problem, 'empty');
});

test('listArtwork lists only the folder\'s own images, sorted', async (t) => {
  const dir = await tempDir(t);
  for (const f of ['b.PNG', 'a.jpg', '.hidden.png', 'c.txt']) await writeFile(join(dir, f), 'x');
  await mkdir(join(dir, 'sub.png'));
  const out = await listArtwork(dir);
  assert.equal(out.problem, null);
  assert.deepEqual(out.files, ['a.jpg', 'b.PNG']);
});

test('artworkFile resolves plain image names and refuses everything else', () => {
  const dir = 'C:/Art';
  const ok = artworkFile(dir, '/my%20piece.webp');
  assert.equal(ok.type, 'image/webp');
  assert.ok(ok.path.endsWith('my piece.webp'));
  assert.equal(artworkFile(dir, '/..%2Fsecret.png'), null);
  assert.equal(artworkFile(dir, '/sub/a.png'), null);
  assert.equal(artworkFile(dir, '/a.svg'), null);
  assert.equal(artworkFile(dir, '/%E0%A4%A'), null);
  assert.equal(artworkFile(null, '/a.png'), null);
  assert.equal(isImageName('.png'), false);
});

/* ── Since line ──────────────────────────────────────────────────────────── */

test('sinceLabel names the day by calendar distance', () => {
  const now = new Date(2026, 11, 5, 15, 0);   // Saturday
  assert.equal(sinceLabel(new Date(2026, 11, 5, 9, 0).toISOString(), now), 'this morning');
  assert.equal(sinceLabel(new Date(2026, 11, 5, 13, 0).toISOString(), now), 'earlier today');
  assert.equal(sinceLabel(new Date(2026, 11, 4, 23, 0).toISOString(), now), 'yesterday');
  assert.equal(sinceLabel(new Date(2026, 11, 2, 10, 0).toISOString(), now), 'Wednesday');
  assert.equal(sinceLabel(new Date(2026, 10, 3, 10, 0).toISOString(), now), '3 Nov');
});

test('sinceLine counts commits and ticks, and says nothing when nothing changed', () => {
  const now = new Date(2026, 11, 5, 15, 0);
  const seen = new Date(2026, 11, 4, 20, 0).toISOString();
  assert.equal(sinceLine(null, { repos: [{ name: 'a', commits: 3 }] }, now), null);
  assert.equal(sinceLine(seen, { repos: [{ name: 'a', commits: 0 }], ticks: [] }, now), null);
  assert.equal(
    sinceLine(seen, { repos: [{ name: 'a', commits: 13 }, { name: 'b', commits: 1 }, { name: 'c', commits: 0 }], ticks: [{ project: 'Command Center', count: 2 }] }, now),
    'Since yesterday: 14 commits in 2 repos. Command Center ticked 2 roadmap items.',
  );
  assert.equal(sinceLine(seen, { repos: [{ name: 'a', commits: 1 }] }, now), 'Since yesterday: 1 commit in 1 repo.');
});

/* ── Main language ───────────────────────────────────────────────────────── */

test('languageOf picks the most common known extension', () => {
  assert.equal(languageOf(['a.ts', 'b.ts', 'c.js', 'README.md']), 'TypeScript');
  assert.equal(languageOf(['paper.TEX', 'refs.bib', 'fig.png']), 'TeX');
  assert.equal(languageOf(['.github/workflow', 'dir.v2/Makefile']), null);
  assert.equal(languageOf([]), null);
});

/* ── Settings keys ───────────────────────────────────────────────────────── */

test('normalize keeps valid artwork keys and lastSeen, drops bad ones', () => {
  const good = normalize({ artworkDir: 'C:/Art', artworkMinutes: 5, lastSeen: '2026-12-04T20:00:00.000Z' });
  assert.equal(good.artworkDir, 'C:/Art');
  assert.equal(good.artworkMinutes, 5);
  assert.equal(good.lastSeen, '2026-12-04T20:00:00.000Z');
  const bad = normalize({ artworkDir: '', artworkMinutes: 90, lastSeen: 'soon' });
  assert.equal(bad.artworkDir, null);
  assert.equal(bad.artworkMinutes, DEFAULTS.artworkMinutes);
  assert.equal('lastSeen' in bad, false);
});

test('checkSettingsPatch validates the artwork folder and minutes', () => {
  assert.deepEqual(checkSettingsPatch({ artworkDir: 'C:\\Users\\me\\Art\\' }), { artworkDir: 'C:/Users/me/Art' });
  assert.deepEqual(checkSettingsPatch({ artworkDir: null }), { artworkDir: null });
  assert.throws(() => checkSettingsPatch({ artworkDir: 'Art' }), /full path/);
  assert.throws(() => checkSettingsPatch({ artworkMinutes: 0 }), /1 to 60/);
  assert.throws(() => checkSettingsPatch({ lastSeen: '2026-12-05' }), /can't be set here/);
});

test('skyMotion defaults on, keeps a boolean and refuses anything else', () => {
  assert.equal(DEFAULTS.skyMotion, true);
  assert.equal(normalize({}).skyMotion, true);
  assert.equal(normalize({ skyMotion: false }).skyMotion, false);
  assert.equal(normalize({ skyMotion: 'no' }).skyMotion, true);
  assert.deepEqual(checkSettingsPatch({ skyMotion: false }), { skyMotion: false });
  assert.throws(() => checkSettingsPatch({ skyMotion: 0 }), /on or off/);
});
