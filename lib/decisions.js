// The v1 "Needs a decision" rules (SPECS 5), as pure functions over config.
//
// Deliberately narrow:
//   - two decisions, both of which only *quiet* a project;
//   - only for a project that is currently waiting on a decision;
//   - undo only removes entries those two decisions created.
// Nothing here touches git or runs a command.

export const DECISIONS = new Set(['quiet', 'local']);

export class DecisionError extends Error {
  constructor(message) {
    super(message);
    this.name = 'DecisionError';
  }
}

/** Local calendar date, YYYY-MM-DD (SPECS 3.3: no timezone conversion). */
export function localToday(now = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}`;
}

export function checkArgs(args, { needDecision }) {
  if (!args || typeof args !== 'object') throw new DecisionError('Expected an object.');
  const { root, dir, decision } = args;
  if (typeof root !== 'string' || typeof dir !== 'string' || !root || !dir) {
    throw new DecisionError('root and dir must be non-empty strings.');
  }
  if (needDecision && !DECISIONS.has(decision)) {
    throw new DecisionError(`Unknown decision "${decision}". Expected "quiet" or "local".`);
  }
  return { root, dir, decision };
}

/**
 * Return a new config with the decision recorded. `state` is buildState(cfg):
 * the target must be in state.undeclared right now.
 */
export function applyDecide(cfg, state, args, today = localToday()) {
  const { root, dir, decision } = checkArgs(args, { needDecision: true });
  const target = (state.undeclared || []).find((u) => u.root === root && u.dir === dir);
  if (!target) throw new DecisionError(`${dir} isn't waiting on a decision anymore. Refresh the page.`);
  const next = structuredClone(cfg);
  next.repos = next.repos || [];
  next.repos.push({ root: target.root, dir: target.dir, name: target.dir, visibility: decision, decidedAt: today });
  return next;
}

/** Return a new config with the quiet/local entry for root+dir removed. */
export function applyUndo(cfg, args) {
  const { root, dir } = checkArgs(args, { needDecision: false });
  const index = (cfg.repos || []).findIndex((r) => r.root === root && r.dir === dir && DECISIONS.has(r.visibility));
  if (index < 0) throw new DecisionError(`No quiet or local-only decision for ${dir} to undo.`);
  const next = structuredClone(cfg);
  next.repos.splice(index, 1);
  return next;
}
