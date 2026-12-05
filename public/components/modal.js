// Dialogs on top of <dialog>: a generic modal, a confirm, and a form that
// stays open with the user's input when saving fails (SPECS 3.4).

import { el } from '../dom.js';
import { cc } from '../cc.js';

/**
 * openModal({ title, body, actions }) → { dialog, close, setError }.
 * actions: [{ label, kind: 'primary' | 'danger' | 'ghost', onClick(api) }].
 * Esc and the Cancel button close it; nothing else does.
 */
export function openModal({ title, body, actions = [], cancelLabel = 'Cancel', onClose = () => {} }) {
  const dialog = el('dialog', 'modal');
  const form = el('form', 'modal-form');
  form.method = 'dialog';
  const heading = el('h2', 'modal-title', title);
  const error = el('p', 'modal-error');
  error.hidden = true;
  error.setAttribute('role', 'alert');
  const footer = el('div', 'modal-actions');

  const api = {
    dialog,
    close() {
      if (dialog.open) dialog.close();
    },
    setError(message) {
      error.textContent = message || '';
      error.hidden = !message;
    },
    setBusy(busy) {
      for (const b of footer.querySelectorAll('button')) b.disabled = busy;
    },
  };

  const left = el('div', 'modal-actions-left');
  const right = el('div', 'modal-actions-right');
  for (const a of actions) {
    const b = el('button', a.kind === 'primary' ? 'btn btn-primary' : a.kind === 'danger' ? 'btn btn-danger' : 'ghost', a.label);
    b.type = a.kind === 'primary' ? 'submit' : 'button';
    if (a.kind !== 'primary') b.addEventListener('click', () => a.onClick(api));
    (a.side === 'left' ? left : right).append(b);
    if (a.kind === 'primary') {
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        a.onClick(api);
      });
    }
  }
  const cancel = el('button', 'ghost', cancelLabel);
  cancel.type = 'button';
  cancel.addEventListener('click', () => api.close());
  right.prepend(cancel);
  footer.append(left, right);

  const head = el('div', 'modal-head');
  const x = el('button', 'modal-x');
  x.type = 'button';
  x.setAttribute('aria-label', 'Close');
  x.innerHTML = '<svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><path d="M2 2l10 10M12 2L2 12" stroke="currentColor" stroke-width="1.4"/></svg>';   // static markup
  x.addEventListener('click', () => api.close());
  head.append(heading, x);

  form.append(head, body, error, footer);
  dialog.append(form);
  dialog.addEventListener('close', () => {
    dialog.remove();
    onClose();
  });
  document.body.append(dialog);
  dialog.showModal();
  return api;
}

/** Resolves true when confirmed. */
export function confirmModal({ title, message, confirmLabel = 'Confirm', danger = false }) {
  return new Promise((resolve) => {
    let answered = false;
    openModal({
      title,
      body: el('p', 'modal-text', message),
      actions: [{
        label: confirmLabel,
        kind: danger ? 'danger' : 'primary',
        onClick(api) {
          answered = true;
          api.close();
          resolve(true);
        },
      }],
      onClose: () => { if (!answered) resolve(false); },
    });
  });
}

/* ── Form fields ─────────────────────────────────────────────────────────── */

export function field(label, control, hint) {
  const wrap = el('label', 'field');
  wrap.append(el('span', 'field-label', label), control);
  if (hint) wrap.append(el('span', 'field-hint', hint));
  return wrap;
}

export function textInput(value = '', { required = false, placeholder = '' } = {}) {
  const input = el('input', 'input');
  input.type = 'text';
  input.value = value;
  input.required = required;
  input.placeholder = placeholder;
  input.spellcheck = false;
  return input;
}

export function dateInput(value = '') {
  const input = el('input', 'input input-date');
  input.type = 'date';
  input.value = value || '';
  return input;
}

/**
 * A folder field: shows the path, with Choose… and Clear. get() returns the
 * path or null. The picker runs in main; the page never types a path.
 */
export function folderInput(value, { title = 'Choose a folder', onChange = () => {} } = {}) {
  let current = value || null;
  const wrap = el('div', 'folder-input');
  const shown = el('code', 'folder-path');
  const choose = el('button', 'ghost', 'Choose…');
  const clear = el('button', 'ghost', 'Clear');
  choose.type = clear.type = 'button';
  const paint = () => {
    shown.textContent = current || 'No folder';
    shown.classList.toggle('is-empty', !current);
    clear.hidden = !current;
  };
  choose.addEventListener('click', async () => {
    const picked = await cc.pickFolder(title);
    if (picked) {
      current = picked;
      paint();
      onChange(current);
    }
  });
  clear.addEventListener('click', () => {
    current = null;
    paint();
    onChange(current);
  });
  paint();
  wrap.append(shown, choose, clear);
  return { node: wrap, get: () => current };
}
