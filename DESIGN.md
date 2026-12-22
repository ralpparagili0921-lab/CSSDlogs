# DESIGN.md — CSSD Digital Logbooks (TCCH)

How this app should look and feel. Tokens come from `css/style.css`; if a value here and the CSS disagree, the CSS wins and this file needs fixing. Rule of thumb for every change: **reuse a token before inventing one, and spend color only on meaning.**

## 1. Visual Theme & Atmosphere

Concept: "the instrument panel". CSSD staff read gauges all day, so the UI uses readouts, mono figures for measurements, a calm clinical palette and decisive status color. It is an **app to work in**, not a page to scroll. People open it many times a shift, under time pressure, often on a phone or a shared desktop in a sterile area.

- Quiet by default: one level of container, light borders, soft shadow, no decoration for its own sake.
- The biggest thing on a screen answers the one question the screen exists for.
- Warm neutral background with the CURE Fern green as the single brand accent.

## 2. Color Palette & Roles

| Token | Value | Role |
|---|---|---|
| `--bg` | `#F2F1ED` | page background |
| `--surface` | `#FFFFFF` | cards, panels, popups |
| `--surface-sunken` | `#ECEBE6` | table headers, KPI tiles, count pills |
| `--ink` | `#6E6D69` | body text |
| `--ink-soft` | `#8D8A84` | labels, hints, secondary text |
| `--line` | `#DEDCD6` | borders, dividers |
| `--brand` / `--green` | `#7F9F49` | primary action, pass, in service |
| `--brand-dark` | `#4A4945` | sidebar and large dark chrome |
| `--amber` | `#F58C35` | pending, warning, worn |
| `--red` | `#C4432E` | fail, down, damaged, destructive |
| `--teal` | `#1B6E78` | water / RO readings only |
| `--plum`, `--honey` | `#9D7295`, `#F4CA14` | navigation accents only |

Rules: status color always carries meaning (pass, pending, fail). Tinted badges use the color at about 12 to 14 percent opacity with the full color as text. Keep body text at 4.5:1 contrast or better against its real background; check gray text on tinted surfaces.

## 3. Typography Rules

- Display and body: **Cera Pro** (CURE brand face), falling back to the system UI stack. Do not swap in another font.
- Figures and codes (counts, serials, INS and SET codes, readings): **IBM Plex Mono**.
- Page title about 1.35rem in popups; section titles 14px bold; table text 13px; labels 12px uppercase with slight tracking; badges 11.5px bold.
- KPI value: mono, 30px on pages, about 1.5rem in popups.
- Never all-caps body text. Reserve uppercase for short labels. Right-align or use mono for numbers so columns line up.

## 4. Component Stylings

- **Card** `.card`: white, 1px `--line` border, `--radius` 18px, `--shadow`. Padding `.card-pad` 20px 22px.
- **KPI tile** `.kpi-card`: uppercase label, large mono value, small sub-line. In popups it is flat (sunken fill, no shadow).
- **Button** `.btn`: neutral outline; `.btn-primary` Fern fill is the single strongest control in a view; `.btn-danger` red text and tinted border; `.btn-sm` for in-row and popup actions. Press feedback: `scale(0.98)`.
- **Badge** `.badge` pill: `pass/good` green, `open/worn` amber, `fail/damaged` red, `neutral` gray.
- **Table** `.table-wrap > table`: header on `--surface-sunken`, cells do not wrap by default and the wrapper scrolls sideways on its own. Long serial numbers in the first column wrap inside popup tables.
- **Popup** `.inv-pop` / `.inv-pop-panel`: one layer over the page (z-index 900), max width 960px, Escape, X and backdrop close it, Back steps through the stack. UI modals sit above at 998.
- **Section title** `.section-title` with a mono `.count` pill.
- **Summary block** `.inv-sum`: KPI tiles directly on the panel, facts and buttons as plain rows beneath. No box around the box.

## 5. Layout Principles

- Sidebar on desktop; on phones it becomes a top bar, never a squeezed sidebar.
- A heading sits closer to its own content than to the block above. Equal gaps everywhere read as no grouping.
- Wide content gets its own scroll region (tables) or wraps (text). It must never stretch the page: check `scrollWidth > clientWidth` at 1440, 768 and 390.
- Flex and grid children that hold text need `min-width: 0`.
- Big tasks (receiving a bundle, a handover) get a page or popup, not a scrolling modal full of columns. Small confirmations may be modals.
- Primary action sits directly under or beside what it submits, with room around it. Destructive actions are separated and confirmed.

## 6. Depth & Elevation

- Flat is the default: border plus the single `--shadow` on cards. One level only.
- Popups: dim backdrop `rgba(16,20,20,0.5)` and a panel shadow. Suggestion panel (`.inv-hist`) floats at z-index 950.
- No glass panels, glows, gradient halos, or border-plus-heavy-shadow on the same box.

## 7. Do's and Don'ts

Do
- Build every state: empty, zero, one, many, loading, error, offline or failed save, and say what to do next.
- Say "1 piece", not "1 pieces". Show "250 of 1000" when a list is capped.
- Use real or realistic data, and compute totals from the rows.
- Cite the policy title and reference (SafeCare SE08, AORN, AAMI ST79, JCI) wherever a screen enforces a rule.
- Keep admin-only and superuser-only actions out of normal staff view. PINs never appear in audit details.

Don't
- Put a card inside a card, a thick colored side stripe on a card, or an icon tile above every heading.
- Use gradient text, neon, emoji in place of icons, or a pulsing dot on a static status.
- Animate things staff do dozens of times a shift (opening a popup row, switching tabs, saving a log).
- Use placeholder-only form labels.
- Add a new color, radius or font without a reason written here.

## 8. Responsive Behavior

- Test at **1440, 768 and 390 px**. No page-level horizontal scroll at any of them.
- Below 640px: KPI grid becomes two columns, popups go full-screen with a smaller padding, tap targets stay at least 36px.
- Tables reflow or scroll inside their own region; the first column (code or serial) stays readable.
- Motion: press feedback 100 to 160 ms, tooltips and small popovers 125 to 200 ms, modals and popups 200 to 300 ms, ease-out. Respect `prefers-reduced-motion`; content must be visible with no animation.

## 9. Agent Prompt Guide

When asked to build or change a screen in this app:
1. Read `css/style.css` and reuse existing classes and tokens. Keep vanilla HTML, CSS and JS and the Supabase calls as they are.
2. State the one question the screen answers, then lay out the data and jobs before styling.
3. Stress it with ugly data: 0, 1 and 1,000 rows; 200-character names; 70-character unbroken serials; emoji; an empty database.
4. Verify in a browser at 1440, 768 and 390 px: screenshots, console, overflow, then click through the old flows.
5. Bump `CACHE_NAME` in `sw.js`, run `node tools/check.js`, and rebuild the full zip. SQL goes in chat as a copyable block, never as a file the user must download.

Quick prompt: *"Follow DESIGN.md. Reuse the tokens, one level of container, no new colors, build every state, and test at 1440/768/390 with worst-case data."*
