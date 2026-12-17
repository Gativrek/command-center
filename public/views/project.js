// Project view (SPECS 6.1-6.6): header, timeline and milestones, roadmap
// progress, notes and the docs viewer.

import { marked } from '/vendor/marked.js';
import DOMPurify from '/vendor/dompurify.js';
import { $, el, plural, toast } from '../dom.js';
import { markdownToNode } from '../markdown.js';
import { dueText, longDate } from '../dates.js';
import { P, change, findProject, editingDisabled, hueClass, CONFLICT_MESSAGE } from '../projects.js';
import { initial } from '../components/lastmile.js';
import { openEditProject } from './project-forms.js';
import { renderGantt } from '../components/gantt.js';
import { sortMilestones, milestoneState, PRESET_NAMES, DEFAULT_PRESET } from '../components/gantt-model.js';
import { confirmModal } from '../components/modal.js';
import { cc } from '../cc.js';

let currentId = null;
let info = null;            // cc.project.info for currentId
let infoFor = null;
let roadmap = null;         // cc.roadmap.get for roadmapFor
let roadmapFor = null;      // `${id}::${folder}::${roadmap file}`: refetched when any changes
const openPhases = new Map();   // project id -> Set of phase keys expanded in the list
const tabByProject = new Map();   // remembered doc tab per project

/* ── Header ───────────────────────────────────────────────────────────────── */

function daysAgo(iso) {
  if (!iso) return null;
  return Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 86400000));
}

const BRANCH_ICON = '<svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><circle cx="3" cy="2.5" r="1.5" fill="none" stroke="currentColor"/><circle cx="3" cy="9.5" r="1.5" fill="none" stroke="currentColor"/><circle cx="9" cy="4" r="1.5" fill="none" stroke="currentColor"/><path d="M3 4v4M9 5.5c0 2-6 1.5-6 2.5" fill="none" stroke="currentColor"/></svg>';
const EXT_ICON = '<svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"><path d="M3.5 1.5h5v5M8.5 1.5 1.5 8.5" fill="none" stroke="currentColor" stroke-width="1.2"/></svg>';

/** A browsable https address for a git remote, or null. */
export function remoteWebUrl(remote) {
  if (!remote) return null;
  const ssh = remote.match(/^git@([^:]+):(.+?)(\.git)?$/);
  if (ssh) return `https://${ssh[1]}/${ssh[2]}`;
  const https = remote.match(/^https:\/\/(?:[^@/]+@)?([^/]+\/.+?)(\.git)?$/);
  return https ? `https://${https[1]}` : null;
}

function fact(dl, label, value, cls) {
  const dd = el('dd', cls);
  if (value instanceof Node) dd.append(value);
  else dd.textContent = value;
  dl.append(el('dt', null, label), dd);
}

function iconText(svg, text) {
  const s = el('span', 'icon-text');
  s.innerHTML = svg;   // static icon markup
  s.append(text);
  return s;
}

function paintHeader(p) {
  if (currentId !== p.id) return;
  $('#view-title').textContent = p.name;
  const badge = $('#view-badge');
  badge.className = `view-badge ${hueClass(p.id)}`;
  badge.textContent = initial(p.name);
  badge.hidden = false;
  const sub = $('#view-sub');
  sub.textContent = p.folder || 'No folder';
  sub.hidden = false;
  $('#view-actions').hidden = false;
  $('#p-archived').hidden = !p.archived;
  $('#p-edit').disabled = editingDisabled();
  $('#p-archive').textContent = p.archived ? 'Unarchive' : 'Archive';
  $('#p-archive').disabled = editingDisabled();
  const gone = info && infoFor === p.id && p.folder && !info.folderExists;
  $('#p-open').hidden = !p.folder || !!gone;

  const dl = $('#p-facts');
  dl.replaceChildren();
  const known = info && infoFor === p.id;
  const g = known ? info.git : null;
  if (gone) fact(dl, 'Folder', 'Not found. Use Edit to point it at the right folder.', 'is-stall');
  if (!p.folder) fact(dl, 'Git', 'No folder', 'is-missing');
  else if (!known) fact(dl, 'Git', 'Reading…', 'is-missing');
  else if (!g) fact(dl, 'Git', info.folderExists ? 'Not a git repo' : '—', 'is-missing');
  else {
    fact(dl, 'Branch', iconText(BRANCH_ICON, g.branch || 'Detached'));
    const status = [];
    if (g.ahead) status.push(`${g.ahead} not pushed`);
    if (g.behind) status.push(`${g.behind} behind`);
    if (g.hasUncommitted) status.push('uncommitted changes');
    fact(dl, 'Status', status.length ? status.join(', ') : 'Nothing to commit or push');
    const web = remoteWebUrl(g.remoteUrl);
    if (web) {
      const a = el('a', 'ext', web.replace(/^https:\/\//, ''));
      a.href = web;
      a.target = '_blank';
      a.rel = 'noreferrer';
      a.insertAdjacentHTML('beforeend', EXT_ICON);
      fact(dl, 'Remote', a);
    } else {
      fact(dl, 'Remote', g.remoteUrl || 'None', g.remoteUrl ? null : 'is-missing');
    }
    fact(dl, 'Commits', String(g.totalCommits ?? '—'));
    const d = daysAgo(g.lastCommit);
    fact(dl, 'Last commit', d == null ? 'None' : d === 0 ? 'Today' : `${d} ${plural(d, 'day')} ago`);
  }
  if (!p.deadline) fact(dl, 'Deadline', 'None', 'is-missing');
  else {
    const due = dueText(p.deadline, P.today);
    fact(dl, 'Deadline', `${longDate(p.deadline)}, ${due}`, due.startsWith('overdue') ? 'is-stall' : null);
  }

  const revs = known ? info.revisions || [] : [];
  $('#p-revs').hidden = !revs.length;
  $('#p-revs-body').replaceChildren(...revs.map((r) => {
    const tr = el('tr');
    tr.append(el('td', 'rev-hash', r.hash), el('td', 'rev-date', shortDate(r.date)), el('td', 'rev-msg', r.subject));
    return tr;
  }));
}

/** The bar shows project details only on a project page. */
export function clearProjectHeader() {
  $('#view-badge').hidden = true;
  $('#view-sub').hidden = true;
  $('#view-actions').hidden = true;
}

function alertLine(host, message) {
  host.append(el('span', 'inline-error', message));
}

/* ── Timeline and milestones (SPECS 6.2, 6.3) ─────────────────────────────── */

const presetKey = (id) => `gantt-range:${id}`;
const presetOf = (id) => {
  const v = localStorage.getItem(presetKey(id));
  return PRESET_NAMES.includes(v) ? v : DEFAULT_PRESET;
};

/** The milestone being edited inline: { id, base, title, start, end, note, error }. */
let editing = null;
let listDeferred = false;   // a repaint waits while a text or date field has focus

const shortDate = (iso) => new Date(`${iso}T00:00:00`).toLocaleDateString(undefined,
  { month: 'short', day: 'numeric', ...(iso.slice(0, 4) !== (P.today || '').slice(0, 4) ? { year: 'numeric' } : {}) });

function msDates(m) {
  return m.start ? `${shortDate(m.start)} – ${shortDate(m.end)}` : `Due ${shortDate(m.end)}`;
}

function paintTimeline(p) {
  const preset = presetOf(p.id);
  for (const b of document.querySelectorAll('#p-range [data-range]')) b.setAttribute('aria-pressed', String(b.dataset.range === preset));
  const r = roadmapFor === roadmapKey(p) ? roadmap : null;
  renderGantt($('#p-gantt'), {
    milestones: p.milestones || [], phases: r?.phases || [], history: r?.history ?? null,
    deadline: p.deadline, today: P.today, preset,
    onPick: (id) => (id.startsWith('phase:') ? revealPhase(p, Number(id.slice(6))) : startEdit(id, { focus: true })),
  });
  const form = $('#p-ms-add');
  for (const c of form.elements) c.disabled = editingDisabled();
  // Start defaults to today (main's date). As the default value, it comes back
  // after each add or reset, and never overwrites a date the user typed.
  if (P.today) form.elements.start.defaultValue = P.today;
  paintMilestones(p);
}

function typingIn(host) {
  const a = document.activeElement;
  return host.contains(a) && a.tagName === 'INPUT' && (a.type === 'text' || a.type === 'date');
}

function paintMilestones(p) {
  const list = $('#p-ms-list');
  if (typingIn(list)) {
    listDeferred = true;
    return;
  }
  listDeferred = false;
  const ms = sortMilestones(p.milestones || []);
  if (editing && !ms.some((m) => m.id === editing.id)) editing = null;   // deleted elsewhere
  list.replaceChildren(...ms.map((m) => (editing?.id === m.id ? editRow(p, m) : viewRow(p, m))));
  $('#p-ms-empty').hidden = ms.length > 0;
}

function viewRow(p, m) {
  const state = milestoneState(m, P.today);
  const li = el('li', `ms-row ms-${state}`);
  li.dataset.id = m.id;
  const tick = el('input');
  tick.type = 'checkbox';
  tick.checked = !!m.done;
  tick.disabled = editingDisabled();
  tick.setAttribute('aria-label', `${m.done ? 'Untick' : 'Tick'} ${m.title}`);
  tick.addEventListener('change', () => act(li, () => cc.milestones.setDone({ baseVersion: P.version, id: p.id, milestoneId: m.id, done: tick.checked })));
  const text = el('div', 'ms-text');
  text.append(el('span', 'ms-title', m.title));
  if (m.note) text.append(el('span', 'ms-note', m.note));
  const when = el('span', 'ms-when', msDates(m));
  const status = m.done
    ? el('span', 'pill pill-mute', m.doneAt ? `done ${shortDate(m.doneAt)}` : 'done')
    : el('span', state === 'overdue' ? 'pill pill-stall' : 'pill pill-accent', dueText(m.end, P.today));
  const edit = el('button', 'ghost', 'Edit');
  const del = el('button', 'ghost', 'Delete');
  edit.type = del.type = 'button';
  edit.disabled = del.disabled = editingDisabled();
  edit.addEventListener('click', () => startEdit(m.id, { focus: true }));
  del.addEventListener('click', async () => {
    const yes = await confirmModal({ title: 'Delete milestone?', message: `"${m.title}" will be removed from projects.json.`, confirmLabel: 'Delete milestone', danger: true });
    if (yes) act(li, () => cc.milestones.remove({ baseVersion: P.version, id: p.id, milestoneId: m.id }));
  });
  // Title (and note) with the dates under it; the actions stay on the right,
  // so a 400 px column never pushes them out of the panel.
  const meta = el('div', 'ms-meta');
  meta.append(when, status);
  text.append(meta);
  const actions = el('div', 'ms-actions');
  actions.append(edit, del);
  li.append(tick, text, actions);
  return li;
}

function editRow(p, m) {
  const li = el('li', 'ms-row ms-editing');
  li.dataset.id = m.id;
  const form = el('form', 'ms-edit');
  form.autocomplete = 'off';
  const input = (name, type, label) => {
    const i = el('input', type === 'date' ? 'input input-date' : 'input');
    i.type = type;
    i.name = name;
    i.value = editing[name] || '';
    i.setAttribute('aria-label', label);
    i.spellcheck = false;
    i.addEventListener('input', () => { editing[name] = i.value; });
    return i;
  };
  const title = input('title', 'text', 'Title');
  const note = input('note', 'text', 'Note');
  note.placeholder = 'Note (optional)';
  const start = el('label', 'ms-date');
  start.append(el('span', null, 'Start (optional)'), input('start', 'date', 'Start (optional)'));
  const end = el('label', 'ms-date');
  end.append(el('span', null, 'Due'), input('end', 'date', 'Due'));
  const save = el('button', 'btn-primary', 'Save');
  save.type = 'submit';
  const cancel = el('button', 'ghost', 'Cancel');
  cancel.type = 'button';
  cancel.addEventListener('click', () => { editing = null; paintMilestones(findProject(p.id) || p); });
  const err = el('p', 'inline-error ms-error', editing.error || '');
  err.hidden = !editing.error;
  form.append(title, start, end, note, save, cancel, err);
  form.addEventListener('keydown', (e) => { if (e.key === 'Escape') cancel.click(); });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const patch = { title: editing.title, start: editing.start || null, end: editing.end, note: editing.note || '' };
    try {
      await change(() => cc.milestones.update({ baseVersion: editing.base, id: p.id, milestoneId: m.id, patch }));
      editing = null;
    } catch (error) {
      // Keep the input; a second Save goes against the version just reloaded.
      if (editing) Object.assign(editing, { base: P.version, error: error.message });
    }
    document.activeElement?.blur();
    const now = findProject(p.id);
    if (now) paintMilestones(now);
  });
  li.append(form);
  return li;
}

function startEdit(id, { focus = false } = {}) {
  const p = findProject(currentId);
  const m = p?.milestones?.find((x) => x.id === id);
  if (!m || editingDisabled()) return;
  if (editing?.id !== id) editing = { id, base: P.version, title: m.title, start: m.start || '', end: m.end, note: m.note || '', error: null };
  document.activeElement?.blur();
  paintMilestones(p);
  const row = $(`#p-ms-list [data-id="${CSS.escape(id)}"]`);
  if (row) {
    row.scrollIntoView({ block: 'nearest' });
    if (focus) row.querySelector('input[name="title"]')?.focus();
  }
}

/** Run one milestone write from a list row; errors show in the row. */
async function act(row, run) {
  row.classList.add('is-busy');
  try {
    await change(run);
  } catch (err) {
    row.classList.remove('is-busy');
    row.append(el('span', 'inline-error', err.message));
    // A conflict already reloaded; the list repaints from the new version.
  }
}

function initTimeline() {
  for (const b of document.querySelectorAll('#p-range [data-range]')) {
    b.addEventListener('click', () => {
      if (!currentId) return;
      localStorage.setItem(presetKey(currentId), b.dataset.range);
      const p = findProject(currentId);
      if (p) paintTimeline(p);
    });
  }
  const list = $('#p-ms-list');
  list.addEventListener('focusout', (e) => {
    if (listDeferred && !list.contains(e.relatedTarget)) {
      const p = findProject(currentId);
      if (p) setTimeout(() => paintMilestones(findProject(currentId) || p));
    }
  });

  const form = $('#p-ms-add');
  const errLine = form.querySelector('.ms-error');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const p = findProject(currentId);
    if (!p || editingDisabled()) return;
    const v = (n) => form.elements[n].value;
    errLine.hidden = true;
    try {
      await change(() => cc.milestones.add({ baseVersion: P.version, id: p.id, title: v('title'), start: v('start') || null, end: v('end') }));
      form.reset();
      form.elements.title.focus();
    } catch (err) {
      errLine.textContent = err.message;
      errLine.hidden = false;
    }
  });
}

/* ── Roadmap progress (SPECS 6.5) ────────────────────────────────────────── */

const roadmapKey = (p) => `${p.id}::${p.folder || ''}::${p.roadmap || ''}`;

async function loadRoadmapFor(p) {
  const key = roadmapKey(p);
  let result;
  try {
    result = await cc.roadmap.get(p.id);
  } catch (err) {
    result = { file: p.roadmap, phases: null, history: null, error: err.message };
  }
  if (currentId !== p.id) return;   // a slower read for a project no longer shown
  roadmap = result;
  roadmapFor = key;
}

function inlineMarkdown(text) {
  const frag = DOMPurify.sanitize(marked.parseInline(text, { gfm: true, async: false }), {
    RETURN_DOM_FRAGMENT: true,
    FORBID_TAGS: ['style', 'form', 'button', 'textarea', 'select', 'input', 'img'],
    FORBID_ATTR: ['style'],
  });
  return frag;
}

const STATUS_PILL = { done: ['pill pill-ok', 'done'], active: ['pill pill-accent', 'in progress'], pending: ['pill pill-mute', 'not started'] };

function phaseNode(p, phase, index) {
  const checked = phase.items.filter((i) => i.checked).length;
  const total = phase.items.length;
  const details = el('details', `rm-phase rm-${phase.status}`);
  details.dataset.index = String(index);
  const open = openPhases.get(p.id);
  details.open = !!open?.has(phase.key);
  details.addEventListener('toggle', () => {
    if (!openPhases.has(p.id)) openPhases.set(p.id, new Set());
    openPhases.get(p.id)[details.open ? 'add' : 'delete'](phase.key);
  });
  const summary = el('summary', 'rm-summary');
  summary.append(el('span', 'rm-title', phase.title));
  if (total) {
    const bar = el('span', 'rm-bar');
    bar.setAttribute('role', 'img');
    bar.setAttribute('aria-label', `${checked} of ${total} checked`);
    const fill = el('span', 'rm-fill');
    fill.style.width = `${Math.round((checked / total) * 100)}%`;
    bar.append(fill);
    summary.append(bar, el('span', 'rm-count', `${checked}/${total}`));
  } else {
    summary.append(el('span', 'rm-count', phase.closedAt ? `closed ${shortDate(phase.closedAt)}` : 'no items'));
  }
  let dates = '';
  if (phase.start && phase.end && phase.start !== phase.end) dates = `${shortDate(phase.start)} – ${shortDate(phase.end)}`;
  else if (phase.end && !phase.closedAt) dates = shortDate(phase.end);
  else if (phase.start && !phase.end) dates = `since ${shortDate(phase.start)}`;
  summary.append(el('span', 'rm-dates', dates));
  const [cls, label] = STATUS_PILL[phase.status];
  const pills = el('span', 'rm-pills');
  if (phase.undated) pills.append(el('span', 'pill pill-hold', 'undated'));
  pills.append(el('span', cls, label));
  summary.append(pills);
  details.append(summary);

  if (total) {
    const list = el('ul', 'rm-items');
    for (const item of phase.items) {
      const li = el('li', item.checked ? 'rm-item is-checked' : 'rm-item');
      const box = el('input');
      box.type = 'checkbox';
      box.checked = item.checked;
      box.disabled = true;
      box.setAttribute('aria-label', item.checked ? 'Checked' : 'Not checked');
      const text = el('span', 'rm-text');
      text.append(inlineMarkdown(item.text));
      li.append(box, text);
      if (item.date) li.append(el('span', 'rm-date', shortDate(item.date)));
      list.append(li);
    }
    details.append(list);
  } else {
    details.append(el('p', 'muted rm-empty', 'No checklist: this phase is marked closed in the file.'));
  }
  return details;
}

function paintRoadmap(p) {
  const panel = $('#p-roadmap-panel');
  const host = $('#p-roadmap');
  const sub = $('#p-roadmap-sub');
  if (!p.folder || !p.roadmap) {
    panel.hidden = true;
    return;
  }
  panel.hidden = false;
  if (roadmapFor !== roadmapKey(p)) {
    sub.textContent = 'Reading…';
    return;
  }
  const r = roadmap;
  if (r.error) {
    const gone = info && infoFor === p.id && !info.folderExists;
    sub.textContent = gone ? 'The project folder was not found, so the roadmap can\'t be read. Use Edit to point it at the right folder.' : r.error;
    host.replaceChildren();
    return;
  }
  const phases = r.phases || [];
  const done = phases.filter((x) => x.status === 'done').length;
  const items = phases.flatMap((x) => x.items);
  $('#p-roadmap-count').textContent = items.length ? `${items.filter((x) => x.checked).length} of ${items.length} items` : '';
  const parts = [phases.length ? `${r.file}: ${done} of ${phases.length} ${plural(phases.length, 'phase')} done.` : `${r.file}: no phases found.`];
  if (!r.history) parts.push('No git history, so phases have no dates.');
  sub.textContent = parts.join(' ');
  const nodes = [];
  let group;
  phases.forEach((phase, i) => {
    if (phase.group !== group) {
      group = phase.group;
      if (group) nodes.push(el('h3', 'rm-group', group));
    }
    nodes.push(phaseNode(p, phase, i));
  });
  host.replaceChildren(...nodes);
}

function revealPhase(p, index) {
  const node = $(`#p-roadmap details[data-index="${index}"]`);
  if (!node) return;
  node.open = true;
  node.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  node.querySelector('summary')?.focus();
}

function initRoadmap() {
  $('#p-roadmap').addEventListener('click', (e) => {
    const a = e.target.closest('a');
    if (!a) return;
    e.preventDefault();   // nothing in the roadmap navigates the app
    const href = a.getAttribute('href') || '';
    if (/^https:\/\//i.test(href)) window.open(href);
  });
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
    sub.textContent = 'No README, KICKOFF, GOALS, SPECS, ROADMAP, PROGRESS, DECISIONS or CLAUDE file at the folder root or in docs/.';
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
export async function showProject(id, { fresh = false, milestone = null } = {}) {
  const p = findProject(id);
  const changedProject = id !== currentId;
  if (changedProject) {
    currentId = id;
    docShown = null;
    notesDirty = false;
    editing = null;
    $('#p-ms-add').reset();
    $('#p-ms-add .ms-error').hidden = true;
    $('#p-notes-state').textContent = 'Saved when you click away.';
  }
  if (!p) {
    $('#view-title').textContent = P.data ? 'No such project' : 'Reading…';
    clearProjectHeader();
    $('#p-facts').replaceChildren();
    $('#p-revs').hidden = true;
    $('#p-docs-panel').hidden = true;
    $('#p-timeline').hidden = true;
    $('#p-roadmap-panel').hidden = true;
    return null;
  }
  $('#p-timeline').hidden = false;
  paintHeader(p);
  paintTimeline(p);
  if (milestone) startEdit(milestone, { focus: true });   // #/p/<id>/m/<milestoneId> (SPECS 4)
  paintRoadmap(p);
  paintNotes(p);
  paintDocs(p);
  // The roadmap is derived state: re-read on fresh refreshes and when its folder or file changes.
  if (fresh || roadmapFor !== roadmapKey(p)) {
    loadRoadmapFor(p).then(() => {
      const now = findProject(id);
      if (currentId !== id || !now || roadmapFor !== roadmapKey(now)) return;
      paintTimeline(now);
      paintRoadmap(now);
    });
  }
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

/** Leaving the project view: the next visit starts fresh (no edit row left open). */
export function leaveProject() {
  currentId = null;
  editing = null;
  clearProjectHeader();
}

export function initProjectView() {
  initNotes();
  initTimeline();
  initRoadmap();
  initDocs();
  $('#p-open').addEventListener('click', () => {
    if (currentId) cc.project.openFolder(currentId).catch((e) => alertLine($('#p-facts'), e.message));
  });
  $('#p-archive').addEventListener('click', async () => {
    const p = findProject(currentId);
    if (!p || editingDisabled()) return;
    const setArchived = (archived) => change(() => cc.projects.update({ baseVersion: P.version, id: p.id, patch: { archived } }));
    try {
      await setArchived(!p.archived);
      toast(p.archived ? `${p.name} is back in the sidebar.` : `${p.name} archived.`, () => setArchived(p.archived).catch((e) => toast(e.message)));
    } catch (err) {
      toast(err.message);
    }
  });
  $('#p-edit').addEventListener('click', () => {
    const p = findProject(currentId);
    if (p && !editingDisabled()) openEditProject(p, infoFor === p.id ? info : null);
  });
}
