// Small DOM helpers shared by the shell and the views.

export const $ = (sel) => document.querySelector(sel);

export const el = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
};

export const plural = (n, word) => `${word}${n === 1 ? '' : 's'}`;

let toastTimer;
export function toast(message, onUndo) {
  const box = $('#toast');
  box.replaceChildren(el('span', null, message));
  if (onUndo) {
    const btn = el('button', 'toast-undo', 'Undo');
    btn.type = 'button';
    btn.addEventListener('click', () => { box.hidden = true; onUndo(); });
    box.append(btn);
  }
  box.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { box.hidden = true; }, onUndo ? 8000 : 4000);
}

