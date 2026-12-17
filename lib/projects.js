// projects.json: validation, ids, changes and queries (SPECS 3.3, 4, 6.9).
//
// Changes are pure: each takes the file's data and returns a new copy, like
// the decide/undo rules, so main can write the result through store.write
// with the version the renderer last saw. Fields the app does not know are
// kept as they are.

import { randomBytes } from 'node:crypto';
import { isISODate, addDays } from './dates.js';
import { normPath } from './git.js';

export class ProjectError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ProjectError';
  }
}

export const emptyProjects = () => ({ version: 1, projects: [], ignoredFolders: [] });

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isStr = (v) => typeof v === 'string';
const nonEmpty = (v) => isStr(v) && v.trim() !== '';
const absent = (v) => v === undefined || v === null;
const ID_RE = /^[a-z0-9-]+$/;
const HUES = 6;

/** A project's hue: its own `hue` once set, else its place in the file (SPECS 4). */
export const hueOf = (projects, i) => (Number.isInteger(projects[i]?.hue) ? projects[i].hue : Math.max(0, i) % HUES);

/** The least-used hue among the projects, lowest first, for a new project. */
function freeHue(projects) {
  const used = Array(HUES).fill(0);
  projects.forEach((_, i) => { used[hueOf(projects, i)] += 1; });
  return used.indexOf(Math.min(...used));
}

/* ── Validation ───────────────────────────────────────────────────────────── */

function checkMilestone(m, where) {
  if (!isObj(m)) return `${where} must be an object`;
  if (!nonEmpty(m.id)) return `${where}: id must be a non-empty string`;
  if (!nonEmpty(m.title)) return `${where}: title is required`;
  if (!isISODate(m.end)) return `${where}: end must be a date YYYY-MM-DD`;
  if (!absent(m.start) && !isISODate(m.start)) return `${where}: start must be a date YYYY-MM-DD or null`;
  if (!absent(m.start) && m.start > m.end) return `${where}: start is after the due date (end)`;
  if (m.done !== undefined && typeof m.done !== 'boolean') return `${where}: done must be true or false`;
  if (!absent(m.doneAt) && !isISODate(m.doneAt)) return `${where}: doneAt must be a date YYYY-MM-DD or null`;
  if (m.note !== undefined && !isStr(m.note)) return `${where}: note must be text`;
  return null;
}

function checkProject(p, where) {
  if (!isObj(p)) return `${where} must be an object`;
  if (!isStr(p.id) || !ID_RE.test(p.id)) return `${where}: id must use only a-z, 0-9 and -`;
  if (!nonEmpty(p.name)) return `${where}: name is required`;
  if (!absent(p.folder) && !nonEmpty(p.folder)) return `${where}: folder must be a path or null`;
  if (!absent(p.deadline) && !isISODate(p.deadline)) return `${where}: deadline must be a date YYYY-MM-DD or null`;
  if (!absent(p.roadmap) && !nonEmpty(p.roadmap)) return `${where}: roadmap must be a file name or null`;
  if (p.notes !== undefined && !isStr(p.notes)) return `${where}: notes must be text`;
  if (p.archived !== undefined && typeof p.archived !== 'boolean') return `${where}: archived must be true or false`;
  if (p.hue !== undefined && !(Number.isInteger(p.hue) && p.hue >= 0 && p.hue < HUES)) return `${where}: hue must be a whole number from 0 to 5`;
  if (p.milestones !== undefined) {
    if (!Array.isArray(p.milestones)) return `${where}: milestones must be a list`;
    const ids = new Set();
    for (const [i, m] of p.milestones.entries()) {
      const label = `${where} milestone ${i + 1}${nonEmpty(m?.title) ? ` ("${m.title}")` : ''}`;
      const err = checkMilestone(m, label);
      if (err) return err;
      if (ids.has(m.id)) return `${label}: id "${m.id}" is used twice`;
      ids.add(m.id);
    }
  }
  return null;
}

/** Returns null when valid, otherwise a sentence naming the problem. */
export function validate(data) {
  if (!isObj(data)) return 'projects.json must hold a JSON object';
  if (data.version !== 1) return 'projects.json "version" must be 1';
  if (!Array.isArray(data.projects)) return 'projects.json "projects" must be a list';
  if (data.ignoredFolders !== undefined
    && !(Array.isArray(data.ignoredFolders) && data.ignoredFolders.every(isStr))) {
    return 'projects.json "ignoredFolders" must be a list of paths';
  }
  const ids = new Set();
  for (const [i, p] of data.projects.entries()) {
    const where = `Project ${i + 1}${nonEmpty(p?.name) ? ` ("${p.name}")` : ''}`;
    const err = checkProject(p, where);
    if (err) return err;
    if (ids.has(p.id)) return `${where}: id "${p.id}" is used twice`;
    ids.add(p.id);
  }
  return null;
}

/* ── Ids and paths ────────────────────────────────────────────────────────── */

/** "Ação Física 2027!" → "acao-fisica-2027". */
export function slugify(name) {
  const slug = String(name)
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48)
    .replace(/-+$/, '');
  return slug || 'project';
}

export function uniqueId(base, taken) {
  if (!taken.has(base)) return base;
  for (let n = 2; ; n++) if (!taken.has(`${base}-${n}`)) return `${base}-${n}`;
}

/** Forward slashes, no trailing slash; empty → null. */
export function cleanFolder(folder) {
  if (absent(folder) || (isStr(folder) && folder.trim() === '')) return null;
  if (!isStr(folder)) throw new ProjectError('Folder must be a path.');
  const f = folder.trim().replace(/\\/g, '/').replace(/\/+$/, '');
  if (!/^[a-zA-Z]:\//.test(f) && !f.startsWith('/')) throw new ProjectError('Folder must be an absolute path.');
  return f;
}

/* ── Changes ──────────────────────────────────────────────────────────────── */

function cleanName(name) {
  if (!nonEmpty(name)) throw new ProjectError('A project needs a name.');
  return name.trim();
}

function cleanDate(date, label) {
  if (absent(date) || date === '') return null;
  if (!isISODate(date)) throw new ProjectError(`${label} must be a date YYYY-MM-DD.`);
  return date;
}

function cleanRoadmap(roadmap) {
  if (absent(roadmap) || roadmap === '') return null;
  if (!isStr(roadmap) || !/^(docs\/)?[^\\/.][^\\/]*\.md$/i.test(roadmap)) {
    throw new ProjectError('Roadmap must be a .md file at the folder root or in docs/.');
  }
  return roadmap;
}

function indexOf(data, id) {
  const i = data.projects.findIndex((p) => p.id === id);
  if (i < 0) throw new ProjectError(`No project with id "${id}".`);
  return i;
}

/**
 * Add a project. `roadmap` is decided by the caller, which can look at the
 * disk: "ROADMAP.md" at the folder root, else "docs/ROADMAP.md" (SPECS 3.3).
 * Returns { data, id }.
 */
export function createProject(data, { name, folder, deadline, roadmap = null }) {
  const next = structuredClone(data);
  next.projects ||= [];
  const cleanedName = cleanName(name);
  const cleanedFolder = cleanFolder(folder);
  const id = uniqueId(slugify(cleanedName), new Set(next.projects.map((p) => p.id)));
  const hue = freeHue(next.projects);
  next.projects.push({
    id,
    name: cleanedName,
    folder: cleanedFolder,
    deadline: cleanDate(deadline, 'Deadline'),
    roadmap: cleanedFolder ? cleanRoadmap(roadmap) : null,
    notes: '',
    archived: false,
    hue,
    milestones: [],
  });
  return { data: next, id };
}

const EDITABLE = new Set(['name', 'folder', 'deadline', 'roadmap', 'notes', 'archived']);

/** Change some of a project's own fields. `id` and milestones are not editable here. */
export function updateProject(data, id, patch) {
  if (!isObj(patch)) throw new ProjectError('Nothing to change.');
  for (const key of Object.keys(patch)) {
    if (!EDITABLE.has(key)) throw new ProjectError(`"${key}" can't be changed here.`);
  }
  const next = structuredClone(data);
  const p = next.projects[indexOf(next, id)];
  if ('name' in patch) p.name = cleanName(patch.name);
  if ('folder' in patch) p.folder = cleanFolder(patch.folder);
  if ('deadline' in patch) p.deadline = cleanDate(patch.deadline, 'Deadline');
  if ('roadmap' in patch) p.roadmap = cleanRoadmap(patch.roadmap);
  if ('notes' in patch) {
    if (!isStr(patch.notes)) throw new ProjectError('Notes must be text.');
    p.notes = patch.notes;
  }
  if ('archived' in patch) {
    if (typeof patch.archived !== 'boolean') throw new ProjectError('Archived must be true or false.');
    p.archived = patch.archived;
  }
  if (!p.folder) p.roadmap = null;   // a roadmap path is relative to the folder
  return next;
}

/**
 * Move a project to just before `beforeId`, or to the end when it is null.
 * The order is the sidebar's. Every project keeps the hue it shows now: any
 * without a stored hue gets its current one written in, so moving never
 * recolours anything.
 */
export function moveProject(data, id, beforeId = null) {
  if (beforeId === id) throw new ProjectError("A project can't move before itself.");
  const next = structuredClone(data);
  next.projects.forEach((p, i) => { p.hue = hueOf(next.projects, i); });
  const [p] = next.projects.splice(indexOf(next, id), 1);
  const at = beforeId === null ? next.projects.length : indexOf(next, beforeId);
  next.projects.splice(at, 0, p);
  return next;
}

/** Remove the entry only; files are never touched. */
export function deleteProject(data, id) {
  const next = structuredClone(data);
  next.projects.splice(indexOf(next, id), 1);
  return next;
}

export function ignoreFolder(data, folder) {
  const cleaned = cleanFolder(folder);
  if (!cleaned) throw new ProjectError('No folder to ignore.');
  const next = structuredClone(data);
  next.ignoredFolders ||= [];
  const key = normPath(cleaned);
  if (!next.ignoredFolders.some((f) => normPath(f) === key)) next.ignoredFolders.push(key);
  return next;
}

/* ── Milestones (SPECS 3.3, 6.3) ───────────────────────────────────────────── */

const randomHex = () => randomBytes(2).toString('hex');

/** "m-" plus 4 random hex characters, unique within the project. */
export function newMilestoneId(taken, rand = randomHex) {
  for (let i = 0; i < 1000; i++) {
    const id = `m-${rand()}`;
    if (!taken.has(id)) return id;
  }
  throw new ProjectError('Could not find a free milestone id.');
}

function milestonesOf(next, projectId) {
  const p = next.projects[indexOf(next, projectId)];
  p.milestones ||= [];
  return p.milestones;
}

function milestoneIndex(list, milestoneId) {
  const i = list.findIndex((m) => m.id === milestoneId);
  if (i < 0) throw new ProjectError(`No milestone with id "${milestoneId}".`);
  return i;
}

function checkSpan(m) {
  if (m.start && m.start > m.end) throw new ProjectError('Start must be on or before the due date. Clear Start for a single-date milestone.');
}

const MILESTONE_EDITABLE = new Set(['title', 'start', 'end', 'note']);

/** Returns { data, id }. `end` is required; `start` is optional (SPECS 3.3). */
export function addMilestone(data, projectId, { title, start, end, note = '' } = {}, { rand } = {}) {
  const next = structuredClone(data);
  const list = milestonesOf(next, projectId);
  if (!nonEmpty(title)) throw new ProjectError('A milestone needs a title.');
  if (!isISODate(end)) throw new ProjectError('A milestone needs a due date.');
  if (!isStr(note)) throw new ProjectError('Note must be text.');
  const m = {
    id: newMilestoneId(new Set(list.map((x) => x.id)), rand),
    title: title.trim(),
    start: cleanDate(start, 'Start'),
    end,
    done: false,
    doneAt: null,
    note,
  };
  checkSpan(m);
  list.push(m);
  return { data: next, id: m.id };
}

export function updateMilestone(data, projectId, milestoneId, patch) {
  if (!isObj(patch)) throw new ProjectError('Nothing to change.');
  for (const key of Object.keys(patch)) {
    if (!MILESTONE_EDITABLE.has(key)) throw new ProjectError(`"${key}" can't be changed here.`);
  }
  const next = structuredClone(data);
  const list = milestonesOf(next, projectId);
  const m = list[milestoneIndex(list, milestoneId)];
  if ('title' in patch) {
    if (!nonEmpty(patch.title)) throw new ProjectError('A milestone needs a title.');
    m.title = patch.title.trim();
  }
  if ('start' in patch) m.start = cleanDate(patch.start, 'Start');
  if ('end' in patch) {
    if (!isISODate(patch.end)) throw new ProjectError('A milestone needs a due date.');
    m.end = patch.end;
  }
  if ('note' in patch) {
    if (!isStr(patch.note)) throw new ProjectError('Note must be text.');
    m.note = patch.note;
  }
  checkSpan(m);
  return next;
}

export function deleteMilestone(data, projectId, milestoneId) {
  const next = structuredClone(data);
  const list = milestonesOf(next, projectId);
  list.splice(milestoneIndex(list, milestoneId), 1);
  return next;
}

/** Tick sets done and doneAt = today; untick clears both (SPECS 3.3). */
export function setMilestoneDone(data, projectId, milestoneId, done, today) {
  if (typeof done !== 'boolean') throw new ProjectError('done must be true or false.');
  if (done && !isISODate(today)) throw new ProjectError("Ticking needs today's date.");
  const next = structuredClone(data);
  const list = milestonesOf(next, projectId);
  const m = list[milestoneIndex(list, milestoneId)];
  m.done = done;
  m.doneAt = done ? today : null;
  return next;
}

/* ── Queries ──────────────────────────────────────────────────────────────── */

/**
 * Sidebar dot (SPECS 4): 'overdue' if an undone milestone ended before today
 * or the deadline has passed; 'soon' if one ends, or the deadline falls,
 * within the next 7 days; otherwise null.
 */
export function projectDot(project, today) {
  const soonUntil = addDays(today, 7);
  const dates = (project.milestones || []).filter((m) => !m.done).map((m) => m.end);
  if (project.deadline) dates.push(project.deadline);
  if (dates.some((d) => d < today)) return 'overdue';
  if (dates.some((d) => d <= soonUntil)) return 'soon';
  return null;
}

/**
 * Folders that have a roadmap but no project (SPECS 6.9): top-level folders
 * in track roots holding ROADMAP.md or KICKOFF.md (at the root or in docs/), minus project folders and
 * ignored ones. `rootFile(folder, names)` returns the first of `names` found
 * (case-insensitive; a name may be one folder down, as in "docs/ROADMAP.md"), or null.
 * Returns every candidate; the banner shows the first five.
 */
export function suggestions(state, data, rootFile) {
  const trackRoots = new Set((state.roots || []).filter((r) => r.mode === 'track').map((r) => normPath(r.path)));
  const used = new Set((data.projects || []).filter((p) => p.folder).map((p) => normPath(p.folder)));
  const ignored = new Set((data.ignoredFolders || []).map(normPath));
  const seen = new Set();
  const out = [];
  for (const r of state.repos || []) {
    if (!r.git?.exists || !trackRoots.has(normPath(r.root))) continue;
    if (/[\\/]/.test(r.dir)) continue;   // nested repos are not candidates
    const folder = cleanFolder(r.git.path);
    const key = normPath(folder);
    if (seen.has(key) || used.has(key) || ignored.has(key)) continue;
    seen.add(key);
    const file = rootFile(folder, ['ROADMAP.md', 'KICKOFF.md', 'docs/ROADMAP.md', 'docs/KICKOFF.md']);
    if (file) out.push({ folder, name: r.dir, file });
  }
  return out;
}
