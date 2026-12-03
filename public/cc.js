// The page's handle on window.cc (preload.cjs). Calls resolve to their value
// or throw an Error carrying main's `code` (CONFLICT, PROJECT, DOC, ...).
// The bridge passes results as plain data because an Error crossing it keeps
// only its message.

function unwrap(r) {
  if (r && r.ok) return r.value;
  const err = new Error(r?.error || 'No answer from the app.');
  err.code = r?.code || 'ERROR';
  throw err;
}

function wrap(obj) {
  const out = {};
  for (const [key, value] of Object.entries(obj)) {
    if (key === 'onChanged') out[key] = value;   // an event subscription, not a call
    else if (typeof value === 'function') out[key] = async (...args) => unwrap(await value(...args));
    else out[key] = wrap(value);
  }
  return out;
}

export const cc = wrap(window.cc);
