import { execFile } from 'node:child_process';
import { existsSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';

/** Comparable form of a path: absolute, forward slashes, case-folded on Windows. */
export function normPath(p) {
  const abs = resolve(p).replace(/\\/g, '/');
  return process.platform === 'win32' ? abs.toLowerCase() : abs;
}

function listDirs(dir) {
  try {
    return readdirSync(dir, { withFileTypes: true })
      .filter((e) => e.isDirectory() && !e.name.startsWith('.') && !SKIP_DIRS.has(e.name))
      .map((e) => e.name);
  } catch {
    return [];
  }
}

const SKIP_DIRS = new Set(['node_modules', '.git', 'build', 'dist', 'out']);

// Every git call goes through here. Async, so a repo's calls — and many repos —
// run concurrently: on Windows each process spawn costs ~20ms, and running ~180
// of them back to back took 4 seconds per page load.
// Any failure means "this repo can't tell us", which is a valid answer — never a crash.
export function git(dir, args) {
  return new Promise((done) => {
    execFile('git', ['-C', dir, ...args], { encoding: 'utf8', timeout: 5000, windowsHide: true }, (err, stdout) =>
      done(err ? null : stdout.trim())
    );
  });
}

/**
 * One `git status --porcelain=v2 --branch` call answers four questions that used
 * to be four separate spawns: branch, upstream, ahead/behind, and whether the
 * working tree is dirty.
 */
function parseStatus(out) {
  const s = { head: null, branch: null, upstream: null, ahead: 0, behind: 0, hasUncommitted: false };
  for (const line of (out || '').split('\n')) {
    if (line.startsWith('# branch.oid ')) {
      const oid = line.slice(13);
      s.head = /^[0-9a-f]{7,}$/.test(oid) ? oid : null;   // "(initial)" in an empty repo
    } else if (line.startsWith('# branch.head ')) s.branch = line.slice(14);
    else if (line.startsWith('# branch.upstream ')) s.upstream = line.slice(18);
    else if (line.startsWith('# branch.ab ')) {
      const m = line.match(/\+(\d+) -(\d+)/);
      if (m) { s.ahead = Number(m[1]); s.behind = Number(m[2]); }
    } else if (line && !line.startsWith('#')) s.hasUncommitted = true;
  }
  return s;
}

function firstOfMonthISO(now = new Date()) {
  return new Date(now.getFullYear(), now.getMonth(), 1).toISOString();
}

/**
 * Projects under a root: every directory one level down (not every project is
 * a git repo), plus any git repo nested deeper — ephemeris-plugins lives inside
 * ephemeris-notes, and a one-level scan never saw it.
 *
 * `exclude` holds normalized paths of other roots, so C:/Data/Projects doesn't list
 * C:/Data/Projects/LaTeX as a project when LaTeX is a root of its own.
 */
export function discoverProjects(root, { exclude = new Set(), nestedDepth = 3 } = {}) {
  const isExcluded = (rel) => exclude.has(normPath(join(root, rel)));
  const top = listDirs(root).filter((name) => !isExcluded(name));
  const found = [...top];

  const walk = (rel, depthLeft) => {
    if (depthLeft <= 0) return;
    for (const child of listDirs(join(root, rel))) {
      const childRel = `${rel}/${child}`;
      if (isExcluded(childRel)) continue;
      if (existsSync(join(root, childRel, '.git'))) found.push(childRel);
      walk(childRel, depthLeft - 1);
    }
  };
  for (const name of top) walk(name, nestedDepth - 1);

  return found.sort((a, b) => a.localeCompare(b));
}

/**
 * Newest file mtime under a directory — the only "last touched" signal available
 * for work that isn't in version control. Bounded so a stray huge folder can't
 * stall a page load.
 */
function newestMtime(dir, budget = { files: 4000 }) {
  let newest = 0;
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return 0;
  }
  for (const entry of entries) {
    if (budget.files-- <= 0) break;
    if (entry.name.startsWith('.') || SKIP_DIRS.has(entry.name)) continue;
    const path = join(dir, entry.name);
    try {
      if (entry.isDirectory()) newest = Math.max(newest, newestMtime(path, budget));
      else newest = Math.max(newest, statSync(path).mtimeMs);
    } catch {
      /* unreadable entry — skip */
    }
  }
  return newest;
}

function countFiles(dir, ext, budget = { files: 4000 }) {
  let n = 0;
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return 0;
  }
  for (const entry of entries) {
    if (budget.files-- <= 0) break;
    if (entry.name.startsWith('.') || SKIP_DIRS.has(entry.name)) continue;
    if (entry.isDirectory()) n += countFiles(join(dir, entry.name), ext, budget);
    else if (entry.name.endsWith(ext)) n += 1;
  }
  return n;
}

/**
 * Read one project. A project may be a git repo or just a folder of work —
 * C:/Data/Projects/LaTeX is mostly the latter, and pretending otherwise would make
 * 13 of 16 real projects invisible.
 */
export async function readProject(root, dir) {
  const path = join(root, dir);

  if (!existsSync(path)) return { path, exists: false, isRepo: false };
  if (!existsSync(join(path, '.git'))) {
    const mtime = newestMtime(path);
    return {
      path,
      exists: true,
      isRepo: false,
      lastActivity: mtime ? new Date(mtime).toISOString() : null,
      texFiles: countFiles(path, '.tex'),
    };
  }

  // Five spawns, all at once (was eight, one after another).
  const [status, lastCommit, remoteUrl, thisMonth, total] = await Promise.all([
    git(path, ['status', '--porcelain=v2', '--branch']),
    git(path, ['log', '-1', '--format=%cI']),
    git(path, ['remote', 'get-url', 'origin']),
    git(path, ['rev-list', '--count', `--since=${firstOfMonthISO()}`, 'HEAD']),
    git(path, ['rev-list', '--count', 'HEAD']),
  ]);
  const s = parseStatus(status);

  return {
    path,
    exists: true,
    isRepo: true,
    branch: s.branch,
    head: s.head,
    lastCommit,
    lastActivity: lastCommit,
    remoteUrl,
    upstream: s.upstream,
    ahead: s.ahead,
    behind: s.behind,
    hasUncommitted: s.hasUncommitted,
    commitsThisMonth: Number(thisMonth) || 0,
    totalCommits: Number(total) || 0,
  };
}

// File extension → language, for the shipped shelf's spine colour (SPECS 5.6).
// Counted by tracked files, not bytes, so it is an estimate of the main language.
export const LANGUAGE_BY_EXT = Object.freeze({
  '.ts': 'TypeScript', '.tsx': 'TypeScript', '.mts': 'TypeScript', '.cts': 'TypeScript',
  '.js': 'JavaScript', '.jsx': 'JavaScript', '.mjs': 'JavaScript', '.cjs': 'JavaScript',
  '.kt': 'Kotlin', '.kts': 'Kotlin', '.java': 'Java',
  '.tex': 'TeX', '.sty': 'TeX', '.cls': 'TeX', '.bib': 'TeX',
  '.m': 'MATLAB', '.mlx': 'MATLAB',
  '.py': 'Python', '.ipynb': 'Jupyter Notebook',
  '.c': 'C', '.h': 'C', '.cpp': 'C++', '.cc': 'C++', '.hpp': 'C++',
  '.cs': 'C#', '.rs': 'Rust', '.go': 'Go', '.swift': 'Swift', '.rb': 'Ruby', '.php': 'PHP',
  '.html': 'HTML', '.css': 'CSS', '.scss': 'SCSS', '.vue': 'Vue', '.svelte': 'Svelte',
  '.sh': 'Shell', '.ps1': 'PowerShell', '.lua': 'Lua', '.dart': 'Dart', '.r': 'R', '.jl': 'Julia',
});

/** The most common language among a list of file paths, or null. */
export function languageOf(files) {
  const counts = new Map();
  for (const f of files) {
    const dot = f.lastIndexOf('.');
    const lang = dot > f.lastIndexOf('/') ? LANGUAGE_BY_EXT[f.slice(dot).toLowerCase()] : undefined;
    if (lang) counts.set(lang, (counts.get(lang) || 0) + 1);
  }
  let best = null;
  for (const [lang, k] of counts) if (!best || k > best[1]) best = [lang, k];
  return best ? best[0] : null;
}

/** Main language of a repo's tracked files at HEAD, or null. */
export async function mainLanguage(path) {
  const out = await git(path, ['ls-files']);
  return out ? languageOf(out.split(/\r?\n/)) : null;
}
