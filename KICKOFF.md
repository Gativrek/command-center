# KICKOFF

Instructions for the coding agent (Claude Code) building Command Center v2. Read this first in every session.

---

## 1. Read order

1. `README.md`: what v1 is and why it is built the way it is (report-only, derived from git, `config.json` holds what git can't know).
2. `SPECS.md`: the behavior you are implementing. Sections are referenced as "SPECS 7.2".
3. `ROADMAP.md`: the phase you are on. Phases are done in order.

## 2. Working agreement (spec-driven)

- **The spec is the source of truth.** If you find a gap, a contradiction or a better approach, stop and propose a spec change (a short diff of SPECS.md plus your reasoning) before coding it. A behavior change and its spec change land in the same commit.
- **One phase at a time, in order.** Start each phase by posting a short plan: files you will create or change, the order, the risks. Then implement.
- **Small, reviewable commits** with conventional messages (`feat(gantt): …`, `fix(roadmap): …`, `test(store): …`, `docs(specs): …`).
- **Dependencies:** the ones listed in SPECS 2.3 are approved. Ask before adding anything else: what it does, its size, its license, and the alternative of writing it yourself.
- **Progress lives in ROADMAP.md.** Tick a checkbox in the same commit as the work it describes. Keep the format exactly: `- [x]` items under `### Phase N: Title` headings. The app parses this file (SPECS 7), so breaking the format breaks the app's view of its own project. If an item needs a verification note, append it in parentheses after the item text.
- **Tests** use `node:test` (no test framework dependency). Everything in `lib/` that SPECS describes as logic gets tests; the roadmap parser and history get fixture tests.
- **When unsure, ask** the owner (Gabriel). He is an engineer and prefers direct questions with your recommended answer and its tradeoffs.

## 3. Guardrails (never do these)

- **Never write to git from app code.** The app reads git: no `push`, `commit`, `init`, `checkout`, `fetch` or any other command that changes a repository. (Your own commits to this repository while building it are fine.)
- **Never execute a ship action.** The dashboard shows the command; Gabriel runs it.
- **Never write inside a project folder.** The only files the app writes are `config.json`, `projects.json` (both in the data folder), `settings.json` and the cache (both in the app's user-data folder). Roadmaps and docs are read-only.
- **Never change the shape of existing `config.json` fields.** The `/cc` skill writes them (SPECS 3.2). New optional fields are allowed; renaming, moving or retyping existing ones is not.
- **Never give the renderer Node access.** `contextIsolation` on, `sandbox` on, `nodeIntegration` off; everything goes through the preload bridge (SPECS 2.2).
- **Never put user text on a command line.** Ask Claude prompts go on stdin (SPECS 9.3).
- **Never invent a date.** A missing date renders as missing.

## 4. Environment

- Windows 11, Node 20 or later, git on PATH.
- Claude Code CLI on PATH as `claude` (only needed for Ask Claude, SPECS 9).
- Paths in config are forward-slash Windows paths (`C:/Data/...`). Compare paths with `normPath` from `lib/git.js`, never with `===` on raw strings.
- This folder was not a git repository at kickoff. ROADMAP Phase 0 starts by making it one, before any change.
