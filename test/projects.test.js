import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  validate, slugify, uniqueId, cleanFolder, createProject, updateProject, deleteProject, ignoreFolder, moveProject, hueOf,
  projectDot, suggestions, emptyProjects, ProjectError,
  addMilestone, updateMilestone, deleteMilestone, setMilestoneDone, newMilestoneId,
} from '../lib/projects.js';

const ms = (over = {}) => ({ id: 'm-0001', title: 'Results', start: '2026-12-01', end: '2026-12-20', done: false, doneAt: null, note: '', ...over });
const proj = (over = {}) => ({ id: 'plans-2027', name: 'PLANS 2027 paper', folder: null, deadline: '2027-01-15', roadmap: null, notes: '', archived: false, milestones: [ms()], ...over });
const file = (projects = [proj()], extra = {}) => ({ version: 1, projects, ignoredFolders: [], ...extra });

test('validate accepts the SPECS example and an empty file', () => {
  assert.equal(validate(file()), null);
  assert.equal(validate(emptyProjects()), null);
  assert.equal(validate({ version: 1, projects: [] }), null, 'ignoredFolders may be missing');
});

test('validate is lenient where hand edits happen', () => {
  assert.equal(validate(file([proj({ milestones: [ms({ done: true, doneAt: null })] })])), null);
  assert.equal(validate(file([proj({ milestones: [ms({ start: undefined })] })])), null, 'end-only milestone');
  assert.equal(validate(file([proj({ extra: { anything: 1 } })])), null, 'unknown fields allowed');
});

test('validate names the problem', () => {
  const cases = [
    [[], /JSON object/],
    [{ version: 2, projects: [] }, /version/],
    [file([proj({ id: 'Bad Id' })]), /Project 1 \("PLANS 2027 paper"\): id/],
    [file([proj(), proj()]), /used twice/],
    [file([proj({ name: ' ' })]), /name is required/],
    [file([proj({ deadline: '2027-02-30' })]), /deadline/],
    [file([proj({ milestones: [ms({ end: undefined })] })]), /milestone 1 \("Results"\): end/],
    [file([proj({ milestones: [ms({ start: '2026-12-21' })] })]), /start is after the due date \(end\)/],
    [file([proj({ milestones: [ms(), ms()] })]), /used twice/],
    [file([proj({ archived: 'yes' })]), /archived/],
    [file([proj()], { ignoredFolders: [3] }), /ignoredFolders/],
  ];
  for (const [data, re] of cases) assert.match(validate(data) ?? 'VALID', re);
});

test('slugify folds accents and punctuation', () => {
  assert.equal(slugify('Ação Física 2027!'), 'acao-fisica-2027');
  assert.equal(slugify('  --PLANS  paper-- '), 'plans-paper');
  assert.equal(slugify('???'), 'project');
  assert.ok(slugify('x'.repeat(100)).length <= 48);
});

test('uniqueId adds -2, -3 on collision', () => {
  assert.equal(uniqueId('a', new Set()), 'a');
  assert.equal(uniqueId('a', new Set(['a', 'a-2'])), 'a-3');
});

test('cleanFolder uses forward slashes and requires an absolute path', () => {
  assert.equal(cleanFolder('C:\\Data\\Masters\\'), 'C:/Data/Masters');
  assert.equal(cleanFolder(''), null);
  assert.equal(cleanFolder(null), null);
  assert.throws(() => cleanFolder('relative/path'), ProjectError);
});

test('createProject builds the entry and a unique id', () => {
  const a = createProject(emptyProjects(), { name: 'Momenta', folder: 'C:\\Data\\Claude\\momenta', roadmap: 'ROADMAP.md' });
  assert.equal(a.id, 'momenta');
  assert.deepEqual(a.data.projects[0], {
    id: 'momenta', name: 'Momenta', folder: 'C:/Data/Claude/momenta', deadline: null, roadmap: 'ROADMAP.md',
    notes: '', archived: false, hue: 0, milestones: [],
  });
  const b = createProject(a.data, { name: 'momenta', deadline: '2027-01-15', roadmap: 'ROADMAP.md' });
  assert.equal(b.id, 'momenta-2');
  assert.equal(b.data.projects[1].roadmap, null, 'no folder, no roadmap');
  assert.equal(validate(b.data), null);
  assert.throws(() => createProject(emptyProjects(), { name: '' }), /needs a name/);
  assert.throws(() => createProject(emptyProjects(), { name: 'x', deadline: 'soon' }), /Deadline/);
});

test('updateProject changes allowed fields, keeps unknown ones, refuses the rest', () => {
  const data = file([proj({ custom: 'keep me' })]);
  const next = updateProject(data, 'plans-2027', { name: 'Renamed', notes: 'hi', archived: true, folder: 'C:/x', roadmap: 'GOALS.md' });
  const p = next.projects[0];
  assert.deepEqual([p.name, p.notes, p.archived, p.folder, p.roadmap, p.custom], ['Renamed', 'hi', true, 'C:/x', 'GOALS.md', 'keep me']);
  assert.equal(p.id, 'plans-2027', 'id never changes');
  assert.equal(data.projects[0].name, 'PLANS 2027 paper', 'input not mutated');
  assert.equal(updateProject(next, 'plans-2027', { folder: null }).projects[0].roadmap, null, 'clearing the folder clears the roadmap');
  assert.throws(() => updateProject(data, 'plans-2027', { id: 'x' }), /can't be changed/);
  assert.throws(() => updateProject(data, 'plans-2027', { roadmap: '../x.md' }), /Roadmap/);
  assert.throws(() => updateProject(data, 'nope', { name: 'x' }), /No project/);
});

test('deleteProject removes only that entry', () => {
  const data = file([proj(), proj({ id: 'other', name: 'Other' })]);
  assert.deepEqual(deleteProject(data, 'plans-2027').projects.map((p) => p.id), ['other']);
});

test('ignoreFolder stores the normalized path once', () => {
  const a = ignoreFolder(emptyProjects(), 'C:\\Data\\Claude\\Majula');
  const b = ignoreFolder(a, 'c:/data/claude/majula/');
  assert.equal(b.ignoredFolders.length, 1);
});

test('projectDot: overdue, soon, or nothing', () => {
  const today = '2026-12-03';
  assert.equal(projectDot(proj({ deadline: null, milestones: [ms({ end: '2026-12-02' })] }), today), 'overdue');
  assert.equal(projectDot(proj({ deadline: '2026-12-01', milestones: [] }), today), 'overdue');
  assert.equal(projectDot(proj({ deadline: null, milestones: [ms({ end: '2026-12-10' })] }), today), 'soon');
  assert.equal(projectDot(proj({ deadline: '2026-12-03', milestones: [] }), today), 'soon', 'due today is soon');
  assert.equal(projectDot(proj({ deadline: null, milestones: [ms({ end: '2026-12-11' })] }), today), null);
  assert.equal(projectDot(proj({ deadline: null, milestones: [ms({ end: '2026-11-01', done: true })] }), today), null, 'done milestones ignored');
});

test('suggestions: top-level folders in track roots with a roadmap, minus used and ignored', () => {
  const g = (path) => ({ exists: true, path });
  const state = {
    roots: [{ path: 'C:/Code', mode: 'track' }, { path: 'C:/Tex', mode: 'watch' }],
    repos: [
      { root: 'C:/Code', dir: 'momenta', git: g('C:\\Code\\momenta') },
      { root: 'C:/Code', dir: 'majula', git: g('C:/Code/majula') },
      { root: 'C:/Code', dir: 'used', git: g('C:/Code/used') },
      { root: 'C:/Code', dir: 'ignored', git: g('C:/Code/ignored') },
      { root: 'C:/Code', dir: 'plain', git: g('C:/Code/plain') },
      { root: 'C:/Code', dir: 'outer/nested', git: g('C:/Code/outer/nested') },
      { root: 'C:/Code', dir: 'gone', git: { exists: false, path: 'C:/Code/gone' } },
      { root: 'C:/Tex', dir: 'paper', git: g('C:/Tex/paper') },
    ],
  };
  const data = file([proj({ folder: 'C:/Code/used' })], { ignoredFolders: ['c:/code/ignored'] });
  const rootFile = (folder) => (folder.endsWith('plain') ? null : folder.endsWith('majula') ? 'ROADMAP.md' : 'KICKOFF.md');
  assert.deepEqual(suggestions(state, data, rootFile), [
    { folder: 'C:/Code/momenta', name: 'momenta', file: 'KICKOFF.md' },
    { folder: 'C:/Code/majula', name: 'majula', file: 'ROADMAP.md' },
  ]);
});

/* ── Milestones ──────────────────────────────────────────────────────────── */


const seq = (...ids) => { let i = 0; return () => ids[i++]; };

test('newMilestoneId is m- plus 4 hex and skips taken ids', () => {
  assert.match(newMilestoneId(new Set()), /^m-[0-9a-f]{4}$/);
  assert.equal(newMilestoneId(new Set(['m-aaaa']), seq('aaaa', 'bbbb')), 'm-bbbb');
});

test('addMilestone: end required, start optional, start <= end', () => {
  const base = file([proj({ milestones: [ms({ id: 'm-aaaa' })] })]);
  const a = addMilestone(base, 'plans-2027', { title: ' Draft ', end: '2026-12-20' }, { rand: seq('aaaa', '0b1c') });
  assert.equal(a.id, 'm-0b1c');
  assert.deepEqual(a.data.projects[0].milestones[1],
    { id: 'm-0b1c', title: 'Draft', start: null, end: '2026-12-20', done: false, doneAt: null, note: '' });
  assert.equal(validate(a.data), null);
  assert.equal(base.projects[0].milestones.length, 1, 'input not mutated');
  assert.throws(() => addMilestone(base, 'plans-2027', { title: 'x' }), /due date/);
  assert.throws(() => addMilestone(base, 'plans-2027', { title: '', end: '2026-12-20' }), /title/);
  assert.throws(() => addMilestone(base, 'plans-2027', { title: 'x', start: '2026-12-21', end: '2026-12-20' }), /Start must be/);
  assert.throws(() => addMilestone(base, 'nope', { title: 'x', end: '2026-12-20' }), /No project/);
});

test('addMilestone works on a project without a milestones list', () => {
  const base = file([proj({ milestones: undefined })]);
  assert.equal(addMilestone(base, 'plans-2027', { title: 'x', end: '2026-12-20' }).data.projects[0].milestones.length, 1);
});

test('updateMilestone edits title, dates and note; keeps unknown fields; checks the span', () => {
  const base = file([proj({ milestones: [ms({ custom: 1 })] })]);
  const next = updateMilestone(base, 'plans-2027', 'm-0001', { title: 'Results v2', start: null, end: '2026-12-22', note: 'n' });
  const m = next.projects[0].milestones[0];
  assert.deepEqual([m.title, m.start, m.end, m.note, m.custom], ['Results v2', null, '2026-12-22', 'n', 1]);
  assert.throws(() => updateMilestone(base, 'plans-2027', 'm-0001', { end: '2026-11-01' }), /Start must be/);
  assert.throws(() => updateMilestone(base, 'plans-2027', 'm-0001', { done: true }), /can't be changed/);
  assert.throws(() => updateMilestone(base, 'plans-2027', 'm-9999', { title: 'x' }), /No milestone/);
});

test('setMilestoneDone ticks with today and unticks clearing both', () => {
  const base = file();
  const ticked = setMilestoneDone(base, 'plans-2027', 'm-0001', true, '2026-12-03');
  assert.deepEqual([ticked.projects[0].milestones[0].done, ticked.projects[0].milestones[0].doneAt], [true, '2026-12-03']);
  const unticked = setMilestoneDone(ticked, 'plans-2027', 'm-0001', false);
  assert.deepEqual([unticked.projects[0].milestones[0].done, unticked.projects[0].milestones[0].doneAt], [false, null]);
  assert.throws(() => setMilestoneDone(base, 'plans-2027', 'm-0001', 'yes', '2026-12-03'), /true or false/);
});

test('deleteMilestone removes only that milestone', () => {
  const base = file([proj({ milestones: [ms(), ms({ id: 'm-0002', title: 'Intro' })] })]);
  assert.deepEqual(deleteMilestone(base, 'plans-2027', 'm-0001').projects[0].milestones.map((m) => m.id), ['m-0002']);
});

/* ── Order and hue ───────────────────────────────────────────────────────── */

const named = (...ids) => file(ids.map((id) => proj({ id, name: id })));
const order = (data) => data.projects.map((p) => p.id);

test('moveProject puts a project before another, or at the end', () => {
  const data = named('a', 'b', 'c', 'd');
  assert.deepEqual(order(moveProject(data, 'c', 'a')), ['c', 'a', 'b', 'd']);
  assert.deepEqual(order(moveProject(data, 'a', 'd')), ['b', 'c', 'a', 'd']);
  assert.deepEqual(order(moveProject(data, 'b', null)), ['a', 'c', 'd', 'b']);
  assert.deepEqual(order(data), ['a', 'b', 'c', 'd'], 'the input is not changed');
  assert.throws(() => moveProject(data, 'a', 'a'), ProjectError);
  assert.throws(() => moveProject(data, 'x', 'a'), /No project with id "x"/);
  assert.throws(() => moveProject(data, 'a', 'x'), /No project with id "x"/);
});

test('moveProject keeps every hue the projects showed before the move', () => {
  const data = named('a', 'b', 'c');
  const before = Object.fromEntries(data.projects.map((p, i) => [p.id, hueOf(data.projects, i)]));
  const moved = moveProject(data, 'c', 'a');
  for (const p of moved.projects) assert.equal(p.hue, before[p.id]);
  assert.equal(validate(moved), null);
});

test('createProject gives the least-used hue; validate checks hue', () => {
  const data = named('a', 'b');   // hues 0 and 1 by position
  const { data: next, id } = createProject(data, { name: 'Third', folder: null, deadline: null });
  assert.equal(next.projects.find((p) => p.id === id).hue, 2);
  const moved = moveProject(next, id, 'a');
  assert.equal(hueOf(moved.projects, 0), 2, 'a moved project keeps its hue');
  assert.match(validate(file([proj({ hue: 6 })])), /hue must be a whole number from 0 to 5/);
  assert.match(validate(file([proj({ hue: 1.5 })])), /hue/);
  assert.equal(validate(file([proj({ hue: 5 })])), null);
});

test('a roadmap may sit in docs/, nowhere deeper', () => {
  const data = file([proj({ folder: 'C:/p' })]);
  assert.equal(updateProject(data, 'plans-2027', { roadmap: 'docs/ROADMAP.md' }).projects[0].roadmap, 'docs/ROADMAP.md');
  assert.equal(updateProject(data, 'plans-2027', { roadmap: 'ROADMAP.md' }).projects[0].roadmap, 'ROADMAP.md');
  for (const bad of ['notes/ROADMAP.md', 'docs/sub/ROADMAP.md', '../ROADMAP.md', 'docs/.hidden.md', '.ROADMAP.md', 'docs\\ROADMAP.md', 'ROADMAP.txt']) {
    assert.throws(() => updateProject(data, 'plans-2027', { roadmap: bad }), /folder root or in docs/, bad);
  }
});
