// New project (SPECS 6.8) and Edit project (6.7) dialogs.

import { el, toast } from '../dom.js';
import { openModal, confirmModal, field, textInput, dateInput, folderInput } from '../components/modal.js';
import { P, change, allProjects, activeProjects, beforeIdFor } from '../projects.js';

/** Mirrors lib/projects.js slugify: "Ação Física 2027!" → "acao-fisica-2027". */
function slugify(name) {
  const slug = String(name)
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48)
    .replace(/-+$/, '');
  return slug || 'project';
}
import { cc } from '../cc.js';

/** Open the New project dialog, optionally prefilled from a suggestion. */
export function openNewProject({ name = '', folder = null } = {}) {
  let base = P.version;   // the version this form is based on
  const nameIn = textInput(name, { required: true, placeholder: 'PLANS 2027 paper' });
  const folderIn = folderInput(folder, { title: 'Choose the project folder' });
  const deadlineIn = dateInput('');

  // The id the main process will give it (lib/projects.js slugify + uniqueId).
  const idLine = el('span', 'field-hint');
  const idCode = el('code');
  idLine.append('Id: ', idCode, ', fixed once created');
  const paintId = () => {
    const taken = new Set(allProjects().map((p) => p.id));
    const slug = slugify(nameIn.value);
    let id = slug;
    for (let n = 2; taken.has(id); n++) id = `${slug}-${n}`;
    idCode.textContent = id;
    idLine.hidden = !nameIn.value.trim();
  };
  nameIn.addEventListener('input', paintId);
  paintId();
  const nameField = field('Name', nameIn);
  nameField.append(idLine);

  const body = el('div', 'modal-body');
  body.append(
    nameField,
    field('Folder', folderIn.node, 'Optional. Without one, the project has no git data.'),
    field('Deadline', deadlineIn, 'Optional. Sets the countdown.'),
  );

  const api = openModal({
    title: 'New project',
    body,
    actions: [{
      label: 'Create',
      kind: 'primary',
      async onClick(m) {
        m.setError('');
        m.setBusy(true);
        try {
          const { id } = await change(() => cc.projects.create({
            baseVersion: base, name: nameIn.value, folder: folderIn.get(), deadline: deadlineIn.value || null,
          }));
          m.close();
          location.hash = `#/p/${id}`;
        } catch (err) {
          if (err.code === 'CONFLICT') base = P.version;
          m.setError(err.message);
        } finally {
          m.setBusy(false);
        }
      },
    }],
  });
  nameIn.focus();
  return api;
}

/**
 * Open Edit project. `info` is the project view's folder info, used for the
 * roadmap choices (the root .md files of the saved folder).
 */
export function openEditProject(project, info) {
  let base = P.version;
  const nameIn = textInput(project.name, { required: true });
  const deadlineIn = dateInput(project.deadline);

  const roadmapIn = el('select', 'input');
  const roadmapHint = el('span', 'field-hint');
  const paintRoadmap = (folderChanged) => {
    roadmapIn.replaceChildren();
    const none = el('option', null, 'None');
    none.value = '';
    roadmapIn.append(none);
    const choices = folderChanged ? [] : [...(info?.mdFiles || [])];
    if (!folderChanged && project.roadmap && !choices.includes(project.roadmap)) choices.push(project.roadmap);
    for (const f of choices) {
      const o = el('option', null, f);
      o.value = f;
      roadmapIn.append(o);
    }
    roadmapIn.value = folderChanged ? '' : project.roadmap || '';
    roadmapIn.disabled = folderChanged || !project.folder;
    roadmapHint.textContent = folderChanged
      ? 'Save the new folder first, then choose its roadmap.'
      : project.folder ? 'A .md file at the folder root or in docs/.' : 'Needs a folder.';
  };
  const folderIn = folderInput(project.folder, {
    title: 'Choose the project folder',
    onChange: (f) => paintRoadmap((f || null) !== (project.folder || null)),
  });
  paintRoadmap(false);

  const roadmapField = field('Roadmap', roadmapIn);
  roadmapField.append(roadmapHint);

  // Position in the sidebar, the single-click way to reorder (dragging is the other).
  const ids = activeProjects().map((p) => p.id);
  const from = ids.indexOf(project.id);
  const positionIn = el('select', 'input');
  ids.forEach((_, i) => {
    const o = el('option', null, `${i + 1} of ${ids.length}`);
    o.value = String(i);
    positionIn.append(o);
  });
  positionIn.value = String(from);

  const body = el('div', 'modal-body');
  body.append(
    field('Name', nameIn),
    field('Folder', folderIn.node),
    field('Deadline', deadlineIn, 'Optional.'),
    roadmapField,
  );
  if (from >= 0 && ids.length > 1) body.append(field('Position', positionIn, 'Order in the sidebar. You can also drag it there.'));
  body.append(el('p', 'field-hint', `Id: ${project.id} (never changes)`));

  const run = async (m, fn, after) => {
    m.setError('');
    m.setBusy(true);
    try {
      await change(fn);
      m.close();
      after?.();
    } catch (err) {
      if (err.code === 'CONFLICT') base = P.version;
      m.setError(err.message);
    } finally {
      m.setBusy(false);
    }
  };

  return openModal({
    title: `Edit ${project.name}`,
    body,
    actions: [
      {
        label: project.archived ? 'Unarchive' : 'Archive',
        kind: 'ghost',
        side: 'left',
        onClick: (m) => run(m, () => cc.projects.update({ baseVersion: base, id: project.id, patch: { archived: !project.archived } }),
          () => toast(`${project.name} ${project.archived ? 'unarchived' : 'archived'}.`)),
      },
      {
        label: 'Delete',
        kind: 'danger',
        side: 'left',
        async onClick(m) {
          const ok = await confirmModal({
            title: `Delete ${project.name}?`,
            message: 'This removes the project from Command Center. No files are deleted; the folder and its docs stay as they are.',
            confirmLabel: 'Delete project',
            danger: true,
          });
          if (!ok) return;
          await run(m, () => cc.projects.remove({ baseVersion: base, id: project.id }), () => {
            toast(`${project.name} deleted. Its files are untouched.`);
            location.hash = '#/overview';
          });
        },
      },
      {
        label: 'Save',
        kind: 'primary',
        onClick: (m) => {
          const folder = folderIn.get();
          const patch = { name: nameIn.value, folder, deadline: deadlineIn.value || null };
          if (!roadmapIn.disabled) patch.roadmap = roadmapIn.value || null;
          else if ((folder || null) !== (project.folder || null)) patch.roadmap = null;
          const to = Number(positionIn.value);
          return run(m, async () => {
            const { version } = await cc.projects.update({ baseVersion: base, id: project.id, patch });
            if (from >= 0 && to !== from) await cc.projects.move({ baseVersion: version, id: project.id, beforeId: beforeIdFor(ids, project.id, to) });
          });
        },
      },
    ],
  });
}
