// Settings view (SPECS 10). Edits settings.json through main, which checks
// every value; an invalid one shows its message and nothing is saved.

import { $ } from '../dom.js';
import { cc } from '../cc.js';
import { refreshChatStatus } from '../components/chat.js';
import { loadArtwork } from '../components/artwork.js';
import { setSkyMotion } from '../components/sky.js';

let saved = null;     // settings as last read or saved
let dataDir = null;   // the folder shown, possibly picked but not saved yet
let artDir = null;    // likewise for the artwork folder

function fill(s) {
  saved = s;
  dataDir = s.dataDir;
  artDir = s.artworkDir;
  paintFolder();
  $('#set-art-minutes').value = String(s.artworkMinutes);
  $('#set-sky').checked = s.skyMotion;
  $('#set-command').value = s.claude.command;
  $('#set-usecc').checked = s.claude.useCc;
  $('#set-timeout').value = String(s.claude.timeoutSec);
  $('#set-warn').value = String(s.workloadWarn);
  $('#set-emails').value = s.heatmapAuthorEmails.join('\n');
  $('#set-check-result').hidden = true;
  showError(null);
}

function paintFolder() {
  const path = $('#set-datadir');
  path.textContent = dataDir || 'None chosen';
  path.classList.toggle('is-empty', !dataDir);
  path.classList.toggle('is-changed', !!saved && dataDir !== saved.dataDir);
  const art = $('#set-art');
  art.textContent = artDir || 'None chosen';
  art.classList.toggle('is-empty', !artDir);
  art.classList.toggle('is-changed', !!saved && artDir !== saved.artworkDir);
  $('#set-art-clear').hidden = !artDir;
}

function showError(message) {
  const box = $('#settings-error');
  box.textContent = message || '';
  box.hidden = !message;
}

const number = (sel) => {
  const raw = $(sel).value.trim();
  return raw === '' ? NaN : Number(raw);
};

function patchFromForm() {
  const patch = {
    claude: {
      command: $('#set-command').value,
      useCc: $('#set-usecc').checked,
      timeoutSec: number('#set-timeout'),
    },
    workloadWarn: number('#set-warn'),
    heatmapAuthorEmails: $('#set-emails').value.split(/\r?\n/),
    artworkMinutes: number('#set-art-minutes'),
    skyMotion: $('#set-sky').checked,
  };
  if (artDir !== saved?.artworkDir) patch.artworkDir = artDir;
  if (dataDir && dataDir !== saved?.dataDir) patch.dataDir = dataDir;
  return patch;
}

/** Fill the form from settings.json. Called each time the view opens. */
export async function loadSettingsView() {
  $('#settings-state').textContent = '';
  try {
    fill((await cc.settings.get()).settings);
  } catch (err) {
    showError(`Couldn't read settings: ${err.message}`);
  }
}

async function save(e) {
  e.preventDefault();
  if (!saved) return;
  const button = $('#settings-save');
  button.disabled = true;
  showError(null);
  $('#settings-state').textContent = 'Saving…';
  try {
    fill(await cc.settings.save(patchFromForm()));
    $('#settings-state').textContent = 'Saved.';
    refreshChatStatus();
    loadArtwork();
    setSkyMotion(saved.skyMotion);
  } catch (err) {
    showError(err.message);
    $('#settings-state').textContent = 'Not saved.';
  } finally {
    button.disabled = false;
  }
}

async function check() {
  const result = $('#set-check-result');
  const button = $('#set-check');
  button.disabled = true;
  result.hidden = false;
  result.className = 'settings-check';
  result.textContent = 'Checking…';
  try {
    const r = await cc.settings.checkClaude($('#set-command').value.trim());
    if (!r.found) {
      result.textContent = 'Not found. Ask Claude stays off until the command resolves.';
      result.classList.add('is-bad');
    } else {
      result.textContent = r.version ? `Found ${r.version} at ${r.path}` : `Found ${r.path}, but it gave no version`;
      result.classList.add('is-good');
    }
  } catch (err) {
    result.textContent = err.message;
    result.classList.add('is-bad');
  } finally {
    button.disabled = false;
  }
}

async function pickFolder() {
  try {
    const dir = await cc.pickFolder('Choose the folder that holds config.json');
    if (!dir) return;
    dataDir = dir;
    paintFolder();
    $('#settings-state').textContent = 'Folder chosen. Save to switch to it.';
  } catch (err) {
    showError(err.message);
  }
}

async function pickArt() {
  try {
    const dir = await cc.pickFolder('Choose the folder of images for the artwork corner');
    if (!dir) return;
    artDir = dir;
    paintFolder();
    $('#settings-state').textContent = 'Folder chosen. Save to use it.';
  } catch (err) {
    showError(err.message);
  }
}

export function initSettings() {
  $('#set-art-pick').addEventListener('click', pickArt);
  $('#set-art-clear').addEventListener('click', () => {
    artDir = null;
    paintFolder();
    $('#settings-state').textContent = 'Save to stop showing artwork.';
  });
  $('#settings-form').addEventListener('submit', save);
  $('#settings-revert').addEventListener('click', () => {
    if (saved) fill(saved);
    $('#settings-state').textContent = '';
  });
  $('#set-check').addEventListener('click', check);
  $('#set-datadir-pick').addEventListener('click', pickFolder);
  $('#settings-form').addEventListener('input', () => { $('#settings-state').textContent = ''; });
}
