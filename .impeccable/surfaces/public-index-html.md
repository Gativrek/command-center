---
version: 1
slug: "public-index-html"
primary_target: "public/index.html"
related_targets: ["public/style.css"]
---

## Scope

The whole Command Center renderer (`public/`): shell and sidebar, Overview, Shipping, project page, Settings, Ask Claude drawer, modals and toasts. Visitor mode: **Operate**.

## Audience and job

Gabriel alone, in long planning sessions at his desk: review what is stalled, read dates and states, edit milestones, read roadmaps and docs, ask Claude. Light and dark both ship; light is primary (daytime desk work), dark follows the system.

## Constraints

CSP is `'self'` only: fonts ship as local files, no CDN, no inline styles. Real states must all render: stalled, needs a decision, quiet, local only, not in git, missing dates, empty projects, git not found. User-chosen references (PRODUCT.md, Brand Commitments) are binding inputs.

## Chosen direction

General Arrangement Drawing, picked by the user on 2026-12-05 from the decision round.

## Unresolved

Exact font files; whether d0xxed-style drifting creatures appear on every view or only Overview; how far the title block extends to Settings.

## Direction contract

THESIS: Every project is a part on drafting film; time is measured, not described. Refuses the card-grid KPI dashboard and its dark neon opposite.

OWN-WORLD: Drafting-film grey-green ground, graphite linework at 1px, dimension blue for measurement, redline red only for stalls and errors, per-project named hues as flat badges. Sheets with a full 1px border, no shadows, no radius above 4px. Geist UI text, Geist Mono for figures, dates and commands only.

STORY: He sees what is finished and not out, how long it has waited, and the exact command to ship it; then plans dates on the timeline and reads proof of work.

FIRST VIEWPORT: Sidebar with a sliding anchor dot on the active view and hued project badges; title row with sheet number and date; Last mile first: each item a saadb-style row carrying a red dimension line from last commit to today labelled "157 days still", with the ship command; timeline and heatmap below; repositories list and proof on the right.

FORM: General Arrangement Drawing, position 1 of my ordered list (pick card). seed:80f4eddf2eff719d. Signature move: dimension lines measure every duration; git history is the project page's revision table in a title block.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
