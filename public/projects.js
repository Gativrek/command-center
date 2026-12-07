// The page's copy of projects.json, and the one way to change it.
//
// Every change names the version it was based on (SPECS 3.4). A form captures
// that version when it opens, so a hand edit made while it is open makes the
// save fail with the conflict message instead of quietly winning.

import { cc } from './cc.js';

export const CONFLICT_MESSAGE = "Changed outside the app. Your edit wasn't saved; review and save again.";

export const P = {
  data: null,
  version: null,
  invalid: null,
  dots: {},
  today: null,
  suggestions: [],
};

const listeners = new Set();
export const onProjectsChanged = (fn) => listeners.add(fn);

export async function loadProjects() {
  Object.assign(P, await cc.projects.get());
  for (const fn of listeners) fn();
}

export async function loadSuggestions() {
  try {
    P.suggestions = await cc.projects.suggestions();
  } catch {
    P.suggestions = [];
  }
  for (const fn of listeners) fn();
}

export const allProjects = () => P.data?.projects || [];
export const activeProjects = () => allProjects().filter((p) => !p.archived);
export const archivedProjects = () => allProjects().filter((p) => p.archived);
/** Where `beforeId` must point to put `id` at `to` (0-based) among the active projects `ids`. */
export function beforeIdFor(ids, id, to) {
  const rest = ids.filter((x) => x !== id);
  return rest[to] ?? null;
}
export const findProject = (id) => allProjects().find((p) => p.id === id) || null;
export const editingDisabled = () => !!P.invalid || !P.data;

/** The project's named hue (SPECS 4): its stored hue, else its place in projects.json, six hues in turn. Mirrors lib/projects.js hueOf. */
export const hueClass = (id) => {
  const list = allProjects();
  const i = list.findIndex((p) => p.id === id);
  const p = list[i];
  return `hue-${Number.isInteger(p?.hue) ? p.hue : Math.max(0, i) % 6}`;
};

/**
 * Run a change. On success the projects reload. On a conflict they reload
 * too, and the error carries the SPECS message and code CONFLICT, so the
 * caller can keep the user's input and take the new version as its base.
 */
export async function change(run) {
  try {
    const result = await run();
    await loadProjects();
    loadSuggestions();
    return result;
  } catch (err) {
    if (err.code === 'CONFLICT') {
      await loadProjects();
      throw Object.assign(new Error(CONFLICT_MESSAGE), { code: 'CONFLICT' });
    }
    throw err;
  }
}
