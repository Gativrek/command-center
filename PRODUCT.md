# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

(A Windows desktop app built on Electron; the interface is plain HTML, CSS and ES modules in `public/`, with no UI framework or bundler.)

## Users

One user: Gabriel, the owner, an engineer. Command Center is a personal tool. The MIT license, `config.example.json` and install docs make the repository presentable; they do not make other people an audience to design for.

He uses it mainly in **planning sessions**: longer sittings spent reviewing what is stalled, editing milestones and deadlines, reading roadmaps and project docs, and asking Claude to update the record.

## Product Purpose

Command Center answers one question: **what have I finished that isn't out yet?** It reads git across his project folders, combines it with what git can't know (`config.json`: what he intends to ship; `projects.json`: projects, deadlines and milestones), and shows:

- **Shipping**: Last mile (finished but unshipped work, longest-stalled first), Proof of work (what a hiring manager or admissions committee can click), and the ladder and research goals those serve.
- **Overview**: next steps per project, a cross-project timeline with a weekly workload strip, a calendar, and a 53-week commit heatmap (All / Public).
- **A page per project**: folder, deadline countdown, git state, notes, roadmap progress, milestone timeline and read-only docs.
- **Ask Claude**: a drawer that runs the local Claude Code CLI (including `/cc`) against `config.json` and `projects.json` only.

Success means all three of these, equally:

1. Finished work actually gets shipped, and Last mile stays short.
2. A visible public track record keeps growing (published repos, papers).
3. Deadlines and milestones across projects are met.

## Positioning

It is derived, not maintained. Stalls, published counts, phase dates and day counters are computed from git every time, so they can't rot. The only hand-kept facts are the ones git cannot know, and the app is honest about its proxies (the counter reads "days still", meaning days since the last commit, not days since the work became ready).

It is report-only by design: it shows the ship command and never runs it.

## Operating Context

- Windows 11, git on PATH; Claude Code CLI on PATH as `claude` for Ask Claude.
- Roots are scanned in two modes: `track` (full rules; undeclared projects ask for a decision) and `watch` (reported, never judged; e.g. a LaTeX folder of mostly unversioned projects).
- The `/cc` skill edits `config.json` and `projects.json` from Claude Code; the app watches both files and reloads on change.
- Keyboard: Ctrl+1 Overview, Ctrl+2 Shipping, Ctrl+K Ask Claude, F5 refresh.
- Light and dark themes, following the system with a manual toggle.

## Capabilities and Constraints

- **Never writes to git** and never runs a ship action. The only files it writes are `config.json`, `projects.json`, `settings.json` and its cache. Project folders, roadmaps and docs are read-only.
- **Never invents a date.** A missing date renders as missing.
- Renderer has no Node access (context isolation, sandbox); everything goes through the preload bridge.
- Content-Security-Policy allows only `'self'` for scripts and styles (and `data:` images): no remote fonts, CDNs or inline styles. Any font must ship as a local file.
- Approved dependencies only (`marked`, `dompurify`, `electron`, `electron-builder`); new ones need approval.
- Spec-driven: `SPECS.md` is the source of truth for behavior; `ROADMAP.md` is parsed by the app, so its format must not change.
- Terminology: *Last mile*, *Proof of work*, *published* (not "public"), *stalled*, *needs a decision*, *Go quiet*, *Local only*, *Not in git*, *track* / *watch* roots, *the ladder*.

## Brand Commitments

- Name: **Command Center**. Voice: direct, plain, engineer-to-engineer; labels say what a number really measures.
- Design references chosen by the owner (2026-12-05) for the visual work on the `design-pass` branch:
  - saadb.me — the "Work" list: icon, name, one-line description, right-aligned date range, status badge. https://www.saadb.me/
  - d0xxed.com — its animation: dithered pixel creatures drifting behind the content. https://d0xxed.com/
  - Linear UI Components (Adrien Griveau) — muted toolbar, status pills, git diff counts, approval badges. https://recent.design/i/e58rcty-linear-ui-components
  - Mechanical Key Switch Anatomy — engineering-drawing spec sheet with monospace labels. https://recent.design/i/2ta73xt-mechanical-key-switch-anatomy
  - Agentic Toast Notifications (Phil Pitus) — developer toasts with mini status-viz icons. https://recent.design/i/jxikl9m-agentic-toast-notifications
  - CSS Anchor Filter Dot (Petr Knoll) — one dot sliding to the active label. https://recent.design/i/qvrzk65-css-anchor-filter-dot
  - Color Badge System (Colm Tuite) — named-hue tinted badges. https://recent.design/i/u6rejp1-color-badge-system
- Personal touches (decided 2026-12-05):
  - The drifting layer is satellites only, crossing often. Character motifs and drifting control/estimation diagrams were tried and dropped: invented stand-ins for characters carry no meaning, and theory diagrams don't read as drifting objects.
  - An artwork corner in the sidebar rotates through images from a folder the owner picks. Only images he owns or has the rights to use; the app ships none of its own.
  - The satellites are GNSS satellites (GPS, Galileo, GLONASS, BeiDou, with PRN labels): his research field overhead.
  - The header's sky follows the local clock (dawn, day, dusk, night with stars).
  - A "since you were last here" line under the Overview title, derived from git since the last launch.
  - A shipped shelf on Shipping: one book per shipped project, thickness by commits relative to the others, full name always readable, colour by main language (GitHub's colours), one of five spine designs at random with no two neighbours alike, dated from the day it left Last mile.
  - His own mark, hand-drawn by him and traced to `assets/mark.svg` / `assets/mark.png`, replaces the generic crosshair. A commonplace line of quotes was offered and declined.

## Evidence on Hand

- Real data lives in the owner's `config.json` and `projects.json` (git-ignored, personal); `config.example.json` is the shareable stand-in.
- `npm run state` prints the full derived state as JSON without Electron, useful for realistic content.
- Roadmap fixtures in `test/fixtures/roadmaps/`.
- App icon: `assets/command-center.svg`, `assets/command-center-small.svg`, `assets/command-center.ico`, `public/icon.svg`.
- No screenshots or visual-regression goldens are committed.

## Product Principles

1. **Answer the one question first.** What is finished and not out yet outranks everything else on screen.
2. **Derived beats declared.** Show what git proves; ask only for what it can't know, and label proxies honestly.
3. **Show, never act.** The app surfaces the command; the owner runs it.
4. **Reward a long sitting.** Planning sessions are the main use, so density, scanability and calm matter more than glanceable novelty.
5. **Missing is shown as missing.** No invented dates, counts or states.
