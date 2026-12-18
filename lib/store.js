// All JSON file IO goes through here (SPECS 3.4).
//
// A file's version is the SHA-1 of its bytes. A write names the version it was
// based on; if the file changed since (a hand edit, the /cc skill, Ask Claude),
// the write is refused with ConflictError instead of silently clobbering it.
// A missing file has version null, so "create it" is just a write based on null.

import { readFile, writeFile, rename, unlink } from 'node:fs/promises';
import { createHash } from 'node:crypto';

export class ConflictError extends Error {
  constructor(path) {
    super(`${path} changed outside the app.`);
    this.name = 'ConflictError';
    this.code = 'CONFLICT';
  }
}

export function versionOf(bytes) {
  return createHash('sha1').update(bytes).digest('hex');
}

/** A file's bytes, or null when it doesn't exist. */
export async function readBytes(path) {
  try {
    return await readFile(path);
  } catch (err) {
    if (err.code === 'ENOENT') return null;
    throw err;
  }
}

/**
 * Read and parse a JSON file.
 * Returns { data, version }. A missing file returns { data: fallback, version: null }
 * (fallback defaults to null). Invalid JSON throws, with the path in the message;
 * the caller decides what an invalid file means.
 */
export async function read(path, { fallback = null } = {}) {
  const bytes = await readBytes(path);
  if (bytes === null) return { data: fallback, version: null };
  // Tolerate a BOM: Windows editors like to add one, and JSON.parse rejects it.
  const text = bytes.toString('utf8').replace(/^﻿/, '');
  try {
    return { data: JSON.parse(text), version: versionOf(bytes) };
  } catch (err) {
    throw new SyntaxError(`${path} is not valid JSON: ${err.message}`);
  }
}

export function serialize(data) {
  return `${JSON.stringify(data, null, 2)}\n`;
}

// On Windows a rename over a file can fail briefly while another process
// (an editor, antivirus, the indexer) holds it open. Retry a few times.
async function renameWithRetry(from, to, attempts = 5) {
  for (let i = 1; ; i++) {
    try {
      return await rename(from, to);
    } catch (err) {
      if (i >= attempts || !['EPERM', 'EBUSY', 'EACCES'].includes(err.code)) throw err;
      await new Promise((r) => setTimeout(r, 40 * i));
    }
  }
}

/** Write bytes atomically: temp file, then rename over the original. */
export async function writeAtomic(path, bytes) {
  const tmp = `${path}.tmp`;
  await writeFile(tmp, bytes);
  try {
    await renameWithRetry(tmp, path);
  } catch (err) {
    await unlink(tmp).catch(() => {});
    throw err;
  }
}

/**
 * Write `data` as pretty JSON, but only if the file is still at `baseVersion`.
 * Throws ConflictError (and writes nothing) otherwise. Returns the new version.
 */
export async function write(path, data, baseVersion) {
  const current = await readBytes(path);
  const currentVersion = current === null ? null : versionOf(current);
  if (currentVersion !== (baseVersion ?? null)) throw new ConflictError(path);
  const bytes = Buffer.from(serialize(data), 'utf8');
  await writeAtomic(path, bytes);
  return versionOf(bytes);
}
