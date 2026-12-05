// Ask Claude drawer (SPECS 9.2, 9.5, 9.6). The conversation itself lives in
// main; this keeps what's on screen: the messages, the running turn, and an
// Undo per turn that changed a file.

import { $, el } from '../dom.js';
import { cc } from '../cc.js';
import { markdownToNode } from '../markdown.js';

const S = {
  open: false,
  found: true,
  turns: 0,          // turns sent in this conversation (main's count)
  running: false,    // a turn from this page is waiting for its answer
  busyElsewhere: false,   // main is running a turn this page didn't start (after a reload)
  timer: null,
};

const log = () => $('#chat-log');

/* ── Status ───────────────────────────────────────────────────────────────── */

/** Re-read the CLI status and conversation from main. Settings calls this after a save. */
export async function refreshChatStatus({ resetToggle = false } = {}) {
  try {
    const st = await cc.claude.status();
    S.found = st.found;
    S.turns = st.turns;
    S.busyElsewhere = st.running && !S.running;
    if (resetToggle || st.turns === 0) $('#chat-cc').checked = st.useCc;
  } catch {
    S.found = false;
  }
  paintControls();
}

function paintControls() {
  const busy = S.running || S.busyElsewhere;
  $('#chat-missing').hidden = S.found;
  $('#chat-input').disabled = busy || !S.found;
  $('#chat-send').disabled = busy || !S.found;
  $('#chat-send').hidden = busy;
  $('#chat-stop').hidden = !busy;
  $('#chat-new').disabled = busy;
  const toggle = $('#chat-cc');
  toggle.disabled = busy || S.turns > 0;
  toggle.closest('label').title = S.turns > 0
    ? 'Use /cc applies to the first message. Start a new conversation to change it.'
    : 'Start the conversation with the /cc skill.';
  $('#chat-status').textContent = S.busyElsewhere ? 'A turn is still running.' : '';
  $('#side-ask').classList.toggle('is-busy', busy);
}

/* ── Messages ─────────────────────────────────────────────────────────────── */

function scrollDown() {
  const box = log();
  box.scrollTop = box.scrollHeight;
}

function addUser(text) {
  const msg = el('div', 'chat-msg chat-user');
  msg.append(el('p', 'chat-user-text', text));
  log().append(msg);
  scrollDown();
}

function addPending() {
  const msg = el('div', 'chat-msg chat-pending');
  const line = el('p', 'chat-pending-text', 'Working…');
  msg.append(line);
  log().append(msg);
  const started = Date.now();
  clearInterval(S.timer);
  S.timer = setInterval(() => {
    line.textContent = `Working… ${Math.round((Date.now() - started) / 1000)} s`;
  }, 1000);
  scrollDown();
  return msg;
}

const money = (usd) => (usd < 0.01 ? `$${usd.toFixed(4)}` : `$${usd.toFixed(2)}`);

function changesLine(turnId, changes) {
  const line = el('div', 'chat-changes');
  const files = el('span', 'chat-changes-files');
  for (const c of changes) {
    const f = el('span', 'chat-change');
    f.append(el('span', 'chat-change-file', c.file));
    if (c.keys?.length) f.append(el('span', 'chat-change-keys', c.keys.join(', ')));
    f.append(el('span', 'chat-change-add', `+${c.added}`), el('span', 'chat-change-del', `−${c.removed}`));
    files.append(f);
  }
  line.append(files);
  const undo = el('button', 'ghost chat-undo', 'Undo');
  undo.type = 'button';
  const note = el('span', 'chat-undo-note');
  undo.addEventListener('click', async () => {
    undo.disabled = true;
    try {
      await cc.claude.undo(turnId);
      line.replaceChildren(el('span', 'chat-changes-text', `Undone: ${changes.map((c) => c.file).join(' and ')} restored.`));
      line.classList.add('is-undone');
    } catch (err) {
      note.textContent = err.message;
      // A conflict won't clear by itself; anything else may be worth another try.
      undo.disabled = err.code === 'CONFLICT';
    }
  });
  line.append(undo, note);
  return line;
}

function addReply({ reply, changes, restored, turnId }) {
  const msg = el('div', `chat-msg chat-claude${reply.ok ? '' : ' chat-fail'}`);
  // Failures are plain text (stderr, a stop notice), so no doc styling for them.
  const body = el('div', reply.ok ? 'chat-body doc' : 'chat-body');
  if (reply.ok && reply.text) body.append(markdownToNode(reply.text));
  else body.append(el('pre', 'chat-err', reply.text || '(no reply)'));
  msg.append(body);
  if (restored) msg.append(el('p', 'chat-restored', restored));
  if (changes?.length) msg.append(changesLine(turnId, changes));
  if (typeof reply.cost === 'number') { const cost = el('p', 'chat-cost', `≈ ${money(reply.cost)}`); cost.title = 'Estimated cost of this reply'; msg.append(cost); }
  log().append(msg);
  scrollDown();
}

function addError(message) {
  const msg = el('div', 'chat-msg chat-claude chat-fail');
  msg.append(el('p', 'chat-err', message));
  log().append(msg);
  scrollDown();
}

/* ── Turns ────────────────────────────────────────────────────────────────── */

async function send() {
  const input = $('#chat-input');
  const text = input.value.trim();
  if (!text || S.running || S.busyElsewhere || !S.found) return;
  const useCc = $('#chat-cc').checked;
  input.value = '';
  addUser(S.turns === 0 && useCc ? `/cc ${text}` : text);
  const pending = addPending();
  S.running = true;
  S.turns += 1;
  paintControls();
  try {
    addReply(await cc.claude.send({ text, useCc }));
  } catch (err) {
    if (err.code === 'NOTFOUND') S.found = false;
    if (err.code !== 'BUSY') S.turns = Math.max(0, S.turns - 1);
    addError(err.message);
    if (!input.value) input.value = text;   // nothing ran: give the text back
  } finally {
    clearInterval(S.timer);
    pending.remove();
    S.running = false;
    await refreshChatStatus();
    if (S.open) input.focus();
  }
}

async function stop() {
  $('#chat-stop').disabled = true;
  try {
    await cc.claude.stop();
  } finally {
    $('#chat-stop').disabled = false;
    // A turn started before a reload ends without an answer on this page.
    if (S.busyElsewhere) setTimeout(() => refreshChatStatus(), 800);
  }
}

async function newConversation() {
  try {
    await cc.claude.reset();
    log().replaceChildren();
    await refreshChatStatus({ resetToggle: true });
    $('#chat-input').focus();
  } catch (err) {
    addError(err.message);
  }
}

/* ── Open and close ───────────────────────────────────────────────────────── */

export function openChat() {
  S.open = true;
  $('#chat').hidden = false;
  document.querySelector('.app').classList.add('chat-open');
  $('#side-ask').setAttribute('aria-expanded', 'true');
  refreshChatStatus();
  $('#chat-input').focus();
}

export function closeChat() {
  S.open = false;
  $('#chat').hidden = true;
  document.querySelector('.app').classList.remove('chat-open');
  $('#side-ask').setAttribute('aria-expanded', 'false');
}

export const toggleChat = () => (S.open ? closeChat() : openChat());

export function initChat() {
  $('#side-ask').addEventListener('click', toggleChat);
  $('#chat-close').addEventListener('click', () => { closeChat(); $('#side-ask').focus(); });
  $('#chat-new').addEventListener('click', newConversation);
  $('#chat-stop').addEventListener('click', stop);
  $('#chat-form').addEventListener('submit', (e) => { e.preventDefault(); send(); });
  $('#chat-input').addEventListener('keydown', (e) => {
    // Enter sends; Shift+Enter is a new line.
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      send();
    }
  });
  $('#chat').addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      closeChat();
      $('#side-ask').focus();
    }
  });
  $('#chat-settings').addEventListener('click', () => { location.hash = '#/settings'; });
  refreshChatStatus();
}
