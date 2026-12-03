// Synthetic git repos for tests (SPECS 12): built in a temp folder, with
// commits dated through GIT_AUTHOR_DATE / GIT_COMMITTER_DATE.

import { execFileSync } from 'node:child_process';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export async function tempDir(t, prefix = 'cc-test-') {
  const dir = await mkdtemp(join(tmpdir(), prefix));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

function run(cwd, args, env = {}) {
  return execFileSync('git', ['-c', 'commit.gpgsign=false', '-c', 'core.autocrlf=false', ...args], {
    cwd,
    encoding: 'utf8',
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: 'Test', GIT_AUTHOR_EMAIL: 'me@example.com',
      GIT_COMMITTER_NAME: 'Test', GIT_COMMITTER_EMAIL: 'me@example.com',
      GIT_CONFIG_NOSYSTEM: '1',
      ...env,
    },
    windowsHide: true,
  }).trim();
}

/** Create a repo at `dir` (created if needed). Returns helpers bound to it. */
export async function makeRepo(dir) {
  await mkdir(dir, { recursive: true });
  run(dir, ['init', '-q', '-b', 'main']);
  let n = 0;
  return {
    dir,
    git: (args, env) => run(dir, args, env),
    /** Commit a change on `date` (YYYY-MM-DD), at noon local time. */
    async commit(date, { email = 'me@example.com', file = 'f.txt', text } = {}) {
      n += 1;
      await writeFile(join(dir, file), text ?? `change ${n}\n`);
      run(dir, ['add', '-A']);
      const when = `${date}T12:00:00`;
      run(dir, ['commit', '-q', '-m', `c${n}`], {
        GIT_AUTHOR_DATE: when, GIT_COMMITTER_DATE: when, GIT_AUTHOR_EMAIL: email,
      });
      return run(dir, ['rev-parse', 'HEAD']);
    },
    addRemote(url = 'https://example.com/r.git') {
      run(dir, ['remote', 'add', 'origin', url]);
    },
  };
}
