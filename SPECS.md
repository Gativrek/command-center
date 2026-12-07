# SPECS — Command Center v2

Version 0.1, 2026-12-03. Source of truth for v2. v1 behavior not mentioned here is unchanged and is described in `README.md`.

---

## 0. Scope

v2 turns the localhost dashboard into a Windows desktop app and adds project tracking.

**In scope**

- Electron app, installed per user, launched from the Start menu.
- **Overview**: next steps, a timeline of every project's milestones with a weekly workload strip, a month calendar, and a commit heatmap.
- **Shipping**: the v1 page (Last mile, Proof of work, the ladder, research, watched roots, all repos), unchanged.
- **Project views**, one per project Gabriel creates in-app: Gantt, milestones, roadmap progress, rendered docs, notes.
- **In-app editing** of projects and milestones.
- **Ask Claude**: a chat panel that runs the `/cc` skill (or a free-form request) through the Claude Code CLI to edit `config.json` and `projects.json`.

**Not in scope for v2**

Google Calendar or any external calendar. Dependencies between milestones. Editing or ticking roadmap files. Forms for `config.json` sections (those go through Ask Claude or a hand edit). Sync between machines. macOS or Linux builds. Auto-update. Any GitHub write action.

## 1. Principles (carried over from v1)

1. **Derived beats declared.** Anything git can tell, git tells. A field the user must remember to set is a field that rots; v2 adds declared data (milestones, deadlines) only where nothing can derive it.
2. **Report-only toward git.** The app reads repositories; it never changes them.
3. **The config is the human's.** `config.json` keeps its shape so the `/cc` skill and hand edits keep working.
4. **Honest metrics.** Public and private activity are never blended where the number claims to measure visibility.

## 2. Architecture

### 2.1 Layout

```
main.js              Electron main (ESM): window, IPC handlers, file watching
preload.cjs          bridge exposed as window.cc (CommonJS: sandboxed preloads can't be ESM)
cli.js               `npm run state`: prints buildState JSON (replaces server.js --print);
                     `npm run state -- --heatmap` prints heatmap totals and today's All/Public counts instead
lib/                 plain Node ESM, no Electron imports, so cli.js and tests run without Electron
  git.js derive.js   v1, kept
  store.js           versioned atomic JSON IO (3.4)
  settings.js        settings.json and data-folder resolution (3.1)
  decisions.js       v1 decide/undo rules as pure functions (5)
  projects.js        projects.json validation, ids, queries (3.3)
  roadmap.js         roadmap parsing and tick history (7)
  heatmap.js         commit counts per day (8.6)
  overview.js        next steps, timeline lanes, workload (8)
  claude.js          Claude Code runner (9)
public/
  index.html style.css app.js (router, shell)
  views/  overview.js shipping.js project.js settings.js
  components/  gantt.js timeline.js calendar.js heatmap.js chat.js modal.js
assets/              icons (exist)
test/                node:test suites and fixtures
```

`server.js` and `Command Center.cmd` are removed once Electron reaches parity (ROADMAP Phase 0).

### 2.2 Security

- `BrowserWindow` web preferences: `contextIsolation: true`, `sandbox: true`, `nodeIntegration: false`.
- CSP meta tag (and the same policy sent by the scheme handler): `default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: art:`.
- A second privileged scheme, `art://img/<name>`, serves the artwork folder's own images (4.1) and nothing else: the name must be a plain image file name (no folders, no dot files) inside `settings.artworkDir`.
- The renderer is served from a privileged custom scheme, `app://cc/`, registered with `protocol.handle` in main. It serves files under `public/` and an explicit allowlist of vendor files (the browser builds of `marked` and `dompurify` from `node_modules`, at `app://cc/vendor/<name>.js`); every other path is a 404. This keeps `'self'` meaningful and avoids `file://` module and origin quirks.
- Navigation blocked (`will-navigate` prevented, `setWindowOpenHandler` denies). External `https:` links open through `shell.openExternal`; nothing else opens.
- Every IPC handler validates its arguments: types, known project ids, and for file reads, a resolved real path inside the project folder (6.4).
- Single-instance lock: a second launch focuses the existing window.

### 2.3 Dependencies

Approved: `electron` (current stable at scaffold time), `electron-builder`, `marked`, `dompurify`. No UI framework, bundler, chart library or date library: the Gantt, timeline, calendar and heatmap are hand-written SVG or CSS grid.

### 2.4 Packaging

`electron-builder`, Windows NSIS target, per-user install (no admin), Start-menu and desktop shortcuts, icon `assets/command-center.ico`, asar on. Product name "Command Center", appId `io.github.gativrek.commandcenter`.

Scripts: `start` = `electron .`, `dist` = `electron-builder --win nsis`, `state` = `node cli.js`, `test` = `node --test`.

## 3. Data

### 3.1 Where files live

- **`settings.json`** in `app.getPath('userData')` (`%APPDATA%/Command Center/`). App preferences only (section 10), including `dataDir`.
- **`config.json` and `projects.json`** in `dataDir`. Default `dataDir`: `C:/Data/Claude/command-center`, where the `/cc` skill already edits `config.json`.
- First run: if `settings.json` is missing and `config.json` exists in the default folder, use it silently. Otherwise show a setup screen with a folder picker.
- `cli.js` resolves `dataDir` in this order: env `CC_DATA_DIR`, then `settings.json` at the path above, then the folder containing `cli.js`.
- Development only: with `CC_HIDDEN=1` (unpackaged), the app shows no window, uses a temporary userData folder, and takes `dataDir` from `CC_DATA_DIR` when set, so automated checks never touch the real data.

### 3.2 config.json

Shape unchanged from v1. The app writes to it only through the v1 decide/undo actions (section 5) and through Ask Claude (section 9). No new fields in v2.

### 3.3 projects.json

```json
{
  "version": 1,
  "projects": [
    {
      "id": "plans-2027",
      "name": "PLANS 2027 paper",
      "folder": "C:/Data/Masters/plans-2027",
      "deadline": "2027-01-15",
      "roadmap": null,
      "notes": "",
      "archived": false,
      "hue": 0,
      "milestones": [
        { "id": "m-7f3a", "title": "Results section", "start": "2026-12-01", "end": "2026-12-20",
          "done": false, "doneAt": null, "note": "" }
      ]
    }
  ],
  "ignoredFolders": []
}
```

Rules:

- `id`: `[a-z0-9-]+`, unique, generated from `name` at creation (suffix `-2`, `-3` on collision), never changed afterwards.
- `folder`: optional. Projects without a folder (a paper kept elsewhere) are valid. Stored as an absolute path with forward slashes; compared with `normPath`.
- `deadline`: optional `YYYY-MM-DD`.
- `roadmap`: path relative to `folder`, or `null`. Set to `"ROADMAP.md"` at creation when that file exists at the folder root.
- `milestones[]`: `title` and `end` required; `start` optional (a milestone with only `end` is a single-date milestone); `start <= end`. Ticking sets `done: true` and `doneAt` to today; unticking clears both. Milestone `id` is `m-` plus 4 random hex characters, unique within the project.
- Array order of `projects` is the sidebar order. The user changes it by dragging a project in the sidebar, by Alt+Up / Alt+Down on a focused one, or with Position in Edit project (6.7); main writes it with `moveProject(id, beforeId)`.
- `hue`: optional whole number 0 to 5, the project's colour (section 4). A new project gets the least-used hue. A project without one shows the hue of its position, modulo 6; the first move writes every project's current hue in, so reordering never recolours anything.
- All dates are local calendar dates, `YYYY-MM-DD`, with no time and no timezone conversion. "Today" is the local date.
- `ignoredFolders`: normalized paths declined in the suggestions banner (6.9).
- Fields the app does not know, at any level, are kept unchanged on every save.
- Validation is lenient where hand edits happen: `done` and `doneAt` are checked for type (boolean; date or null) but not against each other, so `done: true` with `doneAt: null` is valid.

A missing `projects.json` is treated as `{ "version": 1, "projects": [], "ignoredFolders": [] }` and created on the first save. An invalid file (bad JSON or failing these rules) shows an error banner naming the problem, and project editing is disabled until it is fixed. The app never overwrites an invalid file.

### 3.4 Writes and conflicts

`lib/store.js` owns all JSON file IO.

- `read(path)` returns `{ data, version }`; `version` is the SHA-1 of the file bytes.
- `write(path, data, baseVersion)` re-reads the file. If its version differs from `baseVersion`, it throws `ConflictError` and writes nothing. Otherwise it writes to `path.tmp` and renames over the original (as v1 does).
- Output is pretty-printed with 2 spaces and a trailing newline, as v1, so diffs stay readable for the skill and for git.

Every change to `projects.json` the renderer asks for carries the `version` it last read, and main passes it to `store.write` as `baseVersion`. (Decide and undo on `config.json` re-check their own preconditions against the file instead, section 5.) On `ConflictError` the renderer reloads the data, keeps the user's unsaved input in the form, and shows: "Changed outside the app. Your edit wasn't saved; review and save again."

### 3.5 Live refresh

- Watch `dataDir` with `fs.watch`, filtered to `config.json` and `projects.json`, debounced 250 ms. On change, main sends `cc:changed` and the renderer re-fetches.
- Derived state (git, roadmaps) refreshes on window focus (at most once per 30 s), on F5, and after any app write.

### 3.6 Cache

`userData/cache/roadmap-history.json`, keyed by `folder::roadmapPath::HEAD sha` (7.2). It holds the tick events read from git; matching them to the current file's items runs on every read, so uncommitted edits and roadmaps git ignores need no extra key. Heatmap results in `userData/cache/heatmap.json`, per repo, keyed by HEAD sha; they hold counts per day and author email, so changing the author filter needs no git call (8.6). `userData/cache/shelf-history.json` holds ship dates for the shelf (5.6): the titles last seen in Last mile, and the day each one first appeared as shipped. Git can't say when something shipped, so this is the one cache entry that records an observation; deleting it loses those dates, never data in `config.json` or `projects.json`. The other caches can be deleted at any time without losing anything.

### 3.7 git not found

At startup main runs `git --version` once. If it fails, every view still renders from `config.json` and `projects.json`, and a banner under the title bar says: "git not found. Repo states, the activity heatmap and roadmap dates are unavailable until git is installed and on PATH." Nothing else changes: each git call already treats a failure as "can't tell".

## 4. Navigation

Left sidebar:

- **Overview** (default, `#/overview`)
- **Shipping** (`#/shipping`)
- divider, then **projects** (non-archived, in `projects.json` order, `#/p/<id>`; `#/p/<id>/m/<milestoneId>` opens the project with that milestone's edit row open), each with a status dot: red if anything is overdue, amber if a milestone or the deadline falls within 7 days, neutral otherwise. Main computes the dot (in `lib/projects.js`) and sends it with the projects; the renderer does not repeat the rule
- **Archived**, a fold under the projects with their count, listing archived projects. Hidden when there are none; closed by default, and it stays open or closed as the user left it
- **+ New project**
- at the bottom: **Ask Claude** (opens the panel, section 9) and **Settings** (`#/settings`)

Each project in the sidebar shows a small square in its hue (3.3) and the days to its deadline. Active projects can be dragged into a new order; a line in the measure colour shows where it will land. Overview, Shipping, Ask Claude and Settings carry 14 px line icons.

Shortcuts: Ctrl+1 Overview, Ctrl+2 Shipping, Ctrl+K Ask Claude, F5 refresh. They are not printed in the sidebar.

An entry or shortcut appears only once the phase that makes it work has landed (ROADMAP); there are no disabled placeholders.

With no active projects, the sidebar's project list shows "No projects yet", and Overview replaces Next steps, Timeline and Calendar with one panel: "No projects yet. Create one with + New project, or add a suggested folder above." Suggestions and Activity still show, since they don't depend on projects.

Visual style: see `DESIGN.md` (light and dark themes, the theme toggle).

### 4.1 Artwork corner

Above Ask Claude, a frame shows one image from a folder the owner picks in Settings (`artworkDir`). Main lists the folder's own image files (png, jpg, jpeg, webp, gif, avif; no subfolders) and serves them through `art://` (2.2). The page shuffles them once, shows a new one every `artworkMinutes` (default 10) with no repeat until all have shown, and clicking shows the next one. Right-click opens the folder. With no folder, a missing folder or no images, the frame shows a placeholder and one line ("Pick a folder in Settings", "Artwork folder not found", "No images in the artwork folder"); clicking it opens Settings. The app ships no images of its own.

### 4.2 Sky band

Behind the page title, a band follows the local clock: dawn, day, dusk and night (with stars), checked every minute. Four pixel-art navigation satellites (GPS, Galileo, GLONASS, BeiDou) drift across it. It is decoration only: it never covers data, has no pointer events, and is hidden under reduced motion. Settings has "Move the satellites in the header" (on by default, `skyMotion`); off pauses them in place.

## 5. Shipping view

The v1 page, moved to its own route. Port the v1 render functions from `public/app.js` into `views/shipping.js` without changing what they show. The v1 HTTP endpoints become IPC calls with the same validation, minus the Origin check (there is no HTTP server anymore):

- `state.get()` → `buildState(config)`
- `decide({ root, dir, decision })` and `undo({ root, dir })`: same rules as v1 `handleDecide` / `handleUndo`, written through `store.write` (3.4).

Top to bottom: Last mile, the decide strip, undeclared repos, the shelf, then proof of work beside the ladder, research and watched repos, then the all-repos table.

### 5.1 Last mile

Each stalled item: a hue badge with its initial, title, note, a "Blocked: X" pill when it has a blocker, and the days since its last commit. Under it a dimension line runs from the last commit date to Today, every line on one scale (the longest stall is the full width), then the next step or the command to run. With nothing stalled: "All clear. Nothing finished is sitting unshipped."

### 5.2 Decide strip

Three cells: repos waiting for a decision, quiet repos and local-only repos, each with a count and an expandable list.

### 5.3 Proof of work

Published repos, papers published, accepted but not yet published, the commit line, listings and the NDA note.

### 5.4 Ladder

The ladder as a staircase: each rung a step higher than the one before, marked done, here, next or later.

### 5.5 Research and watched repos

Research items as rows. Watched repos as a summary table, the rest behind a disclosure.

### 5.6 Shipped shelf

One book per published project (`proof.shelf` from `buildState`). Thickness is commits relative to the other books; colour is the main language (GitHub's language colours), estimated from the count of tracked files per extension (`git ls-files`). Each book gets one of five spine designs, never the same as its neighbour, seeded by the shelf's titles so a refresh doesn't reshuffle. Books are grouped by language (largest group first), then by commits. A legend lists the languages. The line under the shelf gives the latest ship date from `shelf-history.json` (3.6), or "No ship dates recorded yet." Dates are recorded only when the app sees a Last mile title turn shipped; none are guessed.

## 6. Project view

### 6.1 Header

The page header shows the project's hue badge, name and folder path, with **Open folder** (`shell.openPath`), **Archive** / **Unarchive** (a toast offers Undo) and **Edit** (6.7).

The right column starts with **Repository**, a list of facts: branch, status (uncommitted changes, commits ahead), remote (a link when it is a GitHub remote), commits, last commit, and deadline with a countdown ("in 23 days", "today", "overdue by 4 days"). A missing folder or a project without git says so in the list.

Under it, **Revisions**: the last five commits (`git log -5`, short hash, date, subject), framed like a drawing's title block. Hidden when the folder is not a git repo.

### 6.2 Gantt

`components/gantt.js`, SVG. Its layout math (range, date to x, row order, states) lives in `components/gantt-model.js`, which has no DOM access and is tested with `node --test` like `lib/`.

- Rows: roadmap phases (section 7) in file order, then milestones sorted by `end`.
- Milestone with `start` and `end`: a bar. With only `end`: a diamond.
- States: done (muted), overdue (undone and `end` before today: warning colour), upcoming or in progress (accent).
- Roadmap phase: done phases span first tick to last tick; a phase closed by a `CLOSED` marker without ticks is a diamond at its closed date; active phases span first tick to today with an open right edge; pending phases show the label only, greyed; when the roadmap has no history (7.2) phases show the label and a small "no history" tag; a done or active phase whose checked items have no tick dates (ticked after the file left git, or not yet committed) shows the label and a small "undated" tag. Dates are never guessed.
- A vertical line for today and a labelled one for the deadline.
- Range presets: 1M, 3M, 6M, All. 1M, 3M and 6M span 30, 91 and 182 days with today at one third of the width; All runs from the earliest date shown (milestone dates, the deadline, today) to the latest, with 7 days of margin on each side. Default 3M. The chosen preset is remembered per project (renderer local storage). Week grid lines, month labels.
- Nothing silently disappears at the edges: a deadline outside the range gets an edge marker with its date; a bar that runs past an edge is clipped with an arrow; a milestone entirely outside the range keeps its row label and shows an edge arrow.
- Hover shows title, dates and (for phases) checked/total. Clicking a milestone opens its edit row.

### 6.3 Milestones

A list under the Gantt, sorted by `end`: inline add (title, optional start, end), edit, delete (with confirmation), tick and untick. Each action is one `store.write`.

### 6.4 Docs

- Detected at the folder root, case-insensitive, shown in this order when present: `README.md`, `KICKOFF.md`, `GOALS.md`, `SPECS.md`, `ROADMAP.md`, `PROGRESS.md`, `DECISIONS.md`, `CLAUDE.md`.
- Shown as sub-tabs, rendered with `marked` and sanitized with `DOMPurify`. Read-only. **Open in editor** calls `shell.openPath` on the file.
- Links: a relative link to another `.md` inside the folder opens in the viewer; `https:` opens externally; anything else is inert.
- Files over 2 MB are not rendered; the tab offers Open in editor instead.
- Images are not loaded (CSP allows only the app's own images): each `<img>` is replaced by its alt text as `[image: alt]`.
- IPC `docs.read(projectId, relPath)`: main resolves `relPath` against the project folder, takes the real path, and rejects it unless it is inside the folder's real path and ends in `.md`.

### 6.5 Roadmap progress

When the project has a roadmap: a list of phases with a checked/total bar and status, each expandable into its read-only checklist. Groups (7.1) are subheadings.

### 6.6 Notes

A plain textarea, saved on blur.

### 6.7 Edit project

Name, folder (folder picker, or clear), deadline (or clear), roadmap file (dropdown of `.md` files at the folder root, plus None), **Position** ("2 of 5", the sidebar order among active projects; shown for an active project when there are two or more), **Archive** / **Unarchive**, **Delete** (confirmation; removes the entry only, never files). `id` is not editable.

### 6.8 New project

A modal: name (required), folder (optional, folder picker), deadline (optional). Under the name, the id it will get (the same slug rule as main, 3.3), fixed once created. Creates the entry (3.3) and opens the project view.

### 6.9 Suggestions

At the top of Overview: "N folders have a roadmap but no project." Candidates are top-level project folders (directly under the root; nested repos are not candidates) found by v1 discovery in **track** roots that contain `ROADMAP.md` or `KICKOFF.md`, minus folders already used by a project and minus `ignoredFolders`. Show at most 5, each with **Add** (opens 6.8 prefilled) and **Ignore** (adds to `ignoredFolders`).

## 7. Roadmap parsing — `lib/roadmap.js`

### 7.1 Parse

`parse(text)` returns phases. Line-based; lines inside fenced code blocks are ignored.

- Heading: `^(#{1,6})\s+(.*)$`.
- Checkbox item: `^\s*[-*+]\s+\[([ xX])\]\s+(.*)$`. Every checkbox, at any indent, is an item. It belongs to the nearest heading above it.
- A heading is a **phase** if at least one item belongs to it, or if its text contains a closed marker: `\b(?:CLOSED|DONE)\s+(\d{4}-\d{2}-\d{2})\b` (case-insensitive).
- A phase's **group** is the nearest heading above it with a lower level that is not itself a phase (for example `## v1.0: "Plays my library"` above `### Phase 0: Scaffold`). A level-1 heading is the document title and is never a group.
- Phase object: `{ key, title, group, items: [{ text, checked, line }], closedAt }`. `title` is the heading text without the closed marker and trailing dashes or spaces. `key` is `title` lower-cased with whitespace collapsed.
- Status: `done` if `closedAt` is set or every item is checked (at least one item); `active` if some are checked; `pending` otherwise.

The three roadmap styles in use at kickoff, which the fixtures must cover:

| Project | Style | Expected |
|---|---|---|
| majula | `## Phase N — Title — CLOSED YYYY-MM-DD`, plain bullets, no checkboxes | Phases 0–7 with `closedAt`, no items, all done, no group; "Standing work" and "Gate register" are not phases |
| momenta-excitantia-et-aura | `## v1.0` group, `### Phase N: Title`, checkboxes | Phases 0–9 under group v1.0; Phases 2 and 4 active, the rest done; "Post-v1" (no checkboxes) is not a phase |
| projeto-veiculos | `## Phase N — Title`, checkboxes | Phases 0–8, all done, no group; "Optional extensions" is not a phase |

Ephemeris keeps its roadmap in `GOALS.md` and progress in `PROGRESS.md` tables. That format is not parsed; Ephemeris gets manual milestones.

### 7.2 Tick history from git

One git call per project:

```
git -C <folder> log --follow --no-color --unified=0 -p --format=%x1e%H%x1f%as -- <roadmap>
```

Reverse the commits in JS (do not combine `--follow` with `--reverse`). Use the author date.

For each commit, take the removed and added lines that are checkbox items. Compare texts after normalizing (trim, collapse whitespace, lower-case). Similarity is the length of the common prefix divided by the length of the shorter text. Two lines **match** if their normalized texts are equal or their similarity is at least 0.6. Claude Code often appends a verification note when it ticks an item, so ticks routinely change the text.

- Removed `[ ]` matched to an added `[x]`: a **tick** on that date.
- An added `[x]` with no match: an item added already done; counts as a tick on that date.
- Removed `[x]` matched to an added `[ ]`: an **untick**.
- Removed `[x]` matched to an added `[x]`: a text edit; the item keeps its tick date.

Each current checked item gets the date of its latest tick, found by matching its text against the history (exact match first, then similarity of at least 0.6); otherwise it has no date.

Phase dates: `start` is the earliest item tick date; `end` is the latest item tick date when the phase is done, or `closedAt` for closed-marker phases.

A roadmap that has since left git (deleted from the repo, now ignored) still has the history of its past commits: `git log` on the path returns them. A commit that only removes lines changes no tick. If the folder is not a repo, git has never seen the file, or git fails, history is `null`; parsing still works and the Gantt shows "no history".

Cache as in 3.6.

## 8. Overview

Suggestions (6.9) on top, then two columns. Left: Last mile (5.1), timeline with workload strip, activity heatmap, calendar. Right: next steps, recent repositories, proof of work.

### 8.1 Data

`lib/overview.js` builds everything from `projects.json`, parsed roadmaps and today's date. Archived projects are excluded everywhere in Overview.

Three panels come from `buildState` instead and fill in after the first git read: Last mile (as on Shipping), recent repositories (the seven with the most recent commits, each with its state and days since its last commit, and a link to the full table on Shipping) and the proof-of-work card.

### 8.2 Next steps

One card per project, sorted: overdue projects first (an undone milestone `end` or the deadline before today), longest overdue first; then by the nearest upcoming date (earliest undone milestone `end`, or the deadline), nearest first; then projects with no date but an unchecked roadmap item, by most recent commit in the folder. A project has nothing pending when it has no undone milestone, no deadline and no unchecked roadmap item. A past deadline counts as overdue, as in the sidebar dot (3.3); clearing the deadline or archiving the project quiets it.

A card shows: the project name; the next milestone (earliest `end` among undone) with due text; the roadmap's next item (the first unchecked item in the first phase that is not done, with the phase title and checked/total); the deadline countdown. Clicking opens the project. Projects with nothing pending collapse into a "Nothing scheduled" line at the bottom.

### 8.3 Timeline

Milestones from every project as bars on one time axis: undone milestones, plus done ones whose `end` falls within the last 14 days. One lane per project, labelled with the project name, with sub-lanes when bars overlap; packing is by calendar days, and an end-only milestone (a diamond) takes its one day. Items use the project Gantt's state colours (6.2). A bar shows its title inside when it fits; otherwise, as for diamonds, the title is on hover. Deadlines are markers; today is a line. Clicking a milestone opens its project with its edit row open (4); clicking a deadline opens the project. Presets 1M, 3M, 6M span 30, 91 and 182 days, each starting 14 days before today; default 3M; the choice is remembered (renderer local storage). Roadmap phases do not appear here: they have no planned dates.

### 8.4 Workload strip

Under the timeline, aligned with it, one cell per ISO week (Monday–Sunday). The cell's count is the number of undone milestones whose span intersects the week (a milestone with only `end` counts in its `end` week) plus deadlines falling in that week. Weeks cut by the range edges are drawn partial but count the whole week. Colour scale: 0, 1, 2 (also used from 2 up to `workloadWarn` − 1), and from `workloadWarn` (settings, default 3) a warning colour. Hover lists the items counted.

### 8.5 Calendar

A month grid, weeks starting Monday. Milestones with a span are drawn as bars across their days, split at week ends; single-date milestones and deadlines are chips. Labels read "Project · Milestone" ("Project · Deadline"). At most 3 rows of items per week; the rest go into a "+N more" chip on each day they cover, listing them on hover. Previous, next and today buttons. Clicking an item opens its project; a milestone opens with its edit row open (4). Project data only.

### 8.6 Commit heatmap

- 53 weeks of days, columns are weeks and rows Monday to Sunday (GitHub layout).
- Repositories: every git repo in `buildState` (declared, inferred, undeclared and watched), plus project folders outside every root, de-duplicated by `normPath`.
- Per repo: `git -C <repo> log --no-merges --since=<first day of the grid> --format=%as%x09%ae` (HEAD only). The grid's first day is the Monday 52 weeks before the current week's Monday.
- HEAD sha comes from the `# branch.oid` line of the `git status --porcelain=v2 --branch` call v1 already makes, exposed as `git.head` in `readProject` (null for a repo with no commits). No extra spawn.
- Author filter: `settings.heatmapAuthorEmails` if set, otherwise `git config --global user.email`, otherwise no filter.
- Toggle **All / Public**. Public counts only repos that v1's proof-of-work counts as published (`isPublished` and not `visibility: "private"`).
- Totals above the grid: commits in range, current streak (consecutive days up to today or yesterday), busiest day. Tooltip per day: date and count.
- Cached per repo (3.6); repos are read with v1's concurrency limit.

### 8.7 Since you were last here

One line under the Overview title, for example "Since yesterday: 14 commits in 3 repos. Command Center ticked 2 roadmap items." Main keeps `lastSeen` in `settings.json`: at start it reads the previous value, then writes the current time. The line counts commits since then (`git rev-list --count --since`) across the repos in `buildState`, and roadmap ticks dated after that day. "Since" reads "this morning", "earlier today", "yesterday", a weekday within the week, or a date. Nothing changed, or no previous visit: no line. It goes away once you leave Overview.

## 9. Ask Claude — `lib/claude.js` and `components/chat.js`

### 9.1 Purpose

Run the `/cc` skill, or a free-form request, from inside the app, so edits to `config.json` and `projects.json` happen without a terminal. Multi-turn, because the skill asks questions.

### 9.2 Panel

A drawer on the right (Ctrl+K). Shows the conversation (Gabriel's messages, and Claude's replies rendered with `marked` + `DOMPurify`), an input box, **Send**, **Stop**, **New conversation**, and after each turn a **Changes** line with **Undo** (9.4). A **Use /cc** toggle, on by default.

### 9.3 Running a turn

- Command: `settings.claude.command` (default `claude`). On Windows, resolve it with `where` and take the first result ending in `.exe` or `.cmd` (`where` also lists extensionless shell scripts, which Windows cannot run). A `.exe` is spawned with `shell: false`. An npm `.cmd` shim (as Claude Code installs, `node_modules/@anthropic-ai/claude-code/bin/claude.exe` beside it) is resolved to that `claude.exe`, also spawned with `shell: false`. Only an unrecognised `.cmd` is spawned with `shell: true`, where every argument is an app-controlled string with paths quoted. In every case the user's text never appears in the arguments.
- Working directory: `dataDir`.
- Arguments:
  - `-p --output-format json`
  - `--tools Read,Edit` (the built-in tools that exist at all) and `--permission-mode dontAsk` (anything not allowed below is denied, whatever the user's settings default to)
  - `--allowedTools "Read,Edit(./config.json),Edit(./projects.json)"` (paths relative to the working directory)
  - `--append-system-prompt "<in-app prompt>"` (below)
  - `--session-id <uuid>` on the first turn, an id the app picks, so a turn ended by Stop or the timeout can still be resumed; `--resume <uuid>` with the same id on every turn after that (the JSON's `session_id` echoes it)
- **Prompt on stdin.** First turn: `"/cc "` + the user's text when Use /cc is on, otherwise the text alone; then a blank line and the current state as `<state>{buildState JSON}</state>`. Later turns: the user's text only.
- In-app prompt text:

  > You are running inside the Command Center desktop app, not a terminal. The derived state is attached to the first message as JSON; do not run commands to get it. AskUserQuestion is not available: ask your questions as plain text and end your turn; the answer arrives as the next message. Do not launch or restart the app; it reloads by itself when config.json or projects.json changes. Edit only config.json and projects.json.

  followed by "They are `<dataDir>/config.json` and `<dataDir>/projects.json`." With only Read and Edit, Claude has no way to search for the files, and without their paths it asks for them (seen with Claude Code 2.1.239).

- With `--tools Read,Edit` and `--permission-mode dontAsk`, Bash, web and every other tool are unavailable, and Edit works only on the two files. Flag names checked against Claude Code 2.1.239 (ROADMAP Phase 6).

### 9.4 Safety net

- Before spawning, snapshot the bytes of both files.
- After the process exits, re-read both. This includes a turn ended by Stop or the timeout, which may have edited a file before it was killed. If either is invalid JSON, or `projects.json` fails 3.3, restore both snapshots and show: "Claude's edit was invalid and was undone: <reason>."
- If they are valid and changed, show a Changes line: which file, which top-level keys changed, lines added and removed. **Undo** restores the snapshots only if both files still equal their post-turn bytes; otherwise it refuses with "Changed since; undo by hand or ask Claude".
- Successful changes trigger the normal refresh (3.5).

### 9.5 Output

Show `result` from the JSON output as Claude's reply. Show `total_cost_usd` in small text labelled as an estimate. On a non-zero exit or `is_error`, show the result text, or the last 20 lines of stderr.

### 9.6 Limits

- One conversation at a time, held in main: its `session_id` lasts until **New conversation** or until the app restarts (the old session stays in Claude Code's history). **Use /cc** applies to the first message of a conversation.
- One run at a time; the input is locked while a turn runs. The rest of the app stays usable (3.4 handles conflicts).
- Timeout `settings.claude.timeoutSec` (default 300). **Stop** and timeouts kill the process tree (`taskkill /pid <pid> /T /F` on Windows). The conversation can continue afterwards with `--resume`.
- If the command can't be resolved, the panel shows "Claude Code CLI not found" with a link to Settings, and Send is disabled.

## 10. Settings view

Stored in `settings.json`:

| Key | Default | Purpose |
|---|---|---|
| `dataDir` | `C:/Data/Claude/command-center` | Where `config.json` and `projects.json` live (3.1) |
| `claude.command` | `claude` | CLI command or full path (9.3) |
| `claude.useCc` | `true` | Default of the Use /cc toggle |
| `claude.timeoutSec` | `300` | Turn timeout (9.6) |
| `workloadWarn` | `3` | Workload warning threshold (8.4) |
| `heatmapAuthorEmails` | `[]` | Heatmap author filter (8.6) |
| `artworkDir` | none | Folder for the artwork corner (4.1) |
| `artworkMinutes` | `10` | Minutes between artwork images, 1 to 60 (4.1) |
| `lastSeen` | none | When the app was last opened; written by main (8.7) |
| `windowBounds` | none | Remembered window size and position |

The Settings view (`#/settings`, from the sidebar's bottom entries) edits all of these except `lastSeen` and `windowBounds`. The data folder is chosen with the folder picker; changing it re-points the watcher and reloads everything. The Claude command has a **Check** button that shows the resolved path and `claude --version` (no API call). Author emails are one per line. Changes save on **Save**; an invalid value shows its error and nothing is saved.

## 11. `/cc` skill update

Applied in ROADMAP Phase 7 to Gabriel's `/cc` skill (`~/.claude/skills/cc/SKILL.md`). Show him the diff before writing it.

- Replace the "zero-dependency Node app: `npm start` → localhost" description with the desktop app.
- Step 1 stays `npm run state` (now `cli.js`) for terminal runs. Add a "Running inside the app" section: state arrives attached, AskUserQuestion is unavailable so questions are plain text, no commands, no launching.
- Step 4: the file is `<dataDir>/config.json` (default unchanged). Add the `projects.json` shape.
- New step 3c, **deadlines**: every run, list milestones that are overdue or due within 14 days, ask which are done or should move, and write the answers to `projects.json`. Never invent a date.
- Step 5 (launch): replace `preview_start` and the `launch.json` note with "open Command Center from the Start menu; in development, `npm start`".
- "Context worth carrying": drop the stale `launch.json` warning, and say that **Ask Claude** in the app runs this skill (9).

## 12. Testing and performance

`node --test` suites:

- roadmap parse against the three fixtures (7.1)
- tick history on synthetic repos built in a temp folder by the test helper, with commits dated through `GIT_AUTHOR_DATE` and `GIT_COMMITTER_DATE`; cases: plain tick, tick with appended note, untick, item added already done, several ticks in one commit, file renamed
- `projects.json` validation and id generation
- store conflict detection
- next-step ordering, workload counts (week boundaries, end-only milestones), timeline lane packing
- heatmap aggregation, author filter and public filter
- the docs path guard (`..`, absolute paths, symlinks, non-`.md`)
- the Claude runner against a fake `claude` script (a Node script that reads stdin, edits or corrupts the files, and prints a JSON result): valid edit, invalid edit restored, undo, undo refused after a later change, timeout

Performance, with the roots configured at kickoff (around 40 projects): Overview first paint within 1.5 s with a warm cache; cold roadmap history within 3 s.

How it's measured: hidden mode (`CC_HIDDEN=1`) against the real data folder, read-only (nothing is clicked), with the hidden profile's cache deleted first. The first launch is the cold run and a second launch the warm one. First paint is the time from page load until the Next steps cards and the timeline are drawn. Cold roadmap history is the slowest `roadmap.get` for any project on the cold run.

## 13. Defaults chosen by the spec author

Gabriel may override any of these; the agent must not change them without asking.

- NSIS installer rather than a portable .exe (a portable build unpacks on every launch and has no Start-menu entry).
- A sidebar rather than a tab strip (it scales to many projects).
- Heatmap counts HEAD only, not all branches.
- `workloadWarn` is 3.
- `config.json` and `projects.json` stay in the repository folder but are not tracked by git (`.gitignore`): they are personal and change constantly. `config.example.json` shows the shape. Changed by Gabriel on 2026-12-04; the one committed version of `config.json` was also removed from the history before the repository had a remote.
