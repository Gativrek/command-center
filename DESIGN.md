# DESIGN: Command Center

The visual system for the Electron renderer (`public/`). Product context is in `PRODUCT.md`; behaviour is in `SPECS.md`. The approved reference is the "Arrangement Drawing" canvas (Operate mode).

## Idea

An engineering arrangement drawing. A film-coloured ground, sheet-coloured panels with graphite edges, ink text, monospace labels in capitals like a drawing's callouts. Blue is the measuring colour: dimension lines, today, links, selection. Everything else is quiet so the few signals (a stall, a decision waiting, something done) read at a glance.

It is an Operate surface: one owner, used daily, scanned more than read. Expression lives in a few precise details (the sky band, the satellites, the dimension lines, the shelf, the title block) and never in the way of data.

## Colour

All colours are tokens in `public/style.css`. Light and dark share names; dark is applied by `:root[data-theme="dark"]` and by `prefers-color-scheme` unless the toggle says light.

| Role | Token | Light | Use |
|---|---|---|---|
| Ground | `--ground` | `#e7ebe9` | Page behind panels |
| Sheet | `--panel` | `#eef1ef` | Panels, dialogs, drawer |
| Sidebar | `--side`, `--side-on` | `#e1e6e3`, `#d5ddd9` | Sidebar and its current item |
| Field | `--field` | `#fbfcfb` | Inputs |
| Graphite | `--rule` | `#262b2f` | Panel edges, section rules, primary button |
| Lines | `--line`, `--line-soft`, `--grid` | | Button borders, row rules, chart grid |
| Control | `--control` | `#7a848b` | Input and text-area borders, 3:1 on every surface |
| Ink | `--ink`, `--ink-mid`, `--ink-dim` | | Text, secondary text, labels |
| Measure | `--accent` (+ `-soft`, `-line`) | `#1f5aa6` | Dimensions, today, links, selection, focus |
| Stall | `--stall` (+ `-soft`, `-line`) | `#a83423` | Stalls, overdue, errors only |
| Hold | `--hold` (+ `-soft`, `-line`) | `#8a5a12` | Waiting on a decision |
| Done | `--ok` (+ `-soft`, `-line`) | `#276b46` | Done, published, added lines |

Project hues: `.hue-0` to `.hue-5` set `--hue`, `--hue-soft`, `--hue-ink`. A project's hue is its stored `hue`, else its position in `projects.json` modulo 6 (`hueClass`); moving a project never changes it; titles without a project use a string hash (`hueFor`). Hues mark identity only (sidebar square, badge, timeline lane); they never carry state.

Languages on the shelf use GitHub's language colours, the one place outside colours appear.

## Type

- Geist (variable, `public/fonts`, OFL) for text; Geist Mono for numbers, paths, hashes, dates and labels.
- Body 14/1.5. Page title 28/1, weight 600, tracking -0.02em.
- Panel headings: 13 px, weight 600, capitals, tracking 0.06em.
- Labels (fact names, table headers, title block): Geist Mono 11 px, capitals, tracking 0.1em, `--ink-dim`.
- Numbers use tabular figures.

## Shape and space

- Panels: 1 px graphite edge, no radius, 16 × 20 padding. The Revisions title block uses a 2 px edge.
- Controls: 4 px radius (`--radius`). Pills are fully round and outlined; quiet pills are dashed, local-only pills dotted.
- Gaps: 24 px between panels and columns, 14 px inside a panel.
- Two-column pages: main column flexible, side column 384 to 400 px, collapsing to one column under 1100 px.

## Components

- **Sidebar**: logo (`public/logo.png`), line icons at 14 px with `currentColor` strokes, project rows with a hue square and days to deadline (drag to reorder; a 2 px measure-colour line marks the drop), the Archived fold with its count, the artwork corner, then Ask Claude and Settings. No shortcut hints.
- **Header**: sky band behind the title (dawn, day, dusk, night; four pixel satellites), title, optional subline and since line, then actions and the git stamp on the right. On a project, a hue badge with the initial and the folder path.
- **Last mile entry**: badge, title, note, blocked pill, day count, then a dimension line (arrowheads at both ends, last commit date to Today) on one shared scale.
- **Facts list**: `dl` grid, mono capital labels on the left, values on the right, soft row rules.
- **Revisions**: title-block table of the last five commits; hash in the measure colour.
- **Ladder**: a staircase of rungs, done, here, next and later.
- **Shelf**: books on a shelf between bookends, five spine designs, legend underneath.
- **Buttons**: primary is ink on graphite; secondary (`.ghost`) is outlined, sentence case. Icon-only buttons (close, theme) have an aria-label.
- **Toast**: bottom right, ink background.
- **Ask Claude drawer**: right side, 400 px. User messages in a measure-tinted bubble; replies as plain text; a changes box per file (`file  keys  +N −N`, Undo on the right) and the cost as "≈ $0.04".
- **Dialogs**: native `<dialog>`, title with a close button, fields with hints underneath, Cancel and the primary action bottom right.

## Icon

The launch icon is the G-orbit mark: a graphite G with a blue satellite on an inclined orbit, on a sheet-coloured tile with a graphite edge. Sources are `assets/command-center.svg` (48 px and up) and `assets/command-center-small.svg` (heavier strokes for 16 to 32 px); `assets/command-center.ico` holds 16 to 256 px. `public/icon.svg` is the small variant.

## Motion

Only the sky moves: satellites drift and bob, a star blinks. Everything else changes without animation. `prefers-reduced-motion` removes all animation and hides the satellites.

## Writing

- Sentence case everywhere except the capitalised mono labels and panel headings, which are set in CSS, not typed in capitals.
- No em dashes and no chains of "·" in interface text. One "·" separator inside a single label is fine ("Published · auto").
- Say what is true and what to do next; no design notes or explanations of the interface in the interface.
- Missing values show as "—" or as words ("None", "Not a git repo"), never as a guess.
