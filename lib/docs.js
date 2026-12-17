// Project docs (SPECS 6.4): which ones exist, and reading them safely.
//
// The renderer names a doc by a path relative to the project folder. Before
// anything is read, that path is resolved, symlinks and junctions included,
// and refused unless the real file is a .md file inside the folder's real path.

import { readdirSync } from 'node:fs';
import { readdir, realpath, stat, readFile } from 'node:fs/promises';
import { resolve, relative, isAbsolute, extname, join } from 'node:path';

export const DOC_ORDER = ['README.md', 'KICKOFF.md', 'GOALS.md', 'SPECS.md', 'ROADMAP.md', 'PROGRESS.md', 'DECISIONS.md', 'CLAUDE.md'];
export const MAX_DOC_BYTES = 2 * 1024 * 1024;
/** Where project docs may sit: the folder root, then docs/ (many projects keep them there). */
export const DOC_DIRS = ['', 'docs'];
export const ROADMAP_PATHS = ['ROADMAP.md', 'docs/ROADMAP.md'];

export class DocPathError extends Error {
  constructor(message) {
    super(message);
    this.name = 'DocPathError';
  }
}

function rootEntries(folder) {
  try {
    return readdirSync(folder, { withFileTypes: true }).filter((e) => e.isFile());
  } catch {
    return [];
  }
}

/** The first of `names` present at the folder root, case-insensitive, as spelled on disk. */
export function rootFile(folder, names) {
  const byLower = new Map(rootEntries(folder).map((e) => [e.name.toLowerCase(), e.name]));
  for (const n of names) {
    const hit = byLower.get(n.toLowerCase());
    if (hit) return hit;
  }
  return null;
}

/**
 * The first of `paths` that exists, case-insensitive, as spelled on disk.
 * A path is a file name at the root or one level down ("docs/ROADMAP.md").
 */
export function firstFile(folder, paths) {
  for (const p of paths) {
    const cut = p.lastIndexOf('/');
    const dir = cut < 0 ? '' : p.slice(0, cut);
    const hit = rootFile(dir ? join(folder, dir) : folder, [p.slice(cut + 1)]);
    if (hit) return dir ? `${dir}/${hit}` : hit;
  }
  return null;
}

/** Docs at the folder root, or in docs/ when not at the root, in SPECS order: [{ name, relPath, size }]. */
export async function listDocs(folder) {
  if (!folder) return [];
  const dirs = [];
  for (const dir of DOC_DIRS) {
    try {
      const entries = await readdir(dir ? join(folder, dir) : folder, { withFileTypes: true });
      dirs.push({ dir, byLower: new Map(entries.filter((e) => e.isFile()).map((e) => [e.name.toLowerCase(), e.name])) });
    } catch {
      if (!dir) return [];   // no folder, no docs
    }
  }
  const out = [];
  for (const name of DOC_ORDER) {
    const found = dirs.find((d) => d.byLower.has(name.toLowerCase()));
    if (!found) continue;
    const actual = found.byLower.get(name.toLowerCase());
    const relPath = found.dir ? `${found.dir}/${actual}` : actual;
    const size = await stat(join(folder, relPath)).then((s) => s.size, () => null);
    out.push({ name, relPath, size });
  }
  return out;
}

/** Every .md file at the folder root, as spelled on disk, sorted. */
export function listRootMarkdown(folder) {
  if (!folder) return [];
  return rootEntries(folder)
    .map((e) => e.name)
    .filter((n) => extname(n).toLowerCase() === '.md')
    .sort((a, b) => a.localeCompare(b));
}

/** The roadmap choices for Edit project: root .md files, then docs/*.md. */
export function listRoadmapChoices(folder) {
  if (!folder) return [];
  return [...listRootMarkdown(folder), ...listRootMarkdown(join(folder, 'docs')).map((n) => `docs/${n}`)];
}

const isMd = (p) => extname(p).toLowerCase() === '.md';

function inside(base, target) {
  const rel = relative(base, target);
  return rel !== '' && !rel.startsWith('..') && !isAbsolute(rel);
}

/**
 * Resolve `relPath` against `folder` and return the real path of the file,
 * or throw DocPathError. Rules: relative, no drive or stream syntax, .md,
 * and the real path (after symlinks) inside the folder's real path.
 */
export async function resolveDoc(folder, relPath) {
  if (!folder) throw new DocPathError('This project has no folder.');
  if (typeof relPath !== 'string' || !relPath.trim() || relPath.includes('\0')) {
    throw new DocPathError('No document named.');
  }
  if (isAbsolute(relPath) || relPath.includes(':')) throw new DocPathError('Only paths inside the project folder can be opened.');
  if (!isMd(relPath)) throw new DocPathError('Only .md files can be opened.');

  let base;
  try {
    base = await realpath(folder);
  } catch {
    throw new DocPathError('The project folder was not found.');
  }
  const lexical = resolve(base, relPath);
  if (!inside(base, lexical)) throw new DocPathError('Only paths inside the project folder can be opened.');

  let real;
  try {
    real = await realpath(lexical);
  } catch {
    throw new DocPathError(`${relPath} was not found.`);
  }
  if (!inside(base, real)) throw new DocPathError('Only paths inside the project folder can be opened.');
  if (!isMd(real)) throw new DocPathError('Only .md files can be opened.');
  const s = await stat(real);
  if (!s.isFile()) throw new DocPathError(`${relPath} is not a file.`);
  return { path: real, size: s.size };
}

/** { text, size } or, over 2 MB, { tooLarge: true, size } (SPECS 6.4). */
export async function readDoc(folder, relPath) {
  const { path, size } = await resolveDoc(folder, relPath);
  if (size > MAX_DOC_BYTES) return { tooLarge: true, size };
  return { text: (await readFile(path, 'utf8')).replace(/^﻿/, ''), size };
}
