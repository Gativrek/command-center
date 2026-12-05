// Artwork corner (SPECS 4.1): the sidebar frame that rotates through images
// from the folder chosen in Settings. Shuffled once per launch, no repeats
// until every image has shown; click for the next one, right-click opens the folder.

import { $, el } from '../dom.js';
import { cc } from '../cc.js';

const NOTE = {
  unset: 'Pick a folder in Settings',
  missing: 'Artwork folder not found',
  empty: 'No images in the artwork folder',
};

let order = [];
let at = -1;
let timer = null;
let listing = null;

function shuffle(list) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function placeholder(problem) {
  const svg = '<svg width="34" height="28" viewBox="0 0 34 28" fill="none" aria-hidden="true"><rect x=".5" y=".5" width="33" height="27" stroke="currentColor"/><circle cx="24" cy="8" r="3" stroke="currentColor"/><path d="M1 24l10-10 8 8 5-5 9 9" stroke="currentColor"/></svg>';
  $('#art').removeAttribute('aria-label');   // the note below names it
  const pic = $('#art-pic');
  pic.innerHTML = svg;   // static markup, no data in it
  pic.append(el('span', 'art-note', NOTE[problem]));
  $('#art').setAttribute('aria-label', NOTE[problem]);
}

function show() {
  if (!order.length) return;
  at = (at + 1) % order.length;
  if (at === 0 && order.length > 1) {
    const last = order[order.length - 1];
    order = shuffle(order);
    if (order[0] === last) order.push(order.shift());   // no repeat across the boundary
  }
  const name = order[at];
  const img = el('img');
  img.alt = '';
  img.src = `art://img/${encodeURIComponent(name)}`;
  img.addEventListener('error', () => { if (order.length > 1) next(); });
  $('#art-pic').replaceChildren(img);
  $('#art').setAttribute('aria-label', `Artwork ${at + 1} of ${order.length}, show next`);
}

function schedule() {
  clearInterval(timer);
  if (order.length > 1) timer = setInterval(show, (listing?.minutes || 10) * 60_000);
}

function next() {
  show();
  schedule();
}

export async function loadArtwork() {
  try {
    listing = await cc.art.list();
  } catch {
    listing = { files: [], problem: 'missing', minutes: 10 };
  }
  $('#art').hidden = false;
  clearInterval(timer);
  if (listing.problem) {
    order = [];
    placeholder(listing.problem);
    return;
  }
  order = shuffle(listing.files);
  at = -1;
  show();
  schedule();
}

export function initArtwork() {
  $('#art').addEventListener('click', () => {
    if (order.length) next();
    else location.hash = '#/settings';
  });
  $('#art').addEventListener('contextmenu', (e) => {
    e.preventDefault();
    cc.art.openFolder().catch(() => {});
  });
  loadArtwork();
}
