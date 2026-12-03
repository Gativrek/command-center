// Project view (SPECS 6.1, 6.4, 6.6): header, notes and the docs viewer.
// The Gantt and milestones (6.2, 6.3) come in ROADMAP Phase 3.

import { marked } from '/vendor/marked.js';
import DOMPurify from '/vendor/dompurify.js';
import { $, el, plural } from '../dom.js';
import { dueText, longDate } from '../dates.js';
import { P, change, findProject, editingDisabled, CONFLICT_MESSAGE } from '../projects.js';
import { openEditProject } from './project-forms.js';
import { cc } from '../cc.js';

let currentId = null;
let info = null;            // cc.project.info for currentId
let infoFor = null;
const tabByProject = new Map();   // remembered doc tab per project

/* ── Header ───────────────────────────────────────────────────────────────── */

function daysAgo(iso) {
  if (!iso) return null;
  return Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 86400000));
}

function paintHeader(p) {
  $('#p-name').textContent = p.name;
  $('#p-archived').hidden = !p.archived;
  $('#p-edit').disabled = editingDisabled();

  const folder = $('#p-folder');
  folder.replaceChildren();
  if (!p.folder) {
    folder.append(el('span', 'muted', 'No folder'));
  } else {
    folder.append(el('code', null, p.folder));
    if (info && infoFor === p.id && !info.folderExists) {
      folder.append(el('span', 'pill pill-hold', 'Folder not found'));
    } else {
      const open = el('button', 'ghost', 'Open folder');
      open.type = 'button';
      open.addEventListener('click', () => cc.project.openFolder(p.id).catch((e) => alertLine(folder, e.message)));
      folder.append(open);
    }
  }

  const deadline = $('#p-deadline');
  deadline.replaceChildren();
  if (!p.deadline) deadline.append(el('span', 'muted', 'None'));
  else {
    const due = dueText(p.deadline, P.today);
    deadline.append(el('span', null, longDate(p.deadline)), el('span', due.startsWith('overdue') ? 'pill pill-stall' : 'pill pill-mute', due));
  }

  const git = $('#p-git');
  git.replaceChildren();
  const g = infoFor === p.id ? info?.git : null;
  if (!p.folder) git.append(el('span', 'muted', '—'));
  else if (!info || infoFor !== p.id) git.append(el('span', 'muted', 'reading…'));
  else if (!g) git.append(el('span', 'muted', info.folderExists ? 'Not a git repo' : '—'));
  else {
    const d = daysAgo(g.lastCommit);
    const parts = [
      g.branch ? `on ${g.branch}` : 'detached',
      d == null ? 'no commits' : d === 0 ? 'last commit today' : `last commit ${d} ${plural(d, 'day')} ago`,
    ];
    if (g.ahead) parts.push(`${g.ahead} not pushed`);
    if (g.hasUncommitted) parts.push('uncommitted changes');
    git.append(el('span', null, parts.join(' · ')));
  }
}

function alertLine(host, message) {
  host.append(el('span', 'inline-error', message));
}

/* ── Notes (saved on blur) ────────────────────────────────────────────────── */

let notesBase = null;   // version when editing started
let notesDirty = false;

function paintNotes(p) {
  const area = $('#p-notes');
  area.readOnly = editingDisabled();
  // Never overwrite what the user is typing.
  if (!notesDirty && document.activeElement !== area) area.value = p.notes || '';
}

function initNotes() {
  const area = $('#p-notes');
  const stateLine = $('#p-notes-state');
  area.addEventListener('focus', () => { if (!notesDirty) notesBase = P.version; });
  area.addEventListener('input', () => { notesDirty = true; });
  area.addEventListener('blur', async () => {
    const p = findProject(currentId);
    if (!p || !notesDirty) return;
    if (area.value === (p.notes || '')) {
      notesDirty = false;
      return;
    }
    stateLine.textContent = 'Saving…';
    try {
      await change(() => cc.projects.update({ baseVersion: notesBase, id: p.id, patch: { notes: area.value } }));
      notesDirty = false;
      stateLine.textContent = 'Saved.';
    } catch (err) {
      // Keep the text; the next blur saves against the reloaded version.
      notesBase = P.version;
      stateLine.textContent = err.code === 'CONFLICT' ? CONFLICT_MESSAGE : `Not saved: ${err.message}`;
    }
  });
}

/* ── Docs ─────────────────────────────────────────────────────────────────── */

let docShown = null;   // relPath of the doc on screen

function markdownToNode(text) {
  const html = marked.parse(text, { gfm: true, async: false });
  const frag = DOMPurify.sanitize(html, {
    RETURN_DOM_FRAGMENT: true,
    FORBID_TAGS: ['style', 'form', 'button', 'textarea', 'select'],
    FORBID_ATTR: ['style'],
  });
  // Task-list checkboxes stay, read-only (docs are never edited here); other inputs go.
  for (const input of frag.querySelectorAll('input')) {
    if (input.type === 'checkbox') input.disabled = true;
    else input.remove();
  }
  // CSP allows only the app's own images (SPECS 6.4): show alt text instead.
  for (const img of frag.querySelectorAll('img')) {
    const alt = (img.getAttribute('alt') || '').trim();
    img.replaceWith(document.createTextNode(`[image${alt ? `: ${alt}` : ''}]`));
  }
  return frag;
}

/** Resolve a link in the doc at `fromRel` against the folder; null if not a local .md. */
function localMdTarget(href, fromRel) {
  if (!href || /^[a-z][a-z0-9+.-]*:/i.test(href) || href.startsWith('#') || href.startsWith('/')) return null;
  const path = href.split('#')[0].split('?')[0];
  if (!/\.md$/i.test(path)) return null;
  const resolved = new URL(path, `https://x/${fromRel}`).pathname.slice(1);
  return decodeURIComponent(resolved);
}

async function showDoc(p, relPath) {
  docShown = relPath;
  tabByProject.set(p.id, relPath);
  paintTabs(p);
  const host = $('#p-doc');
  const openBtn = $('#p-doc-open');
  openBtn.hidden = false;
  host.replaceChildren(el('p', 'muted', 'Reading…'));
  try {
    const doc = await cc.docs.read({ id: p.id, relPath });
    if (docShown !== relPath) return;   // another tab was chosen meanwhile
    if (doc.tooLarge) {
      host.replaceChildren(el('p', 'muted', `${relPath} is over 2 MB, too large to show here. Open it in your editor instead.`));
    } else {
      host.replaceChildren(markdownToNode(doc.text));
    }
  } catch (err) {
    if (docShown === relPath) host.replaceChildren(el('p', 'inline-error', err.message));
  }
}

function paintTabs(p) {
  const tabs = $('#p-doc-tabs');
  tabs.replaceChildren();
  const docs = infoFor === p.id ? info?.docs || [] : [];
  const listed = docs.map((d) => d.relPath);
  const entries = docs.map((d) => ({ label: d.name, relPath: d.relPath }));
  // A doc reached through a link gets its own tab while it is open.
  if (docShown && !listed.includes(docShown)) entries.push({ label: docShown, relPath: docShown });
  for (const e of entries) {
    const b = el('button', 'doc-tab', e.label);
    b.type = 'button';
    b.setAttribute('role', 'tab');
    b.setAttribute('aria-selected', String(e.relPath === docShown));
    b.addEventListener('click', () => showDoc(p, e.relPath));
    tabs.append(b);
  }
}

function paintDocs(p, { reload = false } = {}) {
  const panel = $('#p-docs-panel');
  const sub = $('#p-docs-sub');
  if (!p.folder) {
    panel.hidden = true;
    return;
  }
  panel.hidden = false;
  if (!info || infoFor !== p.id) {
    sub.textContent = 'Reading…';
    return;
  }
  const docs = info.docs;
  if (!info.folderExists) {
    sub.textContent = 'The folder was not found, so there are no docs to show.';
    $('#p-doc-tabs').replaceChildren();
    $('#p-doc').replaceChildren();
    $('#p-doc-open').hidden = true;
    return;
  }
  if (!docs.length) {
    sub.textContent = 'No README, KICKOFF, GOALS, SPECS, ROADMAP, PROGRESS, DECISIONS or CLAUDE file at the folder root.';
    $('#p-doc-tabs').replaceChildren();
    $('#p-doc').replaceChildren();
    $('#p-doc-open').hidden = true;
    return;
  }
  sub.textContent = 'Read-only. Edit them in your editor.';
  const remembered = tabByProject.get(p.id);
  const want = remembered && (docs.some((d) => d.relPath === remembered) || remembered === docShown) ? remembered : docs[0].relPath;
  if (reload || want !== docShown) showDoc(p, want);
  else paintTabs(p);
}

function initDocs() {
  $('#p-doc').addEventListener('click', (e) => {
    const a = e.target.closest('a');
    if (!a) return;
    e.preventDefault();   // nothing in a doc navigates the app
    const href = a.getAttribute('href') || '';
    const p = findProject(currentId);
    if (/^https:\/\//i.test(href)) {
      window.open(href);   // main hands https: links to the browser and denies the window
      return;
    }
    const target = p && docShown ? localMdTarget(href, docShown) : null;
    if (target) showDoc(p, target);
    // anything else is inert (SPECS 6.4)
  });
  $('#p-doc-open').addEventListener('click', () => {
    if (!currentId || !docShown) return;
    cc.docs.open({ id: currentId, relPath: docShown }).catch((err) => alertLine($('#p-docs-sub'), ` ${err.message}`));
  });
}

/* ── Entry ────────────────────────────────────────────────────────────────── */

async function loadInfo(id) {
  try {
    info = await cc.project.info(id);
  } catch {
    info = null;
  }
  infoFor = id;
}

/**
 * Show project `id`. `fresh` re-reads the folder (git line, docs list) and
 * the open doc; projects.json updates alone only repaint.
 */
export async function showProject(id, { fresh = false } = {}) {
  const p = findProject(id);
  const changedProject = id !== currentId;
  if (changedProject) {
    currentId = id;
    docShown = null;
    notesDirty = false;
    $('#p-notes-state').textContent = 'Saved when you click away.';
  }
  if (!p) {
    $('#p-name').textContent = P.data ? 'No such project' : 'Reading…';
    for (const id2 of ['#p-folder', '#p-deadline', '#p-git']) $(id2).replaceChildren();
    $('#p-docs-panel').hidden = true;
    return null;
  }
  paintHeader(p);
  paintNotes(p);
  paintDocs(p);
  if (changedProject || fresh || infoFor !== id) {
    await loadInfo(id);
    if (currentId !== id) return p;
    const now = findProject(id);
    if (!now) return p;
    paintHeader(now);
    paintDocs(now, { reload: fresh && !changedProject });
  }
  return p;
}

export function initProjectView() {
  initNotes();
  initDocs();
  $('#p-edit').addEventListener('click', () => {
    const p = findProject(currentId);
    if (p && !editingDisabled()) openEditProject(p, infoFor === p.id ? info : null);
  });
}
