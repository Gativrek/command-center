// Artwork corner (SPECS 4.1): images from one folder the owner picks.
//
// Read-only. Lists the folder's own image files (no subfolders) and resolves
// a requested name back to a file inside that folder, refusing anything else.

import { readdir } from 'node:fs/promises';
import { join, extname, basename } from 'node:path';

export const IMAGE_TYPES = Object.freeze({
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.avif': 'image/avif',
});

export const isImageName = (name) => typeof name === 'string'
  && name === basename(name) && !name.startsWith('.')
  && Object.hasOwn(IMAGE_TYPES, extname(name).toLowerCase());

/**
 * { dir, files, problem }: problem is null, 'unset', 'missing' or 'empty'.
 * Files are sorted by name; the page shuffles them.
 */
export async function listArtwork(dir) {
  if (!dir) return { dir: null, files: [], problem: 'unset' };
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return { dir, files: [], problem: 'missing' };
  }
  const files = entries.filter((e) => e.isFile() && isImageName(e.name)).map((e) => e.name).sort();
  return { dir, files, problem: files.length ? null : 'empty' };
}

/** The file for a request path like "/name.png", or null when it isn't one of the folder's images. */
export function artworkFile(dir, pathname) {
  if (!dir || typeof pathname !== 'string') return null;
  let name;
  try {
    name = decodeURIComponent(pathname.replace(/^\/+/, ''));
  } catch {
    return null;
  }
  return isImageName(name) ? { path: join(dir, name), type: IMAGE_TYPES[extname(name).toLowerCase()] } : null;
}
