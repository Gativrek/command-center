// A stand-in for the Claude Code CLI (SPECS 12). It reads the prompt on
// stdin, records its arguments and stdin in fake-claude.log.json in the
// working directory, acts on a keyword in the prompt, and prints a JSON
// result like `claude -p --output-format json`.
//
//   EDIT_CONFIG   sets config.json's "note" field
//   EDIT_PROJECTS renames the first project in projects.json
//   CORRUPT       writes invalid JSON to config.json
//   BAD_PROJECTS  writes a projects.json that fails validation
//   HANG          never answers (for timeout and Stop)
//   FAIL          exits 1 with lines on stderr
//   IS_ERROR      exits 0 with is_error: true

import { readFileSync, writeFileSync, appendFileSync } from 'node:fs';

let stdin = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (d) => { stdin += d; });
process.stdin.on('end', () => {
  appendFileSync('fake-claude.log.json', `${JSON.stringify({ argv: process.argv.slice(2), stdin })}\n`);
  const at = Math.max(process.argv.indexOf('--resume'), process.argv.indexOf('--session-id'));
  const session = at > 0 ? process.argv[at + 1] : 'fake-session-1';
  const reply = (result, extra = {}) => {
    process.stdout.write(JSON.stringify({ type: 'result', subtype: 'success', is_error: false, result, session_id: session, total_cost_usd: 0.0123, ...extra }));
  };

  if (stdin.includes('HANG')) {
    setInterval(() => {}, 1000);
    return;
  }
  if (stdin.includes('FAIL')) {
    for (let i = 1; i <= 25; i++) process.stderr.write(`err line ${i}\n`);
    process.exit(1);
  }
  if (stdin.includes('IS_ERROR')) {
    reply('Something went wrong on the CLI side.', { is_error: true, subtype: 'error_during_execution' });
    return;
  }
  if (stdin.includes('EDIT_CONFIG')) {
    const c = JSON.parse(readFileSync('config.json', 'utf8'));
    c.note = 'edited by fake claude';
    writeFileSync('config.json', `${JSON.stringify(c, null, 2)}\n`);
  }
  if (stdin.includes('EDIT_PROJECTS')) {
    const p = JSON.parse(readFileSync('projects.json', 'utf8'));
    p.projects[0].name = 'Renamed by fake claude';
    writeFileSync('projects.json', `${JSON.stringify(p, null, 2)}\n`);
  }
  if (stdin.includes('CORRUPT')) writeFileSync('config.json', '{ "broken": ');
  if (stdin.includes('BAD_PROJECTS')) writeFileSync('projects.json', JSON.stringify({ version: 1, projects: [{ id: 'Bad Id', name: 'x' }] }));
  reply(`Done. You said: ${stdin.split('\n')[0]}`);
});
