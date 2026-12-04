# Roadmap

Work path for v2, derived from `SPECS.md`. Each phase ends in something Gabriel can run. A phase is done when its checkboxes are ticked, `npm test` passes, and its "Done when" check holds.

This file is parsed by the app (SPECS 7): keep `### Phase N: Title` headings and `- [ ]` / `- [x]` items exactly in this form.

## v2.0: "Desktop command center"

### Phase 0: Baseline and Electron shell
- [x] `git init`, `.gitignore` (`node_modules/`, `dist/`, `*.tmp`), commit v1 unchanged as `chore: v1 baseline`
- [x] package.json: add electron, electron-builder, marked, dompurify; scripts start, dist, state, test (SPECS 2.3, 2.4)
- [x] main.js: window, single-instance lock, remembered window bounds, security settings, CSP and the app:// scheme (SPECS 2.2)
- [x] lib/store.js: versioned atomic IO and ConflictError, with tests (SPECS 3.4)
- [x] preload.cjs bridge; IPC for state, decide and undo with the v1 rules (SPECS 5) (rules in lib/decisions.js, tested; Go quiet and Too small + Undo verified to restore config.json byte for byte)
- [x] lib/settings.js: settings.json, dataDir resolution, first-run folder picker (SPECS 3.1)
- [x] cli.js replaces `server.js --print`; `npm run state` output identical to v1 (verified by diff against `server.js --print` on the same config.json, ignoring `generatedAt`)
- [x] Renderer uses `window.cc`; every v1 panel renders as before (counts match `npm run state`; fixed v1's `[hidden]` being overridden by component CSS)
- [x] Remove server.js and Command Center.cmd; update README (layout, how to run and package; drop the "no .exe" paragraph and the zero-dependency claims)
- [x] `npm run dist` builds the NSIS installer; the installed app starts from the Start menu (installed per user, launched from the Start-menu shortcut; same panel counts as `npm run state`; Go quiet + Undo restored config.json byte for byte)

Done when: the installed app shows the same panels and numbers v1 showed for the same config.json, and the Needs a decision buttons and Undo still work.

### Phase 1: Navigation and heatmap
- [x] Sidebar and hash routes; v1 page moved to `#/shipping`; Overview placeholder; shortcuts (SPECS 4) (later-phase entries hidden until they land)
- [x] File watcher, refresh on focus and F5 (SPECS 3.5) (verified in a hidden run: rewriting config.json triggers a refresh; F5 refreshes)
- [x] lib/heatmap.js with tests (SPECS 8.6)
- [x] Heatmap on Overview: All / Public toggle, totals, day tooltips (numbers match `npm run state -- --heatmap`; today's 16 commits in this remote-less repo show in All, not Public)

Done when: a commit in any watched or tracked repo shows up in today's heatmap cell after F5, and Public excludes private repos.

### Phase 2: Projects
- [x] lib/projects.js: validation and id generation, with tests (SPECS 3.3)
- [x] IPC for project create, update, archive, delete; docs.read with the path guard and its tests (SPECS 6.4) (file-symlink case skips without Developer Mode; junction case runs)
- [x] New project modal and Edit project (SPECS 6.7, 6.8)
- [x] Project view: header, notes, docs viewer (SPECS 6.1, 6.4, 6.6)
- [x] Sidebar project list with status dots and the Archived disclosure (SPECS 4)
- [x] Suggestions banner with Add and Ignore (SPECS 6.9) (hidden run on a throwaway data folder: hand edit reloads without restart; stale form save refused with the conflict message, input kept)

Done when: Gabriel creates a project without a folder (a paper) and one from a suggestion (Momenta), and a hand edit of projects.json while the app is open appears without a restart and makes a stale form save fail with the conflict message.

### Phase 3: Milestones and Gantt
- [x] Milestone list: add, edit, delete, tick, untick (SPECS 6.3) (checked in hidden mode: tick and untick, chart click opens the edit row, stale save refused with input kept, add, bad span refused, delete with confirmation)
- [x] components/gantt.js: milestone bars and diamonds, today and deadline lines, range presets (SPECS 6.2) (layout in gantt-model.js with node tests; 4 milestones and a deadline screenshotted at 1M, 3M and 6M)
- [x] Done, overdue and upcoming styles in light and dark themes (both themes screenshotted; a tick restyles list and chart in under 0.1 s)

Done when: a paper project with four milestones and a deadline reads correctly at 1M, 3M and 6M, and ticking a milestone moves it to the done style at once.

### Phase 4: Roadmap parsing and history
- [x] Copy the current ROADMAP.md of majula, momenta-excitantia-et-aura and projeto-veiculos into `test/fixtures/roadmaps/` (SPECS 7.1) (copied 2026-12-03; Momenta's has CRLF endings, kept)
- [x] lib/roadmap.js parse, with fixture tests (SPECS 7.1) (8, 10 and 9 phases; groups, CLOSED dates and statuses as in the fixture table)
- [x] Tick history from git, with synthetic-repo tests (SPECS 7.2, 12) (plain tick, appended note, untick, added done, several in one commit, rename, look-alike items, file leaving git; `npm run state -- --roadmap <folder>` on the three real repos matches the done line)
- [x] History cache (SPECS 3.6) (userData/cache/roadmap-history.json keyed by folder, file and HEAD; a hit skips git log, tested)
- [x] Phases in the Gantt and the roadmap progress list (SPECS 6.2, 6.5) (hidden mode on the three real folders, both themes: Momenta 0–6 dated Nov 17, 7–9 undated, 2 and 4 active; veiculos Sep 16–20; Majula diamonds at CLOSED dates; clicking a phase opens it in the list)

Done when: Momenta's view shows Phases 0–6 as dated bars from real tick dates (from git, before the roadmap left it), Phases 7–9 as done and undated, and Phases 2 and 4 as active; projeto-veiculos shows Phases 0–8 dated from 2026-09-16 to 2026-09-20; and Majula's closed phases sit at their CLOSED dates.

### Phase 5: Overview
- [x] Next steps, with ordering tests (SPECS 8.2) (overdue oldest first, nearest date, undated by latest commit, Nothing scheduled; checked in hidden mode with four projects)
- [x] Timeline with lane packing, with tests (SPECS 8.3) (1M, 3M and 6M screenshotted in both themes; milestones open with their edit row, deadlines and lane names open the project)
- [x] Workload strip, with counting tests (SPECS 8.4) (a week with 5 items across three projects shows the warning colour; ticking one on disk drops it to 4 live)
- [x] Month calendar (SPECS 8.5) (December and January screenshotted; chips, bars split at week ends, +2 more opens its list; every item opens its project)

Done when: with milestones in at least three projects, a week holding three or more of them shows the warning colour, and clicking any item on the timeline or calendar opens its project.

### Phase 6: Ask Claude
- [x] lib/claude.js: command resolution on Windows, arguments, prompt on stdin, `--resume`, timeout, Stop (SPECS 9.3, 9.6) (claude.cmd resolves to claude.exe, spawned without a shell; real CLI 2.1.239: JSON shape, `--session-id` then `--resume` keep one session, an allowed edit to config.json worked, README.txt and a new file stayed untouched, `/cc` runs in `-p` mode)
- [x] Snapshot, validation, restore and Undo, tested against a fake `claude` script (SPECS 9.4, 12) (test/claude.test.js: invalid JSON and invalid projects.json restored, Undo refused after an outside change, Stop and timeout still checked)
- [x] Chat panel (SPECS 9.2, 9.5) (hidden mode with the fake CLI, both themes: reply, Changes line, Undo, refused Undo, restore message, stderr tail, Stop, markdown, Use /cc locked after the first turn)
- [x] Settings view (SPECS 10) (hidden mode: invalid timeout and email refused with nothing saved, Check resolves the command, Save writes settings.json)

Done when: in the app, `/cc` asks about writing, Gabriel answers in the panel, config.json changes, the Shipping view updates by itself, and Undo restores the previous file.

### Phase 7: Skill update and polish
- [x] Update the `/cc` skill per SPECS 11, after showing Gabriel the diff (approved 2026-12-04: desktop app, Running inside the app, step 3c deadlines, projects.json shape, Start-menu launch; old copy kept in the session scratchpad)
- [x] Empty and error states: no projects, folder missing, invalid projects.json, git missing, Claude CLI missing (hidden mode, throwaway data folder: "No projects yet" in sidebar and Overview; "Folder not found" with docs, git and roadmap saying why; invalid-file banner with editing off; git removed from PATH shows the banner and the rest renders; unresolvable command shows the drawer notice with Send off)
- [x] Performance check against SPECS 12 (hidden mode on the real data folder: Overview first paint 1.33 s cold, 1.23-1.28 s warm against 1.5 s; cold roadmap history 132 ms for Momenta in the app, 200-280 ms for majula, projeto-veiculos and Momenta via the CLI including Node start, against 3 s)
- [x] Final README pass; version `2.0.0` in package.json; tag `v2.0.0` locally (no remote yet, nothing pushed) (fresh hidden profile found the data folder with no setup step)

Done when: a fresh install on this machine, using the existing config.json, needs no step beyond the installer.
