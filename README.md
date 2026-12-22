# CSSD Digital Logbooks — v2
### Tebow CURE Children's Hospital — RO Water Quality · Equipment Downtime · Cleaning Brush

## 1. Create your database (Supabase — free)

1. [supabase.com](https://supabase.com) → **New Project**.
2. **SQL Editor → New query** → paste all of `sql/schema.sql` → **Run**.
   - This seeds your actual team (Ralp, DX, Anthony, Joshua, Josh) with starter PINs — see the bottom of that file.
   - **Already ran the old (v1) schema?** Run `sql/reset_and_upgrade.sql` first, then `sql/schema.sql`. (Only do this if you have no real data yet — see the warning comment at the top of that file.)
3. **Project Settings → API** → copy the **Project URL** and **anon public** key.

## 2. Connect the app

Open `js/config.js`, paste in your URL and anon key, save. That's the only file you edit.

## 3. Deploy to GitHub Pages

Upload `index.html`, `css/`, and `js/` to a public GitHub repo → **Settings → Pages** → Source: `main` / root. Your app is live at `https://your-username.github.io/your-repo/`.

## 4. First login

Every account starts on the shared default PIN **`0000`**. Log in as **Ralp** or **DX** (superuser) — after entering `0000`, the app will offer to let you set a personal PIN and two security questions right there. Do that immediately; everyone should personalize their PIN on first use rather than staying on the default.

Then, in **Manage Staff & Settings**:
- Review the **RO thresholds** — conductivity and TDS have starter defaults, but **microbial count is intentionally left blank**. Confirm the correct limit against your RO system's validated spec sheet or ANSI/AAMI ST108:2023 before setting it; don't use a guessed number.
- Add your actual machines (autoclaves + the RO system) with their scheduled operating hours/day.
- Set **logbook assignments** — who gets flagged if RO, brush, or equipment logs are missed.

## Roles

| Role | Logbooks | Dashboard & Reports | Manage Staff & Settings |
|---|---|---|---|
| **Superuser** (Ralp, DX) | ✓ | ✓ | ✓ |
| **Admin** (Anthony) | ✓ | ✓ | — |
| **User** (Joshua, Josh) | ✓ | — | — |

## Account creation & PIN recovery

Both happen from the **login screen**, not inside the app:
- **Create a new account** — requires a superuser to authorize with their own PIN, then just needs the new person's name, job title, and role. The account starts on the default PIN (`0000`) — the person sets their own PIN and two security questions the first time they log in with it.
- **Forgot your PIN?** — appears once you've picked your name, for anyone who has already personalized their PIN. Answer both of your security questions, then set a new PIN yourself. No superuser needed for this part — that's the point of the security questions.
- **Manage Staff & Settings → Reset PIN** — a superuser can reset anyone straight back to the default PIN state (clears their security questions too) if they're locked out or leaving.

## Missed-log alerts

The login screen shows a "Needs attention" panel alongside the staff list if: RO hasn't been logged today, any active brush hasn't been inspected this week, or there are open equipment incidents — each tagged with whoever is assigned to that logbook in Admin.

## The three logbooks

- **RO Water Quality** (`TCCH-SPU-PROC-015`) — conductivity, TDS, and microbial count are logged and evaluated separately, each with its own pass/fail. pH, temperature, and salinity are logged too, for reference.
- **Equipment Downtime** (`TCCH-SPU-PROC-013`) — autoclaves and the RO system share one machine list. Logging an incident only asks for the machine, time broken, time reported, and time biomed responded. Resolving it (from the "Resolved/Repaired" button) asks for time back up, root cause category, remarks, and reported by.
- **Cleaning Brush** (`TCCH-SPU-PROC-007`) — "Register a brush" auto-generates an ID (`BR-001`, `BR-002`, …) and sets today as its in-service date. "Brush Log" shows every registered brush as its own card — log or discard, per brush, per visit.

## KPI Reports

Pick a logbook and a date range:
- **RO** — pick a parameter (conductivity / TDS / microbial); each gets its own report and compliance rate.
- **Equipment** — pick a specific machine; downtime rate is always reported per machine, never averaged across your fleet. Includes Mean Time Between Failures and a root-cause breakdown (mechanical / BI-CI quarantine / scheduled PM overrun) as secondary metrics.
- **Brush** — weekly inspection compliance rate, plus a brush failure/replacement rate as a secondary metric.

Every report exports as a PDF formatted like `TCCH/QPS/FRM/011`.

## Instrument Inventory

A master list of every instrument set and individual instrument, with history. Run `sql/migration_inventory_1.sql` once (Supabase SQL Editor), then optionally `sql/seed_inventory_starter.sql` (loads the Daniel Rib Harvest and Cleft and Palate sets; safe to re-run).

* Every set and instrument gets an app-made code (`SET-0001`, `INS-000123`). The manufacturer's case number and the engraved serial are separate, optional fields; an instrument with no engraved serial is ticked "no serial" and keeps its INS code.
* Status only changes through history events (received, added to a set, missing/found, repair, ultrasonic, discard...). The database applies them, and the history table cannot be edited.
* Who can do what: **any CSSD staff member** (own PIN, recorded under their name) can edit an instrument's serial/notes, take a piece out of a set, replace a piece, receive an instrument, send it out (repair, sharpening, ultrasonic cleaning, general inspection), report missing/found, log ultrasonic loads, and mark an instrument **damaged, can't be repaired** (a discard request). Setting up a set (receive a set, add pieces, standard list, retire), voiding, returning a loaner, and the Inventory editor tick stay with a superuser, admin or ticked **Inventory editor**. A discard is only ever decided by a superuser who is not the requester. These are PIN prompts plus the audit log, not database permissions, until security stage 2. Run `sql/migration_inventory_2.sql` for the "Under inspection" status and any-staff discard requests. **Superusers can change all of this** in Admin, *Inventory & handover* tab, *Inventory privileges*: for each action choose Any staff / Inventory editors only / Superusers only, and tick the inventory editors (e.g. the CSSD Coordinator). Needs `sql/migration_inventory_3.sql`.
* **Inventory encoder** role (Admin > Staff & access > Add Staff > Role): a data-entry account that opens the app straight onto the Instrument Inventory and can reach nothing else (no logbooks, handover, reports, admin, alarms or sidebar). It can receive a set, receive an instrument, add pieces, fill in serials and set the storage label. It cannot take pieces out, replace, send out, log ultrasonic loads, request or decide discards, void, or touch loaners. Encoders never appear in a logbook's staff picker. Needs `sql/migration_inventory_4.sql`.
* **Already in circulation** (Receive a set / Receive an instrument / Receive several instruments): the first choice on each receive screen is *New arrival* or *Already in circulation*. In-circulation entries are stored with source `Existing stock`, carry no received date, and show as "Already in circulation" (the history reads "Entered into the system"). Pieces still sealed in a pouch are ticked **sealed, read later** so the engraved serial can be filled in the next time the pouch is opened (Edit instrument clears the flag); this is `instruments.serial_unread`, kept separate from "none printed". The Inventory page counts them under *Serial to be read* and has a Serial filter. The single **Receive instruments** button (spare pouch, unsterile storage, or into an existing set) and **Paste a list from a spreadsheet** (name, catalog code, serial, qty) enter loose pouched or unsterile-storage stock in bulk. Needs `sql/migration_inventory_5.sql`.
* **Popups:** clicking a set, a piece, a bundle or an instrument type opens it as one popup over the list. Moving between them (set > piece > bundle > instrument) keeps one window, and Back returns the way you came. Close with the X, Escape or a click outside. Edit, PIN and reason dialogs open above it. Forms (receive, ultrasonic, discards) stay full pages. Replacing a piece is done from the piece's popup (Replace this piece).
* **Bundles and the three numbers** (`sql/migration_inventory_6.sql`): CURE staff give a whole bundle one **CURE asset serial** (`instrument_bundles`); each piece can carry an **engraved serial** (`manufacturer_serial`) and an **etched serial** (`etched_serial`). Pieces of a bundle may share one engraved or etched number, so the old "same model + same serial" database rule is dropped; a repeat under a *different* bundle only asks "Save anyway?". On the receive screens one row is one bundle line (asset, name, code, engraved, etched, qty); **Split** turns a line into one row per piece when each has its own number. Entering an existing asset serial adds pieces to that bundle (same instrument only). Typing a name or a number shows what the system already has under it. The **Instrument catalog** tab lists every instrument type with where its pieces are (sets, spare pouches, unsterile, away); it and the Sets tab have a name search and a serial search (CURE asset, engraved or etched). The catalog row opens the instrument type popup (its bundles and pieces), a bundle opens the bundle popup (how many pieces, which sets hold them), and Edit instrument can add an etched number or give an older piece its asset serial.
* **Moving pieces between sets:** an instrument popup has **Move to another set** (or **Put into a set** for a spare or unsterile piece), and a set popup has **Add from stock** to pick pieces already in the system. A move is logged as a take-out plus an add, both under the person who confirmed with their PIN. The database still refuses to add a piece that is in another set, so the app takes it out first. Privilege: `move_piece` (Admin > Inventory privileges); Add from stock uses `add_pieces`. No new SQL.
* **Bulk edit:** tick pieces in All pieces, an instrument-type popup, a bundle popup or a set popup (the top box ticks every row shown, Shift-click ticks a range, and "Select all N that match" takes every piece matching the search), then choose **Bulk actions > Edit…** or **Void…**. The edit window works like WordPress: every field starts on "No change" and shows what it would do, and what it would skip, before you press Update. Fields: storage label, put into a set or take out of sets, CURE asset serial (pieces with none, one instrument type), and notes. One PIN confirms the whole batch, and every piece gets its own history line marked as a bulk edit under that person's name. Each field is limited by the same privileges as the single-piece action (`change_label`, `move_piece`, `take_out`, `edit_instrument`, `void`). No new SQL.
* Storage label on every instrument not in a set: **Spare (individual pouch)** or **Unsterile storage** (shown as a badge, filterable on the Instruments tab, changeable by any staff member). A piece in a set shows **In a set**. Stored in the existing `loose_kind` column (`Spare pouched` / `Loose`), so there is nothing to migrate.

## Updating the app later

There's a **Version & Updates** panel in Manage Staff & Settings (superuser only) — it shows the current version and explains the update process. Short version: this app deliberately does **not** let anyone push new code into it from inside the browser. That would mean a superuser PIN alone could put unreviewed code straight into a live hospital system with no review step and no rollback — not a risk worth taking for something you'll update a few times a year.

Instead: when you need changes, describe them to Claude, get updated files back, and upload them to your GitHub repo (drag-and-drop via **Add file → Upload files** on github.com — no command line needed). GitHub Pages rebuilds in about a minute. Your Supabase database is entirely separate from the app's code, so this never touches or risks your logged data. The only time the database itself changes is if a new feature needs a new field or table — in that case you'd get one short, additive SQL script to run once in the Supabase SQL Editor.

## Security note

How PINs are protected depends on which database steps have been run (all in `sql/`):

| State | What it means |
|---|---|
| Original | PINs and recovery answers are stored as plain text and the login page downloads them. Fine for a closed trial, not for real use. |
| After `migration_security_1a_pin_hashing.sql` | PINs are also stored as bcrypt hashes and the app checks them on the server (5 wrong tries lock that account for 5 minutes). The plain-text copy is still there. |
| After `migration_security_1b_lockdown.sql` | The public key can no longer read or write PINs, hashes or recovery answers. `rollback_security_1b.sql` reverses this. |
| After `migration_security_1c_remove_plaintext.sql` | The plain-text PINs and answers are erased for good. |

Even at the last step, the public key can still read and change the other tables (logs, settings) directly, because every table is open to it. Closing that needs real sign-in (Supabase Auth) and per-table rules, which is the next stage. Until then, treat the app as being for a controlled network and deactivate accounts promptly when someone leaves. PINs here are for attribution and low-risk gating, not for protecting patient data (the app holds none).

## Checks

- `node tools/check.js` catches syntax errors, files missing from the offline list, UTC date slicing, mistyped globals/element ids and an out-of-date schema list. GitHub runs it automatically on every push (`.github/workflows/check.yml`).
- `sql/check_schema.sql` (read-only) lists any column the app expects but your database does not have. No rows means every migration was run. After adding a new `migration_*.sql`, run `node tools/gen-schema-expected.js` and commit the two files it updates.
- Third-party libraries are pinned copies in `vendor/` (no CDN needed).

## Costs

Free at this scale — Supabase's free tier and GitHub Pages both comfortably cover a 5-person department logging a few entries a day.


## Parked ideas

* **QR stickers (2026-12-22):** the hospital would print its own autoclavable QR stickers, encoding the piece code (INS-xxxxxx) or set code. Needs a supplier and a printer that match (label size, thermal-transfer printer and resin ribbon, dpi, steam-cycle rating, whether the printer has a normal Windows driver). The app side would be a label-sheet page sized to the sticker, plus a Scan button that opens the piece. Etched manufacturer QR codes were considered and dropped: too small and unreliable to scan.