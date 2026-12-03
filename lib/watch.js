// Live refresh (SPECS 3.5): watch the data folder for config.json and
// projects.json, debounced.
//
// Windows fires several events for one save, and an atomic write (temp file,
// then rename) fires events for the temp name too. Matching exact file names
// and waiting for a quiet 250 ms turns all of that into one call.

import { watch } from 'node:fs';

export const WATCHED_FILES = Object.freeze(['config.json', 'projects.json']);

/**
 * Call onChange(names) once things settle after a watched file changes.
 * Returns { close }. Errors (the folder vanishing, say) close the watcher and
 * go to onError; nothing throws.
 */
export function watchDataDir(dir, onChange, { delay = 250, files = WATCHED_FILES, onError = () => {}, fsWatch = watch } = {}) {
  const wanted = new Set(files.map((f) => f.toLowerCase()));
  const pending = new Set();
  let timer = null;
  let watcher = null;
  let closed = false;

  const flush = () => {
    timer = null;
    if (closed || !pending.size) return;
    const names = [...pending];
    pending.clear();
    try {
      onChange(names);
    } catch (err) {
      onError(err);
    }
  };

  const close = () => {
    closed = true;
    clearTimeout(timer);
    try { watcher?.close(); } catch { /* already closed */ }
  };

  try {
    watcher = fsWatch(dir, { persistent: false }, (_event, filename) => {
      if (closed) return;
      // Some platforms omit the name; then any event might be ours.
      const name = filename ? String(filename).toLowerCase() : null;
      if (name && !wanted.has(name)) return;
      if (name) pending.add(files.find((f) => f.toLowerCase() === name));
      else files.forEach((f) => pending.add(f));
      clearTimeout(timer);
      timer = setTimeout(flush, delay);
    });
    watcher.on('error', (err) => { close(); onError(err); });
  } catch (err) {
    closed = true;
    onError(err);
  }

  return { close };
}
