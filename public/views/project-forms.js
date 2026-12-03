// New project (SPECS 6.8) and Edit project (6.7) dialogs.

import { el, toast } from '../dom.js';
import { openModal, confirmModal, field, textInput, dateInput, folderInput } from '../components/modal.js';
import { P, change } from '../projects.js';
import { cc } from '../cc.js';

/** Open the New project dialog, optionally prefilled from a suggestion. */
export function openNewProject({ name = '', folder = null } = {}) {
  let base = P.version;   // the version this form is based on
  const nameIn = textInput(name, { required: true, placeholder: 'PLANS 2027 paper' });
  const folderIn = folderInput(folder, { title: 'Choose the project folder' });
  const deadlineIn = dateInput('');

  const body = el('div', 'modal-body');
  body.append(
    field('Name', nameIn),
    field('Folder', folderIn.node, 'Optional. A paper kept elsewhere needs none.'),
    field('Deadline', deadlineIn, 'Optional.'),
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
      : project.folder ? 'A .md file at the folder root.' : 'Needs a folder.';
  };
  const folderIn = folderInput(project.folder, {
    title: 'Choose the project folder',
    onChange: (f) => paintRoadmap((f || null) !== (project.folder || null)),
  });
  paintRoadmap(false);

  const roadmapField = field('Roadmap', roadmapIn);
  roadmapField.append(roadmapHint);
  const body = el('div', 'modal-body');
  body.append(
    field('Name', nameIn),
    field('Folder', folderIn.node),
    field('Deadline', deadlineIn, 'Optional.'),
    roadmapField,
    el('p', 'field-hint', `Id: ${project.id} (never changes)`),
  );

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
          return run(m, () => cc.projects.update({ baseVersion: base, id: project.id, patch }));
        },
      },
    ],
  });
}
