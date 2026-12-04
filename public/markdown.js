// Markdown to a safe DOM fragment, for the docs viewer (SPECS 6.4) and
// Claude's replies (9.2): marked, then DOMPurify.

import { marked } from '/vendor/marked.js';
import DOMPurify from '/vendor/dompurify.js';

export function markdownToNode(text) {
  const html = marked.parse(text, { gfm: true, async: false });
  const frag = DOMPurify.sanitize(html, {
    RETURN_DOM_FRAGMENT: true,
    FORBID_TAGS: ['style', 'form', 'button', 'textarea', 'select'],
    FORBID_ATTR: ['style'],
  });
  // Task-list checkboxes stay, read-only (nothing is edited here); other inputs go.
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
