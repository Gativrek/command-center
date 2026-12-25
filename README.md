# Command Center

A personal local dashboard designed to control my projects. It was originally born from a reoccurring question: **what have I finished that isn't out yet?**

It's a simple Windows desktop app on Electron, running entirely on my machine. It reads Git to track projects, but never writes on it. Everything git can't know lives in two files: `config.json` (what you intend to ship) and `projects.json` (projects, deadlines and milestones).

## Running it

It is intended to be an installed app, so running it from the Start Menu or its shortcut should be enough.

However, if for some reason you found this and don't want to install it, you can use it from the repository:

```bash
npm install
npm start           # open the app
npm run state       # print the derived state as JSON and exit (no Electron needed)
npm run state -- --heatmap   # heatmap totals and today's All/Public counts
npm test            # node:test suites
npm run dist        # build the per-user NSIS installer into dist/
```

The installer is unsigned, so Windows SmartScreen asks for confirmation the first time. You can trust me, it's nothing malicious. I hope.

### Data

- `config.json` and `projects.json` live in the **data folder**, which is where the repository lives. If you create a skill `\cc` to edit the Command Center, this is also where it should be edites. On first launch the app uses that folder if it has a `config.json`, and otherwise asks you to pick one.
- Both files are personal, so they should be gitignored. To start from scratch, copy `config.example.json` to `config.json` in your data folder and replace its entries; `projects.json` is created by the app on the first save.
- App preferences and cache live in the AppData.
- `npm run state` finds the data folder from `CC_DATA_DIR`, then `settings.json`, then the repository folder.

You're gonna need `electron` and `electron-builder` to run and package, and `marked` and `dompurify` to render Markdown in the renderer.

## Functionalities

- **Overview**: next steps, a timeline, a calendar and a commit heatmap across your projects.
- **Shipping**: what you finished but haven't shipped.
- **A page per project**: milestones, roadmap progress, notes and docs.
- **Ask Claude**: a easy shortcut to Claude, that just calls the Claude CLI right there.

The Shipping view has three panels:

- **Last mile** - work that is finished but not shipped, sorted longest-stalled first. This is the point of the app, and is very customizable.
- **Proof of work** - work that is important for a hiring manager or admissions committe. The metric says **"published"**, not "public", since it's offline, the app can see that a remote exists, not that the remote is public. Set `github.enabled` to verify the real number.
- **The ladder & research** — the goals the other two panels serve. Once again, this is personal to my background, but can be edited to fit your needs.

## Roots

The app scans one or more roots, each declaring how it wants to be treated. These must be the roots to your main git repos, and there are two modes, such as `track` and `watch`, with the latter being the "non-judgy" version, and is recommended for projects that aren't a git repository.

## Decisions

A project in a `track` root with no remote and no config entry surfaces as **"needs a decision"**. It's different from a stall, where a stall is work you decided to ship and haven't; this is a decision you haven't made.

Each row has two buttons:

- **Go quiet** - synonym for "not now." Saved as `"visibility": "quiet"` and listed as *Quiet*.
- **Too small for a remote** - for small local projects. Saved as `"visibility": "local"`; listed as *Local only*.

Either one can be undone from the toast. Neither is permanent: if you later push the project anywhere, the remote wins and it counts as published.

To make a project **public**, it needs a remote, which is picked up automatically, no button needed.

These buttons are the only thing the page can write, and the app keeps them narrow: only for projects that are actually waiting on a decision, and undo only removes entries those two buttons created. The page has no Node access; it asks the main process through a small bridge, which validates every request. Writes go to a temp file and are renamed into place, and a write is refused if `config.json` changed since it was read. Nothing the page does touches git.

## Editing

Everything git can't know lives in `config.json`: repo intent, non-repo stalls, the ladder, research, writing. Edit the file and the window refreshes by itself: the app watches `config.json` (and `projects.json`) and reloads when either changes. Git-derived numbers refresh when the window regains focus (at most every 30 s), on F5 or the Refresh button, and after any change the app makes.

## Projects

Projects live in `projects.json`, next to `config.json`. Create one with **+ New project** in the sidebar, or with **Add** on a suggestion: Overview lists folders in your track roots that have a `ROADMAP.md` or `KICKOFF.md` but no project yet. **Ignore** stops suggesting a folder.

A project's page shows its folder, deadline countdown and git state, a notes box, and its docs (README, KICKOFF, GOALS, SPECS, ROADMAP, PROGRESS, DECISIONS, CLAUDE) rendered read-only.

**Timeline** charts the project's milestones by end date: a bar when a milestone has a start and an end, a diamond when it has only an end. Upcoming ones are in the accent colour, overdue ones in red and done ones greyed out. Lines mark today and the deadline. **1M / 3M / 6M** show 30, 91 or 182 days with today a third of the way in, and **All** fits every date; the choice is remembered per project.

When a project has a roadmap file (`ROADMAP.md` by default, set under **Edit**), its phases sit above the milestones in the timeline and get a **Roadmap** panel: each phase with a checked/total bar, its status, and its checklist when you expand it. Checking items stays in your editor; the app only reads the file.

## Future work

**Network debt** - designed for mentors, days since last contact, next ask, to not pass on as "nagging". Cut for scope, and it's the one worth adding next: it has no derivable data source, so it's pure `config.json` plus a fourth panel that renders it. The seam is the same shape as `stalls[]`.

## License

[MIT](LICENSE) © Gabriel Vieira
