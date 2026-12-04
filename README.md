# Command Center

A local dashboard that answers one question: **what have I finished that isn't out yet?**

A Windows desktop app (Electron). Runs entirely on your machine: no database, no server, no network unless you use Ask Claude or turn GitHub on. Git is read, never written. Everything git can't know lives in two files: `config.json` (what you intend to ship) and `projects.json` (projects, deadlines and milestones).

## Running it

Installed: open **Command Center** from the Start menu.

From the repository (Node 20+, git on PATH; without git the app still opens, says so, and shows what it can from the two files):

```bash
npm install
npm start           # open the app
npm run state       # print the derived state as JSON and exit (no Electron needed)
npm run state -- --heatmap   # heatmap totals and today's All/Public counts
npm test            # node:test suites
npm run dist        # build the per-user NSIS installer into dist/
```

The installer is unsigned, so Windows SmartScreen asks for confirmation the first time ("More info" → "Run anyway"). It installs per user, with no admin prompt, and adds Start-menu and desktop shortcuts.

### Where the data lives

- `config.json` and `projects.json` live in the **data folder**, by default `C:/Data/Claude/command-center` (this repository), where the `/cc` skill edits it. On first launch the app uses that folder if it has a `config.json`, and otherwise asks you to pick one.
- Both files are personal, so git ignores them. To start from scratch, copy `config.example.json` to `config.json` in your data folder and replace its entries; `projects.json` is created by the app on the first save.
- App preferences (the data folder, the Claude command, window size and the rest of **Settings**) live in `%APPDATA%/Command Center/settings.json`. Caches live in `%APPDATA%/Command Center/cache/` and are safe to delete.
- `npm run state` finds the data folder from `CC_DATA_DIR`, then `settings.json`, then the repository folder.

Dependencies: `electron` and `electron-builder` to run and package; `marked` and `dompurify` to render Markdown in the renderer. There is no UI framework or bundler.

## What it does

- **Overview**: next steps, a timeline, a calendar and a commit heatmap across your projects.
- **Shipping**: what you finished but haven't shipped (below).
- **A page per project**: milestones, roadmap progress, notes and docs.
- **Ask Claude**: run `/cc`, or ask about your projects, without a terminal.

The Shipping view has three panels:

- **Last mile** — work that is finished but not shipped, sorted longest-stalled first. This is the point of the app.
- **Proof of work** — only what a hiring manager or admissions committee can click. Counts published repos across *every* root, declared or merely watched — undercounting is the exact error this panel exists to fix.

  The metric says **"published"**, not "public": offline, the app can see that a remote exists, not that the remote is public. Set `github.enabled` to verify the real number.
- **The ladder & research** — the goals the other two panels serve.

## Roots

The app scans one or more roots, each declaring how it wants to be treated:

```json
"roots": [
  { "path": "C:/Data/Claude",         "label": "Code",             "mode": "track" },
  { "path": "C:/Data/Projects/LaTeX", "label": "LaTeX & teaching", "mode": "watch" }
]
```

- **`track`** — the full rules. Anything here that config doesn't mention prompts you to declare it.
- **`watch`** — reported, never judged. Projects appear with last-touched dates and a git state, but nothing stalls and nothing nags. Promote one by adding it to `repos[]` with its `root`.

Watch mode exists because `C:/Data/Projects/LaTeX` holds 16 projects, 13 of them not in git. Under track rules they'd bury Last Mile on day one, and a panel with fifteen rows is a panel nobody reads.

**Not every project is a git repo.** Roots are scanned for directories, not for `.git`, so unversioned work is visible rather than silently absent.

## How it decides something is stalled

**Intent is declared — or evidenced by a remote.** A *missing* remote is ambiguous: some repos are private on purpose and always will be. A *present* remote is not: you pushed it somewhere. So a repo with a remote is treated as public automatically ("Published · auto"), while a remote-less one asks you to declare it.

**Published means the repo exists on a remote.** Unpushed commits on top are a separate Last Mile item, never a reason to drop the repo from the published count — otherwise a public repo disappears from proof-of-work exactly while you're working on it.

Discovery finds every directory one level under a root, plus git repos nested up to three levels deep. A root that sits inside another root is skipped by its parent.

To override the default, declare the project explicitly:

```json
{ "root": "C:/Data/Claude", "dir": "finance-app", "name": "…", "visibility": "private" }
```

Only `"visibility": "public"` projects are judged against the standard of being public. A public project is stalled when it isn't in git at all, has no remote, or has commits you haven't pushed. A private one is never stalled, no matter how long it sits.

`"Not in git"` is its own state, and it's a precondition rather than a nag: nothing can be public proof-of-work until it's versioned.

Things that aren't repos at all — a store launch blocked on a fee, say — go in `stalls[]` with a `since` date.

## Needs a decision

A project in a `track` root with no remote and no config entry surfaces as **"needs a decision"** — in amber, never counted as stalled. A stall is work you decided to ship and haven't; this is a decision you haven't made.

Each row has two buttons:

- **Go quiet** — "not now." Saved as `"visibility": "quiet"`; listed as *Quiet*.
- **Too small for a remote** — "decided: this lives locally." Saved as `"visibility": "local"`; listed as *Local only*.

Either one can be undone from the toast. Neither is permanent: if you later push the project anywhere, the remote wins and it counts as published.

To make a project **public**, push it — a remote is picked up automatically, no button needed.

These buttons are the only thing the page can write, and the app keeps them narrow: only for projects that are actually waiting on a decision, and undo only removes entries those two buttons created. The page has no Node access; it asks the main process through a small bridge, which validates every request. Writes go to a temp file and are renamed into place, and a write is refused if `config.json` changed since it was read. Nothing the page does touches git.

## About the day counter

The counter reads **days since the last commit**, not days since the work became ready. That's a proxy, and the label says so ("days still", against work that's finished).

The tradeoff was deliberate: a `readySince` field you have to remember to set is a field you'll forget to set, and a counter that silently lies is worse than a proxy that's honest about being one. Days-since-last-commit derives itself from git every time the page loads, so it can never rot.

## Editing

Everything git can't know lives in `config.json`: repo intent, non-repo stalls, the ladder, research, writing. Edit the file and the window refreshes by itself: the app watches `config.json` (and `projects.json`) and reloads when either changes. Git-derived numbers refresh when the window regains focus (at most every 30 s), on F5 or the Refresh button, and after any change the app makes.

## Projects

Projects live in `projects.json`, next to `config.json`. Create one with **+ New project** in the sidebar (a name, and optionally a folder and a deadline), or with **Add** on a suggestion: Overview lists folders in your track roots that have a `ROADMAP.md` or `KICKOFF.md` but no project yet. **Ignore** stops suggesting a folder.

A project's page shows its folder, deadline countdown and git state, a notes box (saved when you click away), and its docs (README, KICKOFF, GOALS, SPECS, ROADMAP, PROGRESS, DECISIONS, CLAUDE) rendered read-only. Images in docs show as `[image: alt]`. **Edit** renames, moves, archives or deletes a project; deleting removes the entry only, never files.

**Timeline** charts the project's milestones by end date: a bar when a milestone has a start and an end, a diamond when it has only an end. Upcoming ones are in the accent colour, overdue ones in red and done ones greyed out. Lines mark today and the deadline. **1M / 3M / 6M** show 30, 91 or 182 days with today a third of the way in, and **All** fits every date; the choice is remembered per project. Anything outside the range shows an arrow at the edge rather than vanishing. Below the chart, tick a milestone to mark it done (dated today), and use **Edit**, **Delete** or the add row for the rest. Clicking a milestone in the chart opens its edit row.

When a project has a roadmap file (`ROADMAP.md` by default, set under **Edit**), its phases sit above the milestones in the timeline and get a **Roadmap** panel: each phase with a checked/total bar, its status, and its checklist when you expand it. Checking items stays in your editor; the app only reads the file. Phase dates come from git: the day each item's tick was committed. Done phases run from their first tick to their last, phases marked `CLOSED YYYY-MM-DD` in the heading sit at that date, and phases still in progress run up to today. A phase ticked after its roadmap left git, or not yet committed, is marked **undated**; a roadmap git never saw shows **no history**. `npm run state -- --roadmap <folder>` prints the same phases and dates without the app. The history is cached in `%APPDATA%/Command Center/cache/roadmap-history.json`, which is safe to delete.

You can edit `projects.json` by hand, or let `/cc` do it, while the app is open: it reloads by itself. If you save a form after the file changed underneath it, the save is refused with "Changed outside the app" and your input stays in the form. If the file is invalid, the app says what's wrong and won't write to it until it's fixed.

## Overview and shortcuts

The sidebar switches between **Overview** (Ctrl+1) and **Shipping** (Ctrl+2, the v1 page), and opens **Ask Claude** (Ctrl+K) and **Settings**. F5 refreshes. Overview, top to bottom:

- **Next steps**: a card per project with its next milestone, its roadmap's next unchecked item and its deadline. Overdue projects come first, then the nearest date, then projects with only roadmap work left, by latest commit. Projects with nothing pending are listed under "Nothing scheduled".
- **Timeline**: milestones from every project on one axis, a lane per project, with deadlines as flags. **1M / 3M / 6M** start two weeks back. Under it, the **workload** strip counts each week's undone milestones and deadlines, and turns red from `workloadWarn` (settings, default 3); hover a week to see what's in it.
- **Calendar**: a month of milestones and deadlines, with ‹ Today › to move. Busy weeks fold extra items into "+N more".
- **Activity**: a commit heatmap for the last 53 weeks across every git repo the app sees, with an **All / Public** toggle; Public counts only repos that Proof of work counts as published. Commits are filtered to your author email: `heatmapAuthorEmails` in settings, otherwise `git config --global user.email`. Heatmap results are cached in `%APPDATA%/Command Center/cache/`, which is safe to delete.

Clicking a milestone anywhere in Overview opens its project with that milestone ready to edit; anything else opens the project. Archived projects stay out of Overview.

## Ask Claude

**Ask Claude** in the sidebar (Ctrl+K) opens a drawer that talks to the Claude Code CLI already on this machine, so `/cc`, or any request about your projects, runs without a terminal. Claude can read and edit only `config.json` and `projects.json`; it has no shell, web or other tools. **Use /cc** starts the conversation with the skill. Enter sends, Shift+Enter adds a line, **Stop** ends a running turn, and **New conversation** starts over.

Tokens are used only when you press Send; each reply shows its cost as an estimate. Before every turn the app keeps a copy of both files. If Claude leaves either one invalid, the copy is put back and the reply says why. Otherwise a **Changes** line lists what changed, and **Undo** puts the copy back, as long as nothing has changed the files since.

## Settings

**Settings** in the sidebar edits the data folder, the Claude command (a name like `claude` or a full path; **Check** shows what it resolves to and its version, which costs nothing), whether new conversations start with `/cc`, the turn timeout, the busy-week threshold and your commit emails. Nothing changes until **Save**, and an invalid value is refused with its reason.

## Network

Offline by default; nothing leaves the machine. Two exceptions, both opt-in: **Ask Claude** sends your message, and on the first message the derived state, to Claude through the Claude Code CLI, only when you press Send. Setting `github.enabled: true` fetches public repo and star counts from the GitHub API (no auth, public data only). If it fails or times out, the page still renders — the footer just says GitHub was unreachable.

## Layout

```
main.js              Electron main: window, app:// scheme, IPC
preload.cjs          the bridge the page sees as window.cc
cli.js               `npm run state`
lib/git.js           git plumbing + project discovery; any failure means
                     "can't tell", never a crash
lib/derive.js        raw git + config → the state the page renders
lib/store.js         atomic JSON writes with conflict detection
lib/settings.js      settings.json and the data folder
lib/decisions.js     the Needs a decision rules
lib/heatmap.js       commit counts per day
lib/watch.js         live refresh on config changes
lib/dates.js         calendar-date helpers
lib/projects.js      projects.json rules: validation, ids, changes, suggestions
lib/docs.js          project docs and the guard on reading them
lib/roadmap.js       roadmap phases and tick dates from git
lib/overview.js      next steps, timeline lanes, workload weeks, calendar
lib/claude.js        Ask Claude: finding the CLI, running a turn, the safety net
config.example.json  the shape of config.json (yours stays untracked)
public/              the page: app.js (shell), views/, components/
                     (components/gantt-model.js is the chart's tested layout math)
assets/              app and installer icons
test/                node:test suites
```

v2 is specified in `SPECS.md` and tracked in `ROADMAP.md`.

For automated checks during development, `CC_HIDDEN=1 npm start` runs the app without showing a window, with its own temporary profile, so it never touches or focuses a copy that is open. Add `CC_DATA_DIR=<folder>` to point it at a throwaway data folder instead of the real one.

## Not yet

**Network debt** — mentors, days since last contact, next ask. Cut for scope, and it's the one worth adding next: it has no derivable data source, so it's pure `config.json` plus a fourth panel that renders it. The seam is the same shape as `stalls[]`.
