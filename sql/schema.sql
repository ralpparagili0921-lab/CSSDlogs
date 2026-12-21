-- ============================================================
-- CSSD Digital Logbooks — Supabase Schema v2
-- Tebow CURE Children's Hospital
-- ============================================================
-- IF THIS IS A FRESH SUPABASE PROJECT: just run this whole file.
--
-- IF YOU ALREADY RAN THE v1 SCHEMA (from the first build) AND HAVE
-- NO REAL DATA YET: run sql/reset_and_upgrade.sql instead — it drops
-- the old tables first, then recreates everything from this file.
--
-- IF YOU ALREADY HAVE REAL DATA YOU NEED TO KEEP: stop and ask
-- Claude for a migration script instead of running this directly —
-- it will need to ALTER existing tables rather than recreate them.
-- ============================================================

create extension if not exists pgcrypto;

-- ---------- STAFF ----------
-- Three roles:
--   superuser — full access, including account creation & app settings
--   admin     — dashboard + KPI reports + all logbooks, no staff/settings management
--   user      — logbook data entry only
--
-- New accounts (created from the login screen) start on the shared
-- DEFAULT_PIN ('0000') with pin_changed = false. On their first
-- successful login with that PIN, the app offers them the chance to
-- set a personal PIN and two security questions (used later for
-- self-service PIN recovery). A superuser can reset any account back
-- to this same default-PIN state at any time from Manage Staff & Settings.
create table if not exists staff (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,  -- without this, "on conflict do nothing" on the seed below has nothing to catch — id is always a fresh UUID, so re-running the seed would silently create duplicate people
  pin text not null default '0000',
  pin_changed boolean not null default false,
  -- 'department' accounts are for external department staff (ER/OPD/OR/
  -- Ward) who submit items for sterilization and verify their release —
  -- same PIN/security-question machinery as CSSD staff, but scoped to
  -- only those two functions, never the 9 CSSD logbooks.
  role text not null default 'user' check (role in ('superuser','admin','user','department','inventory_encoder')),
  department text check (department in ('ER','OPD','OR','WARD 2nd Floor','WARD 3rd Floor','Other')),  -- only set when role='department'
  department_other text,  -- only when department='Other'
  job_title text,
  shift_start time,                   -- e.g. 07:00 — informational, shown next to their name
  shift_end time,                     -- e.g. 15:00
  active boolean not null default true,
  security_question_1 text,
  security_answer_1 text,     -- stored lowercase/trimmed, plain text (see README security note)
  security_question_2 text,
  security_answer_2 text,
  created_at timestamptz not null default now()
);

-- ---------- APP METADATA (for the Version & Updates panel) ----------
create table if not exists app_meta (
  id int primary key default 1,
  app_version text not null default '2.0.0',
  released_on date not null default current_date,
  changelog text,
  -- Years of log history to keep. Purging is manual-only (Admin -> Run
  -- Cleanup Now) — this setting is just the cutoff it uses, never a
  -- trigger by itself. Backlog item #9.
  retention_years integer not null default 3,
  -- How long acknowledging an alarm silences it before it resumes, if
  -- the underlying task (cycle/BI result) is still unresolved.
  -- Superuser-adjustable in Admin, default 5 min per research into
  -- task-interruption reminder conventions (not a regulated clinical
  -- alarm standard — this isn't an acute physiological alarm).
  alarm_snooze_minutes integer not null default 5,
  -- RO Water Quality's monitoring kit hasn't been purchased/received
  -- yet — while false, the scheduled RO alarm never fires (a superuser
  -- flips this on once the kit actually arrives, via a yellow
  -- "Activate" button at the top of the RO page). Doesn't affect the
  -- ability to log RO entries manually, only the alarm.
  ro_monitoring_activated boolean not null default false,
  ro_monitoring_activated_at timestamptz,  -- when Activate was actually clicked — missed-entries tracking for RO starts from here, not before (no kit = no expectation of daily logging)
  ro_monitoring_activated_by_id uuid references staff(id),  -- Identity Confirm rollout
  ro_monitoring_activated_by_name text,
  -- Pre-launch gate (backlog item #12). Blocks all use until a superuser
  -- confirms with their PIN; once set, launch_date becomes the floor for
  -- every missed-log/compliance calculation (see WorkCalendar.launchDate()
  -- in js/work-calendar.js) — nothing before go-live counts against anyone.
  launched boolean not null default false,
  launch_date date,
  constraint single_row_meta check (id = 1)
);
insert into app_meta (id, app_version, changelog) values
  (1, '2.0.0', 'Role-based access, account creation with security questions, restructured equipment downtime workflow, brush registration, missed-log alerts.')
  on conflict (id) do nothing;

-- ---------- LOGBOOK ASSIGNMENTS (who is responsible, for missed-log alerts) ----------
-- One default assignee per logbook. Anyone can still log an entry —
-- this just drives whose name gets flagged for a missed date, and
-- who a "needs attention" item points to. A blank/null assignee means
-- the logbook is shared ("everyone") and won't generate individual
-- missed-date tracking for a specific person.
-- Ranked hierarchy, not a single assignee — if the Primary person is on
-- leave, responsibility falls to Secondary, then Tertiary. "Assigned"
-- means accountability/default expectation, not an access restriction —
-- any active staff member can still log any logbook regardless of rank.
create table if not exists logbook_assignments (
  id uuid primary key default gen_random_uuid(),
  logbook text not null check (logbook in ('ro','equipment','cycles','qa','brush','instrument','handover','temp-humidity-am','temp-humidity-pm','housekeeping')),
  staff_id uuid references staff(id),
  priority_rank int not null default 1,
  unique (logbook, priority_rank)
);
insert into logbook_assignments (logbook, staff_id, priority_rank)
  select 'ro', id, 1 from staff where name = 'Joshua Mabilang'
  union all select 'ro', id, 2 from staff where name = 'Anthony Canales'
  union all select 'ro', id, 3 from staff where name = 'John Guiapar'
  union all select 'equipment', id, 1 from staff where name = 'Anthony Canales'
  union all select 'equipment', id, 2 from staff where name = 'John Guiapar'
  union all select 'equipment', id, 3 from staff where name = 'Joshua Mabilang'
  union all select 'cycles', id, 1 from staff where name = 'Anthony Canales'
  union all select 'cycles', id, 2 from staff where name = 'Joshua Mabilang'
  union all select 'cycles', id, 3 from staff where name = 'John Guiapar'
  union all select 'qa', id, 1 from staff where name = 'Anthony Canales'
  union all select 'qa', id, 2 from staff where name = 'John Guiapar'
  union all select 'qa', id, 3 from staff where name = 'Joshua Mabilang'
  union all select 'brush', id, 1 from staff where name = 'John Guiapar'
  union all select 'brush', id, 2 from staff where name = 'Joshua Mabilang'
  union all select 'brush', id, 3 from staff where name = 'Anthony Canales'
on conflict do nothing;

-- ---------- RO WATER QUALITY THRESHOLDS ----------
-- KPI spec (TCCH-SPU-PROC-015): conductivity, TDS and microbial count each
-- get their own compliance rate. Leave microbial_max blank until you've
-- confirmed the number against your RO system's validated spec sheet or
-- ---------- RO PARAMETERS (admin-configurable catalog) ----------
-- Conductivity/TDS/pH are the always-on defaults; everything else
-- (Hardness, Chlorides, Silicates, Bacteria/HPC, Endotoxins — per
-- ANSI/AAMI ST108:2023 / ISO 15883) is seeded but INACTIVE — activated
-- on a need-to-basis by a superuser in Admin, not shown on the entry
-- form until then. New parameters can be added the same way later.
create table if not exists ro_parameters (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,  -- same missing-constraint bug as staff/temp_humidity_locations had
  unit text,
  limit_min numeric,
  limit_max numeric,
  -- Some limits are conditional/compound (e.g. Conductivity differs by
  -- steam vs washer-rinse use) and don't reduce to one clean min/max —
  -- this carries the full reference text; limit_min/max drive the
  -- automatic pass/fail flag, reference_note is shown alongside for context.
  reference_note text,
  standard_reference text,
  active boolean not null default true,
  sort_order int not null default 0,
  -- Per-parameter expected testing cadence — fully superuser-editable in
  -- Admin, nothing about frequency is hardcoded in app logic. AAMI ST108
  -- Annex G specifies different real-world cadences per parameter
  -- (conductivity daily, pH/hardness/alkalinity quarterly, HPC/endotoxin
  -- monthly) — seeded accordingly below, but every value here is just a
  -- starting point, adjust freely to match actual department practice.
  schedule_frequency text not null default 'daily' check (schedule_frequency in ('daily','weekly','monthly','quarterly')),
  schedule_day text check (schedule_day in ('Monday','Tuesday','Wednesday','Thursday','Friday')),  -- only used when weekly
  created_at timestamptz not null default now()
);
insert into ro_parameters (name, unit, limit_min, limit_max, reference_note, standard_reference, active, sort_order, schedule_frequency, schedule_day) values
  ('Conductivity', 'µS/cm', null, 5, '< 5 µS/cm (Steam / High Purity), < 30 µS/cm (Washer Rinse) — using the stricter Steam/High Purity limit', 'ANSI/AAMI ST108 / ISO 15883', true, 1, 'weekly', 'Monday'),
  ('TDS', 'ppm', null, 10, null, null, true, 2, 'weekly', 'Monday'),
  ('pH', null, 5.0, 7.5, null, 'ANSI/AAMI ST108 / ISO 15883', true, 3, 'quarterly', null),
  ('Hardness', 'mg/L', null, 2, null, 'ANSI/AAMI ST108 / ISO 15883', false, 4, 'quarterly', null),
  ('Chlorides', 'mg/L', null, 0.5, null, 'ANSI/AAMI ST108 / ISO 15883', false, 5, 'quarterly', null),
  ('Silicates', 'mg/L', null, 1.0, null, 'ANSI/AAMI ST108 / ISO 15883', false, 6, 'quarterly', null),
  ('Bacteria (HPC)', 'CFU/mL', null, 10, null, 'ANSI/AAMI ST108 / ISO 15883', false, 7, 'monthly', null),
  ('Endotoxins', 'EU/mL', null, 0.25, null, 'ANSI/AAMI ST108 / ISO 15883', false, 8, 'monthly', null)
on conflict do nothing;

-- ---------- RO TESTERS (the testing device/kit used — a catalog, not
-- free text, so the same device is recorded consistently and this data
-- can actually be studied over time) ----------
create table if not exists ro_testers (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  model text,
  make text,
  active boolean not null default true,
  added_by_id uuid references staff(id),  -- Identity Confirm rollout
  added_by_name text,
  created_at timestamptz not null default now()
);

-- ---------- RO WATER QUALITY LOG ----------
-- readings is an array of whichever ro_parameters the staff member
-- actually recorded that visit — not every active parameter needs a
-- value every time (e.g. Bacteria/HPC might be monthly while
-- Conductivity is daily). Each entry: {parameter_id, name, unit, value, pass}.
create table if not exists ro_water_quality (
  id uuid primary key default gen_random_uuid(),
  serial_number text unique,  -- app-generated, e.g. "RO-0001" — see js/db.js generateSerialNumber()
  log_date date not null default current_date,
  log_time time not null default current_time,
  tester_id uuid references ro_testers(id),
  tester_name text,
  readings jsonb not null default '[]',
  remarks text,
  late_reason text,  -- required, min 15 words, only when logged after that day's 2:30pm deadline — see js/late-entry-reason.js
  staff_id uuid references staff(id),
  staff_name text not null,
  created_at timestamptz not null default now()
);
create index if not exists idx_ro_date on ro_water_quality (log_date);

-- ---------- MACHINES (autoclaves AND the RO system share one list) ----------
create table if not exists machines (
  id uuid primary key default gen_random_uuid(),
  machine_id text not null unique,
  label text,
  machine_type text not null default 'autoclave' check (machine_type in ('autoclave','ro','flash_sterilizer','facility_equipment')),
  scheduled_hours_per_day numeric not null default 24,
  -- Which QA tests this machine is configured for (the Sterilizer QA Testing
  -- Log only offers tests present here). Not every sterilizer is pre-vacuum,
  -- so Bowie-Dick may not apply to all of them — this default is just a safe
  -- starting point; confirm/adjust per real machine in Admin. RO-01 is seeded
  -- with '{}' below since it isn't a sterilizer.
  applicable_tests text[] not null default '{Bowie-Dick,BI,Dummy}',
  -- Which weekday QA testing is expected on this machine (autoclave/flash
  -- sterilizer only) — superuser-editable in Admin. Default Monday for
  -- every machine as a starting point; adjust per machine as needed.
  qa_schedule_day text check (qa_schedule_day in ('Monday','Tuesday','Wednesday','Thursday','Friday')),
  active boolean not null default true,
  created_at timestamptz not null default now()
);

-- ---------- EQUIPMENT DOWNTIME (autoclaves + RO system) ----------
create table if not exists equipment_downtime (
  id uuid primary key default gen_random_uuid(),
  serial_number text unique,  -- app-generated, e.g. "EQ-0001" — see js/db.js generateSerialNumber()
  machine_id text not null,
  machine_type text not null default 'autoclave',
  downtime_reason text,     -- captured at intake — free-text-capable via 'Other'
  time_broken timestamptz not null,
  time_reported timestamptz not null,
  time_biomed_response timestamptz,
  time_up timestamptz,
  root_cause_category text check (root_cause_category in ('Mechanical Failure','BI/CI Failure - Quarantine','Scheduled PM Overrun','Other')),
  remarks text,
  reported_by text,
  status text not null default 'Open' check (status in ('Open','Resolved')),
  staff_id uuid references staff(id),
  staff_name text not null,
  -- Identity Confirm rollout — the pair above only ever captures who
  -- logged the ORIGINAL incident; these capture the two later,
  -- separate recording points that previously had no identity at all.
  biomed_response_confirmed_by_id uuid references staff(id),
  biomed_response_confirmed_by_name text,
  resolved_by_id uuid references staff(id),
  resolved_by_name text,
  created_at timestamptz not null default now()
);
create index if not exists idx_equipment_downtime_time_broken on equipment_downtime (time_broken);

-- ---------- BRUSHES (master list — registration generates the ID) ----------
create table if not exists brushes (
  id uuid primary key default gen_random_uuid(),
  brush_id text not null unique,
  type text,
  date_first_used date not null default current_date,
  active boolean not null default true,
  registered_by text,
  created_at timestamptz not null default now()
);

-- ---------- CLEANING BRUSH LOG ----------
create table if not exists brush_logs (
  id uuid primary key default gen_random_uuid(),
  brush_id text not null,
  log_date date not null default current_date,
  cleaned_inspected boolean not null default true,
  condition text not null check (condition in ('Good','Worn','Damaged')),
  replaced boolean not null default false,
  remarks text,
  late_reason text,  -- required, min 15 words, only when logged after Wednesday 2:30pm (Brush's own weekly-not-daily deadline) — see js/late-entry-reason.js
  staff_id uuid references staff(id),
  staff_name text not null,
  created_at timestamptz not null default now()
);
create index if not exists idx_brush_logs_date on brush_logs (log_date);

-- ---------- STERILIZATION CYCLE LOG ----------
-- One row per cycle. Logged in two passes, mirroring how the floor
-- actually works: start the cycle and record parameters/load contents
-- immediately, then come back and close it out once the cycle,
-- flush, dry, and cooldown are done.
--
-- Regular autoclaves (AC-01/02/03) use boil/jacket/chamber pressure,
-- temperature set point, and exposure time. The flash sterilizer
-- (FS-01) additionally tracks immediate-use-vs-storage disposition,
-- and for immediate use: patient/procedure/surgeon/OR/reason, since
-- flash cycles are usually an urgent single-instrument response.
create table if not exists sterilization_cycles (
  id uuid primary key default gen_random_uuid(),
  machine_id text,  -- nullable — a cycle number is reserved immediately on "New Cycle", before a machine is chosen
  machine_type text not null default 'autoclave',
  cycle_number text,
  includes_implants boolean not null default false,  -- policy: implant loads must be accompanied by a BI test (bi_reason='Implant Load Test')

  -- Start
  operator_start text,
  operator_start_id uuid references staff(id),  -- Identity Confirm rollout — companion to the text field above
  time_start timestamptz,
  cycle_type text,                    -- flash sterilizer: Unwrapped Non-Porous / Unwrapped Porous / Terminal-Wrapped
  boil_pressure text,
  jacket_pressure text,
  chamber_pressure text,
  temperature_set_point text,         -- 121°C/132°C/138°C for autoclaves, 121°C/132°C/135°C for the flash sterilizer
  exposure_time_minutes text,         -- 4/15/20/25/30/45 minutes
  load_contents text[],               -- up to 20 free-text items, packs/individual items listed separately

  -- End
  status text not null default 'Draft' check (status in ('Draft','In Progress','Completed','Stopped','Aborted')),
  parameters_saved_at timestamptz,  -- Phase 3's pressures/temp/exposure save — part of the full timestamp trail
  stopped_at timestamptz,           -- Phase 3 abort — the cycle already "truly started", so this is a real audited event, not a deletion
  stopped_by text,
  stopped_by_id uuid references staff(id),  -- Identity Confirm rollout — companion to the text field above
  stop_remarks text,
  aborted_at timestamptz,           -- Draft-stage abort: the record is KEPT as status 'Aborted' (who/why), its number is not reused
  aborted_by text,
  aborted_by_id uuid references staff(id),
  abort_reason text,
  committed_at timestamptz,         -- when/who committed the Phase 1 load details
  committed_by text,
  committed_by_id uuid references staff(id),
  load_edit_history jsonb,          -- [{at, by_id, by, before:{machine_id, includes_implants, load_contents}}] for back-edits after commit
  alarm_acknowledged_at timestamptz,  -- when the exposure-complete alarm popup was acknowledged — silences the repeating sound/popup, does NOT clear the card's red glow (that only clears when the cycle is actually completed/stopped)
  alarm_acknowledged_by text,
  operator_end text,
  operator_end_id uuid references staff(id),  -- Identity Confirm rollout — companion to the text field above
  timeline_confirmed_by jsonb,  -- Identity Confirm rollout — {flush:{id,name}, drying:{id,name}, hatch:{id,name}, cooldown:{id,name}}, one shared column since the 4 steps share one function
  time_end timestamptz,
  time_knob_to_flush timestamptz,
  chemical_indicator_result text check (chemical_indicator_result in ('Pass','Fail','Unavailable')),
  time_knob_to_drying timestamptz,
  time_knob_off_hatch_open timestamptz,
  cooldown_start timestamptz,
  cooldown_end timestamptz,
  class1_tape_changed text,           -- "Level 1 (Type 1) autoclave indicator tape Color Change" — 'Yes' / 'No' / 'Cannot Be Determined'
  class1_tape_failed_packs text,      -- which specific packs did NOT color change — filled in when the above is No or Cannot Be Determined

  -- Flash sterilizer (FS-01) only
  usage_disposition text check (usage_disposition in ('For Storage','For Immediate Use')),
  surgeon text,
  operating_room text,
  flash_reason text[],                -- Dropped/Critical Instrument, Additional Unanticipated Need, Set Incomplete, Other
  time_delivered_to_sterile_field timestamptz,
  received_by text,
  storage_end_time timestamptz,       -- 'For Storage' disposition only

  remarks text,
  staff_id uuid references staff(id),
  staff_name text not null,
  created_at timestamptz not null default now()
);
create index if not exists idx_cycles_machine_time on sterilization_cycles (machine_id, time_start);
create index if not exists idx_cycles_status on sterilization_cycles (status);

-- ---------- STERILIZER QA TESTING LOG (v2 — per-machine cards) ----------
-- Per AAMI/ANSI ST79. Bowie-Dick, BI, and Dummy/CI are three fully
-- independent tests now (not one flexible "test session" row) — each
-- has its own card in the UI with its own Save. Bowie-Dick and Dummy
-- are single-entry (status is set to 'Completed' the moment they're
-- saved). BI is genuinely two-stage: "Initiate Test" inserts the row
-- with status='Incubating'; once the expected incubation window has
-- passed, "Log Result" on that same row captures the outcome and
-- flips status to 'Completed'. This replaces the old single-row
-- "Weekly Complete Test" composite — doing all three tests on a
-- machine in one session now just means saving all three cards.
create table if not exists sterilizer_qa_tests (
  id uuid primary key default gen_random_uuid(),
  serial_number text unique,  -- app-generated, e.g. "QA-0001" — see js/db.js generateSerialNumber()
  machine_id text not null,
  -- Set only when this BI test was initiated inline from an implant-load
  -- cycle in the Cycle Log, rather than from the QA Testing page directly.
  -- Lets a completed cycle keep tracking "BI verification pending" against
  -- this exact test, not just "some BI test for this machine somewhere".
  cycle_id uuid references sterilization_cycles(id),
  date_of_test date not null default current_date,
  time_of_test time not null default current_time,
  operator text not null,
  test_type text not null check (test_type in ('Bowie-Dick','BI','Dummy')),
  status text not null default 'Completed' check (status in ('Incubating','Completed')),
  late_reason text,  -- required, min 15 words, only when logged after that test type's own deadline (BI 8:30am, Dummy/Bowie-Dick 8:00am) — see js/late-entry-reason.js

  -- Bowie-Dick
  bd_temperature text,
  bd_exposure_time text,
  bd_drying_time text,
  bd_serial_lot text,
  bd_result text check (bd_result in ('Pass','Fail')),
  bd_fail_action text[],           -- multi-select: steps taken can overlap
  bd_fail_action_other text,
  bd_remarks text,

  -- BI — stage 1: Initiate Test
  -- bi_type matters clinically: different BI products read in genuinely
  -- different windows. The 1-hour Preliminary Read only applies to the
  -- 24-hour type — a rapid BI's "final" read basically is its only read.
  bi_type text check (bi_type in ('Minutes Result','4-6 Hours Result','24 Hours Result')),
  bi_reason text check (bi_reason in ('Routine Scheduled Test','Implant Load Test','After Sterilizer Repair','Other')),
  bi_incubation_date date,
  bi_time_in_incubator time,
  bi_serial_lot text,
  bi_chamber_location text,
  bi_expected_incubation_hours text,  -- set at Initiate (type-informed default, still editable), drives the due/overdue indicator

  -- BI — optional 1-hour Preliminary Read (24-hour type only)
  bi_prelim_result text check (bi_prelim_result in ('Preliminary PASS - No color change','Preliminary FAIL - Color change')),
  bi_prelim_read_at timestamptz,
  bi_prelim_read_by_id uuid references staff(id),  -- Identity Confirm rollout
  bi_prelim_read_by_name text,

  -- BI — stage 2: Log Result (filled in once the incubation window has passed)
  bi_time_out_incubator time,
  bi_test_vial_result text check (bi_test_vial_result in ('Positive Growth','Negative Growth')),
  bi_control_result text check (bi_control_result in ('Positive Growth','Negative Growth')),
  bi_final_result text check (bi_final_result in ('FINAL PASS','FINAL FAIL','Other')),
  bi_fail_action text[],
  bi_fail_action_other text,
  bi_remarks text,
  bi_early_read boolean not null default false,  -- true if logged before the full incubation window lapsed (24-hour type override)
  bi_read_by_id uuid references staff(id),  -- Identity Confirm rollout — who confirmed the RESULT, distinct from staff_id/staff_name above (which is whoever ran Initiate — often a different person, given incubation takes hours)
  bi_read_by_name text,
  alarm_acknowledged_at timestamptz,  -- when the incubation-complete alarm popup was acknowledged — silences the repeating sound/popup, does NOT clear the card's red glow (that only clears once the result is actually logged)
  alarm_acknowledged_by text,

  -- Dummy/CI — Level 1 tape (equipment validation, matches the real form's
  -- Pass/Fail/Unavailable) AND a chemical indicator sandwiched inside the
  -- same challenge pack (sterility-relevant), tracked as two separate
  -- results per backlog item #4.
  dummy_result text check (dummy_result in ('Pass','Fail','Unavailable')),
  dummy_ci_result text check (dummy_ci_result in ('Pass','Fail')),
  dummy_fail_action text[],
  dummy_fail_action_other text,
  dummy_remarks text,

  staff_id uuid references staff(id),
  staff_name text not null,
  created_at timestamptz not null default now()
);
create index if not exists idx_qa_tests_machine_date on sterilizer_qa_tests (machine_id, date_of_test);
create index if not exists idx_qa_tests_incubating on sterilizer_qa_tests (test_type, status) where test_type = 'BI' and status = 'Incubating';

-- ---------- INSTRUMENT MAINTENANCE LOG ----------
create table if not exists instrument_maintenance (
  id uuid primary key default gen_random_uuid(),
  serial_number text unique,  -- app-generated, e.g. "IM-0001" — see js/db.js generateSerialNumber()
  -- Out/Returned lifecycle — matches Equipment Downtime/Cycle Log/Handover's
  -- pattern. Was previously a flat "action" field mixing sending-out and
  -- returning options as separate, unlinked rows — that made turnaround
  -- time uncomputable and put "Finished X" in the same picker as "For X"
  -- on the entry form. Now it's one row per trip: action_out captures why
  -- it left, status/returned_at/returned_by track the return against that
  -- same row.
  action_out text not null check (action_out in (
    'For Physical / Functional Repair','For Rust Removal Soaking','For Ultrasonic Cleaning','For Lubrication','Other'
  )),
  status text not null default 'Out' check (status in ('Out','Returned')),
  returned_at timestamptz,
  returned_by_id uuid references staff(id),
  returned_by_name text,
  return_notes text,
  -- 'individual': one instrument (instrument_name required).
  -- 'set': a whole set/tray at once (set_tray_name + item_count required
  -- instead) — backlog item #5. Remarks stays a single field either way.
  entry_mode text not null default 'individual' check (entry_mode in ('individual','set')),
  instrument_name text,
  serial_lot_number text,
  from_tray_set boolean not null default false,
  tray_case_number text,
  set_tray_name text,
  item_count integer,
  remarks text,
  staff_id uuid references staff(id),
  staff_name text not null,
  created_at timestamptz not null default now(),
  constraint instrument_maintenance_mode_fields check (
    (entry_mode = 'individual' and instrument_name is not null) or
    (entry_mode = 'set' and set_tray_name is not null and item_count is not null)
  )
);
create index if not exists idx_instrument_maint_date on instrument_maintenance (created_at);

-- ---------- SCHEDULE EXCEPTIONS (holidays, December break, maintenance, closures) ----------
-- Superuser-managed. Any date range in here is excluded from missed-log
-- detection and from KPI denominators — CSSD doesn't operate weekends,
-- and these are the non-weekend exceptions on top of that.
create table if not exists schedule_exceptions (
  id uuid primary key default gen_random_uuid(),
  exception_type text not null check (exception_type in ('Holiday','December Break','Maintenance','Quarantine Closure','Other')),
  date_from date not null,
  date_to date not null,
  reason text,
  created_by text,
  created_at timestamptz not null default now(),
  constraint valid_range check (date_to >= date_from)
);
create index if not exists idx_exceptions_range on schedule_exceptions (date_from, date_to);

-- ---------- INSTRUMENT HANDOVER (7th logbook — merges the old separate
-- Releasing/Receiving Google Forms into one two-stage record) ----------
-- A department sends items to CSSD for sterilization (Intake, status=
-- 'Processing'); once sterilized and packed, CSSD marks it Released.
-- Same open/resolve pattern as equipment_downtime and sterilization_cycles.
-- No photo proof and no per-department blocking-while-open by design —
-- a department can legitimately send several batches in one day.
-- ---------- CSSD HOUSEKEEPING LOG (9th logbook) ----------
-- A real checklist form — task groups with a 3-state status per item
-- (Cleaned/Done, Not Cleaned/Not Done, N/A), stored as JSONB arrays
-- rather than one column per task (matches the RO readings pattern —
-- keeps the schema stable if a task list ever needs a tweak). Terminal
-- Cleaning is a conditional deeper section, only required when that
-- disposition is chosen. No photo evidence — by request, this app has
-- no file-upload infrastructure and that was deliberately descoped.
create table if not exists housekeeping_logs (
  id uuid primary key default gen_random_uuid(),
  log_date date not null default current_date,
  cleaning_type text not null check (cleaning_type in (
    'Daily/Routine Cleaning','Terminal Cleaning','Between Cases',
    'Floor Scrubbing only','Floor Scrubbing with Routine Cleaning','Floor Scrubbing with Terminal Cleaning',
    'After Maintenance Repairs','After Major Repairs','Other'
  )),
  cleaning_type_other text,
  tasks jsonb not null default '[]',                    -- [{item, status}] — hand hygiene through floor mopped
  sterilization_equipment jsonb not null default '[]',   -- [{item, status}]
  post_cleaning_tasks jsonb not null default '[]',       -- [{item, status}]
  has_terminal_cleaning boolean not null default false,
  terminal_cleaning_tasks jsonb,                         -- [{item, status}], only when has_terminal_cleaning
  terminal_cleaning_completed_by text,                   -- housekeeping staff name — not a CSSD staff account
  inspected_by text,
  late_reason text,  -- required, min 15 words, only when logged after 3:30pm — see js/late-entry-reason.js
  staff_id uuid references staff(id),
  staff_name text not null,
  created_at timestamptz not null default now()
);
create index if not exists idx_housekeeping_date on housekeeping_logs (log_date);

-- ---------- TEMPERATURE & HUMIDITY LOG (8th logbook) ----------
-- Two fixed CSSD storage areas, seeded with the international standard
-- range (20-24°C, 20-60% RH). A small catalog table (not a full
-- RO-Parameters-style system) since this only needs two areas —
-- still admin-addable if a third area is ever needed.
create table if not exists temp_humidity_locations (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,  -- same missing-constraint bug as staff had — without this, "on conflict do nothing" has nothing to catch
  temp_min numeric not null default 20,
  temp_max numeric not null default 24,
  humidity_min numeric not null default 20,
  humidity_max numeric not null default 60,
  active boolean not null default true,
  sort_order int not null default 0,
  created_at timestamptz not null default now()
);
insert into temp_humidity_locations (name, sort_order) values
  ('Autoclave Area', 1),
  ('Sterile Storage Area', 2)
on conflict do nothing;

create table if not exists temp_humidity_logs (
  id uuid primary key default gen_random_uuid(),
  serial_number text unique,  -- app-generated, e.g. "TH-0001" — see js/db.js generateSerialNumber()
  location_id uuid references temp_humidity_locations(id),
  location_name text not null,
  log_date date not null default current_date,
  log_time time not null default current_time,
  temperature_c numeric not null,
  humidity_pct numeric not null,
  temp_pass boolean not null,
  humidity_pass boolean not null,
  remarks text,
  late_reason text,  -- required, min 15 words, only when logged after that reading's own AM (8am) or PM (4pm) deadline — see js/late-entry-reason.js
  time_reported_abnormality timestamptz,   -- only relevant when temp_pass/humidity_pass is false
  abnormality_action text[],               -- multi-select: steps taken can overlap
  abnormality_action_other text,
  staff_id uuid references staff(id),
  staff_name text not null,
  created_at timestamptz not null default now()
);
create index if not exists idx_temp_humidity_date on temp_humidity_logs (log_date);

create table if not exists instrument_handovers (
  id uuid primary key default gen_random_uuid(),
  serial_number text unique,  -- app-generated, e.g. "HO-0001" — see js/db.js generateSerialNumber()
  department text not null check (department in ('ER','OPD','OR','WARD 2nd Floor','WARD 3rd Floor','Other')),
  department_other text,
  submitted_by_id uuid references staff(id),   -- the department account that submitted this
  submitted_by_name text,
  -- Structured, not free text — [{id, name, qty}, ...] at submission.
  -- Once verification happens, each item object grows in place with its
  -- own lifecycle (all optional until that stage is reached):
  --   received_qty, verify_remarks           — set by the department at verification
  --   cssd_action ('resolved'|'unresolved'),
  --   cssd_remarks, cssd_action_at/by         — set by CSSD if received_qty < qty
  --   final_status ('final_resolved'|'final_unresolved'),
  --   final_remarks, final_at/by              — set only by a superuser, the last word
  -- Whole-array read/write from the app rather than granular JSONB SQL —
  -- realistic item counts per handover don't need relational querying.
  load_contents jsonb not null default '[]',
  -- True whenever at least one item has received_qty < qty and doesn't
  -- yet have a final_status — lets "Pending Balance" sections query with
  -- a plain boolean filter instead of inspecting the JSONB every time.
  has_pending_balance boolean not null default false,
  -- Intake verification — CSSD physically confirming what was actually
  -- received against what the department claimed to submit, BEFORE
  -- processing/release even begins. Deliberately separate from
  -- received_at (submission) below, which stays the actual submission
  -- moment the 3-day turnaround clock is measured against — CSSD's own
  -- delay in verifying still counts against their own target, it isn't
  -- an excuse to push the clock back. Per-item intake_qty/intake_remarks
  -- live inside load_contents above, same pattern as received_qty.
  intake_verified_at timestamptz,
  intake_verified_by_id uuid references staff(id),
  intake_verified_by_name text,
  has_intake_discrepancy boolean not null default false,  -- true if any item's counted intake_qty < submitted qty
  intake_discrepancy_notified_at timestamptz,   -- when CSSD confirmed they told the department about the shortfall
  intake_discrepancy_notified_by_id uuid references staff(id),  -- Identity Confirm rollout — companion to the name field below
  intake_discrepancy_notified_by_name text,
  -- Processing (submitted) -> Released (CSSD marks it ready) -> Received
  -- (the submitting department verifies with their own PIN). Verification
  -- is a real third stage, not just Released being the end of the line.
  status text not null default 'Processing' check (status in ('Processing','Released','Received')),
  received_by_id uuid references staff(id),
  received_by_name text,
  received_at timestamptz not null default now(),
  released_by_id uuid references staff(id),
  released_by_name text,
  released_at timestamptz,
  received_verified_by_id uuid references staff(id),
  received_verified_by_name text,
  received_verified_at timestamptz,
  receipt_remarks text,        -- discrepancy notes at verification — pending items, not fully received, etc.
  remarks text,
  created_at timestamptz not null default now()
);
create index if not exists idx_handovers_status on instrument_handovers (status);

-- ---------- HANDOVER ITEMS (per-item-line tracking, dual-PIN confirmed) ----------
-- instrument_handovers above stays the "batch" record (reference
-- number, department, shared context) — each distinct item line
-- submitted against that reference gets its own row here, so it's
-- independently traceable rather than buried inside a JSONB array.
-- Nothing here is ever inserted until BOTH the department staffer's
-- and a CSSD staffer's PIN confirmations are met for that specific
-- item — no "pending" or half-confirmed row exists by design. Both
-- confirmation columns reference `staff` because department accounts
-- and CSSD staff are the same table, distinguished by staff.role —
-- see DB.listDepartmentAccounts().
create table if not exists handover_items (
  id uuid primary key default gen_random_uuid(),
  handover_id uuid not null references instrument_handovers(id),
  item_name text not null,
  qty integer not null check (qty > 0),
  dept_submit_confirmed_by_id uuid references staff(id),
  dept_submit_confirmed_by_name text,
  dept_submit_confirmed_at timestamptz,
  cssd_submit_confirmed_by_id uuid references staff(id),
  cssd_submit_confirmed_by_name text,
  cssd_submit_confirmed_at timestamptz,
  -- Release pathway — CSSD marks an item ready once sterilization is
  -- actually done; only then do the two Release PIN buttons appear on
  -- the department portal. Order matters: department confirms first
  -- (recording any discrepancy live as they enter it), then CSSD's own
  -- PIN step — shown the discrepancy, if any — is their affirmation of
  -- it, not a separate action.
  ready_for_release_by_id uuid references staff(id),
  ready_for_release_by_name text,
  ready_for_release_at timestamptz,
  dept_release_confirmed_by_id uuid references staff(id),
  dept_release_confirmed_by_name text,
  dept_release_confirmed_at timestamptz,
  cssd_release_confirmed_by_id uuid references staff(id),
  cssd_release_confirmed_by_name text,
  cssd_release_confirmed_at timestamptz,
  has_discrepancy boolean not null default false,
  received_qty integer,  -- only set if a discrepancy was recorded; null implies "matched qty exactly"
  -- Superuser close-out: the item was dealt with outside the app. Not a release.
  closed_out_at timestamptz,
  closed_out_by_id uuid references staff(id),
  closed_out_by_name text,
  closed_out_reason text,
  created_at timestamptz not null default now()
);
create index if not exists idx_handover_items_handover on handover_items (handover_id);

-- ---------- PENDING EXCEPTIONS (approval queue — backlog item #6/#13 approval workflow) ----------
-- Any logged-in user can request a Closure/Exception via the retrospective
-- popup; a non-superuser's request lands here instead of the live
-- schedule_exceptions table until a superuser approves it (moves it over)
-- or declines it (deletes it). A superuser's own request skips this
-- queue entirely and goes straight to schedule_exceptions.
-- ---------- DTR RECORDS (GreatDay monthly attendance import) ----------
-- One row per staff member per date. staff_id is nullable — an
-- unmatched name (couldn't confirm which CSSD account it maps to)
-- still gets stored for audit purposes, just excluded from
-- reconciliation until matched. is_holiday/is_present are derived at
-- import time from the raw Day Type/Status/Others Status columns so
-- the reconciliation report doesn't need to re-parse GreatDay's
-- specific code vocabulary every time it runs.
create table if not exists dtr_records (
  id uuid primary key default gen_random_uuid(),
  staff_id uuid references staff(id),
  employee_name_raw text not null,
  log_date date not null,
  day_type text,
  status text,
  others_status text,
  is_holiday boolean not null default false,
  is_present boolean not null default false,
  remark text,
  uploaded_by_id uuid references staff(id),
  uploaded_at timestamptz not null default now()
);
create index if not exists idx_dtr_date on dtr_records (log_date);
create index if not exists idx_dtr_staff_date on dtr_records (staff_id, log_date);

-- ---------- ERROR REPORTS ----------
-- Captures both truly-uncaught JS errors (window.onerror /
-- unhandledrejection) and explicit user reports from the "Report to
-- Superuser" popup shown when something breaks. staff_id is nullable
-- since an error can happen before login. status lets a superuser
-- triage without needing to fix everything the moment it's reported.
create table if not exists error_reports (
  id uuid primary key default gen_random_uuid(),
  error_message text not null,
  error_stack text,
  view_context text,
  staff_id uuid references staff(id),
  staff_name text,
  user_agent text,
  status text not null default 'New' check (status in ('New', 'Reviewed', 'Resolved')),
  admin_notes text,
  created_at timestamptz not null default now()
);
create index if not exists idx_error_reports_status on error_reports (status);

-- ---------- SERVER TIME (authoritative clock source) ----------
-- Lets the client compute the offset between a device's own clock
-- (which can drift or be misconfigured — a real risk for a
-- compliance-critical log) and this server's actual clock, then
-- correct every captured timestamp by that offset. Postgres's own
-- `now()` is already reliable and internet-time-synced at the OS
-- level — no external time API dependency needed.
create or replace function get_server_time()
returns timestamptz
language sql
stable
as $$ select now(); $$;

create table if not exists pending_exceptions (
  id uuid primary key default gen_random_uuid(),
  exception_type text not null check (exception_type in ('Holiday','December Break','Maintenance','Quarantine Closure','Other')),
  date_from date not null,
  date_to date not null,
  reason text,
  requested_by text not null,
  requested_by_id uuid references staff(id),
  created_at timestamptz not null default now(),
  constraint pending_valid_range check (date_to >= date_from)
);

-- ============================================================
-- ROW LEVEL SECURITY
-- No Supabase Auth login is used (PIN check happens in-app), so
-- RLS is enabled with open policies scoped to this app's tables.
-- Do not reuse this project's anon key for anything else.
-- ============================================================
alter table staff enable row level security;
alter table app_meta enable row level security;
alter table logbook_assignments enable row level security;
alter table ro_parameters enable row level security;
alter table ro_testers enable row level security;
alter table ro_water_quality enable row level security;
alter table machines enable row level security;
alter table equipment_downtime enable row level security;
alter table brushes enable row level security;
alter table brush_logs enable row level security;
alter table sterilization_cycles enable row level security;
alter table sterilizer_qa_tests enable row level security;
alter table instrument_maintenance enable row level security;
alter table housekeeping_logs enable row level security;
alter table temp_humidity_locations enable row level security;
alter table temp_humidity_logs enable row level security;
alter table instrument_handovers enable row level security;
alter table handover_items enable row level security;
alter table schedule_exceptions enable row level security;
alter table pending_exceptions enable row level security;

drop policy if exists "allow all - staff" on staff;
create policy "allow all - staff" on staff for all using (true) with check (true);
drop policy if exists "allow all - app_meta" on app_meta;
create policy "allow all - app_meta" on app_meta for all using (true) with check (true);
drop policy if exists "allow all - logbook_assignments" on logbook_assignments;
create policy "allow all - logbook_assignments" on logbook_assignments for all using (true) with check (true);
drop policy if exists "allow all - ro_parameters" on ro_parameters;
create policy "allow all - ro_parameters" on ro_parameters for all using (true) with check (true);
drop policy if exists "allow all - ro_testers" on ro_testers;
create policy "allow all - ro_testers" on ro_testers for all using (true) with check (true);
drop policy if exists "allow all - ro_water_quality" on ro_water_quality;
create policy "allow all - ro_water_quality" on ro_water_quality for all using (true) with check (true);
drop policy if exists "allow all - machines" on machines;
create policy "allow all - machines" on machines for all using (true) with check (true);
drop policy if exists "allow all - equipment_downtime" on equipment_downtime;
create policy "allow all - equipment_downtime" on equipment_downtime for all using (true) with check (true);
drop policy if exists "allow all - brushes" on brushes;
create policy "allow all - brushes" on brushes for all using (true) with check (true);
drop policy if exists "allow all - brush_logs" on brush_logs;
create policy "allow all - brush_logs" on brush_logs for all using (true) with check (true);
drop policy if exists "allow all - sterilization_cycles" on sterilization_cycles;
create policy "allow all - sterilization_cycles" on sterilization_cycles for all using (true) with check (true);
drop policy if exists "allow all - sterilizer_qa_tests" on sterilizer_qa_tests;
create policy "allow all - sterilizer_qa_tests" on sterilizer_qa_tests for all using (true) with check (true);
drop policy if exists "allow all - instrument_maintenance" on instrument_maintenance;
create policy "allow all - instrument_maintenance" on instrument_maintenance for all using (true) with check (true);
drop policy if exists "allow all - housekeeping_logs" on housekeeping_logs;
create policy "allow all - housekeeping_logs" on housekeeping_logs for all using (true) with check (true);
drop policy if exists "allow all - temp_humidity_locations" on temp_humidity_locations;
create policy "allow all - temp_humidity_locations" on temp_humidity_locations for all using (true) with check (true);
drop policy if exists "allow all - temp_humidity_logs" on temp_humidity_logs;
create policy "allow all - temp_humidity_logs" on temp_humidity_logs for all using (true) with check (true);
drop policy if exists "allow all - instrument_handovers" on instrument_handovers;
create policy "allow all - instrument_handovers" on instrument_handovers for all using (true) with check (true);
drop policy if exists "allow all - handover_items" on handover_items;
create policy "allow all - handover_items" on handover_items for all using (true) with check (true);
drop policy if exists "allow all - schedule_exceptions" on schedule_exceptions;
create policy "allow all - schedule_exceptions" on schedule_exceptions for all using (true) with check (true);
drop policy if exists "allow all - pending_exceptions" on pending_exceptions;
create policy "allow all - pending_exceptions" on pending_exceptions for all using (true) with check (true);
alter table dtr_records enable row level security;
drop policy if exists "allow all - dtr_records" on dtr_records;
create policy "allow all - dtr_records" on dtr_records for all using (true) with check (true);
alter table error_reports enable row level security;
drop policy if exists "allow all - error_reports" on error_reports;
create policy "allow all - error_reports" on error_reports for all using (true) with check (true);

-- ============================================================
-- SEED: your actual team
-- Everyone starts on the default PIN (0000, unchanged) — each person
-- personalizes their own PIN and security questions the first time
-- they log in, per the flow above.
-- ============================================================
insert into staff (name, pin, pin_changed, role, job_title, shift_start, shift_end) values
  ('Ralp',            '0000', false, 'superuser', 'Operating Room Nurse Manager',        null,     null),
  ('DX',              '0000', false, 'superuser', 'Clinical Support Services Manager',   null,     null),
  ('Anthony Canales', '0000', false, 'superuser', 'CSSD Coordinator',                    '07:00',  '15:00'),
  ('Joshua Mabilang', '0000', false, 'user',      'SPD Tech',                            '09:00',  '17:00'),
  ('John Guiapar',    '0000', false, 'user',      'SPD Tech',                            '09:00',  '17:00')
on conflict do nothing;

insert into machines (machine_id, label, machine_type, scheduled_hours_per_day, applicable_tests, qa_schedule_day) values
  ('AC-01', '250L Autoclave #1', 'autoclave', 24, '{BI,Dummy}', 'Monday'),
  ('AC-02', '250L Autoclave #2', 'autoclave', 24, '{BI,Dummy}', 'Monday'),
  ('AC-03', '24L Tabletop Autoclave', 'autoclave', 24, '{BI,Dummy}', 'Monday'),
  ('FS-01', 'Statim 5000 Flash Sterilizer', 'flash_sterilizer', 24, '{BI,Dummy}', 'Monday'),
  ('RO-01', 'CSSD RO Water System', 'ro', 24, '{}', null),
  ('AIRCON-01', 'Aircon Unit #1 (Autoclave Area)', 'facility_equipment', 24, '{}', null),
  ('AIRCON-02', 'Aircon Unit #2 (Sterile Instrument/Packs Storage)', 'facility_equipment', 24, '{}', null),
  ('US-01', 'Ultrasonic Machine', 'facility_equipment', 24, '{}', null),
  ('BI-INC-01', 'BI Incubator', 'facility_equipment', 24, '{}', null),
  ('SEALER-M-01', 'Sealer Pouch Machine (Manual)', 'facility_equipment', 24, '{}', null),
  ('SEALER-C-01', 'Sealer Pouch Machine (Conveyor)', 'facility_equipment', 24, '{}', null),
  ('PUMP-01', 'Water Pump', 'facility_equipment', 24, '{}', null),
  ('TANK-01', 'Water Tank', 'facility_equipment', 24, '{}', null)
on conflict do nothing;

-- ---------- audit_log (P1 identity + audit module) — append-only ----------
create table if not exists audit_log (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  actor_id uuid references staff(id),
  actor_name text not null,
  action text not null,
  target_type text,
  target_id text,
  target_label text,
  reason text,
  details jsonb
);
create index if not exists idx_audit_log_created on audit_log (created_at desc);
create index if not exists idx_audit_log_action on audit_log (action);
alter table audit_log enable row level security;
drop policy if exists "allow all - audit_log" on audit_log;
create policy "allow all - audit_log" on audit_log for all using (true) with check (true);
create or replace function audit_log_block_changes() returns trigger as $$
begin
  raise exception 'audit_log is append-only: % is not allowed', tg_op;
end;
$$ language plpgsql;
drop trigger if exists trg_audit_log_no_update on audit_log;
create trigger trg_audit_log_no_update before update on audit_log for each row execute function audit_log_block_changes();
drop trigger if exists trg_audit_log_no_delete on audit_log;
create trigger trg_audit_log_no_delete before delete on audit_log for each row execute function audit_log_block_changes();

-- ---------- INSTRUMENT MASTER INVENTORY (see migration_inventory_1.sql) ----------
-- ============================================================
-- INSTRUMENT MASTER INVENTORY — schema (Phase 1 + the tables later phases use)
-- Idempotent: safe to re-run. Nothing here changes or removes existing rows.
--
-- Ideas in one paragraph:
--   * instrument_models  = the catalog ("Cottle Osteotome 7mm")
--   * instruments        = each physical piece (own serial, own status, own cycle count)
--   * instrument_sets    = trays/sets, with an optional standard contents list
--   * instrument_events  = append-only history; a trigger applies each event to
--                          the instrument, so state and history cannot disagree
--   * discard requests, ultrasonic loads and the existing maintenance log all
--     write events through triggers, so one history shows everything.
-- ============================================================

-- ---------- app-generated numbers (server side, so no clashes even offline) ----------
create sequence if not exists instrument_seq;
create sequence if not exists instrument_set_seq;

-- ---------- who may edit the master besides superusers/admins ----------
-- A separate table (not a staff column) so the staff lockdown grants are untouched.
-- Changing it is PIN-confirmed and audit-logged in the app; like everything else
-- it is a screen-level rule until security stage 2.
create table if not exists inventory_editors (
  staff_id uuid primary key references staff(id),
  granted_by text not null,
  granted_at timestamptz not null default now()
);

-- ---------- CATALOG ----------
create table if not exists instrument_models (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  catalog_code text,            -- the manufacturer/catalog number staff used to type into "serial"
  specialty text,
  size_spec text,               -- "17cm, 6mm, sharp" etc. kept out of the name where possible
  photo_url text,
  notes text,
  active boolean not null default true,
  created_by text,
  created_at timestamptz not null default now()
);
create unique index if not exists uq_instrument_models_name_code
  on instrument_models (lower(name), coalesce(lower(catalog_code), ''));

-- ---------- SETS / TRAYS ----------
create table if not exists instrument_sets (
  id uuid primary key default gen_random_uuid(),
  set_code text unique,         -- OUR internal number, 'SET-0001', filled by trigger (this is what the QR label carries)
  name text not null,
  manufacturer_case_number text,-- the maker's number on the case, if there is one (not unique: it may be a model number)
  specialty text,
  status text not null default 'Active' check (status in ('Active','Out of service','Retired')),
  source text not null default 'Existing stock' check (source in ('MSC container','Purchased locally','Donated','Loaner','Existing stock')),
  source_note text,             -- donor, supplier, loaner owner ...
  received_on date,             -- null for existing stock whose arrival date is unknown
  notes text,
  created_by text not null,
  created_by_id uuid references staff(id),
  created_at timestamptz not null default now()
);
create index if not exists idx_instrument_sets_mcn on instrument_sets (lower(manufacturer_case_number));

-- what the set SHOULD contain (powers the count check at handover)
create table if not exists instrument_set_template (
  set_id uuid not null references instrument_sets(id) on delete cascade,
  model_id uuid not null references instrument_models(id),
  qty_expected integer not null check (qty_expected > 0),
  primary key (set_id, model_id)
);

-- ---------- INDIVIDUAL INSTRUMENTS ----------
create table if not exists instruments (
  id uuid primary key default gen_random_uuid(),
  model_id uuid not null references instrument_models(id),
  internal_code text unique,    -- OUR number, 'INS-000123', always assigned by the app (never changes)
  manufacturer_serial text,     -- what is engraved on it; null = "no serial number"
  status text not null default 'In service' check (status in
    ('In service','In cleaning','In repair','At vendor','Missing','Discard pending','Discarded','Voided','Returned to owner')),
  current_set_id uuid references instrument_sets(id),   -- null = not in a set
  loose_kind text check (loose_kind in ('Spare pouched','Loose')),  -- only meaningful while not in a set
  cycle_count integer not null default 0 check (cycle_count >= 0),
  prior_status text,            -- remembered while a discard is pending, so a rejection can restore it
  source text not null default 'Existing stock' check (source in ('MSC container','Purchased locally','Donated','Loaner','Existing stock')),
  source_note text,
  received_on date,             -- null for existing stock whose arrival date is unknown
  photo_url text,
  notes text,
  created_by text not null,
  created_by_id uuid references staff(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint instruments_inert_not_in_set check (status not in ('Discarded','Voided','Returned to owner') or current_set_id is null),
  constraint instruments_set_or_loose check (current_set_id is null or loose_kind is null)
);
-- the same engraved serial can't appear twice on the same model (catches catalog numbers typed as serials)
create unique index if not exists uq_instruments_model_serial on instruments (model_id, lower(manufacturer_serial)) where manufacturer_serial is not null;
create index if not exists idx_instruments_set on instruments (current_set_id);
create index if not exists idx_instruments_status on instruments (status);

-- ---------- HISTORY (append-only) ----------
create table if not exists instrument_events (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  instrument_id uuid references instruments(id),
  set_id uuid references instrument_sets(id),     -- the set it was in at the time, or the subject of a set-level event
  event_type text not null check (event_type in (
    'added_to_set','removed_from_set','status_change','ultrasonic','repair_out','repair_in',
    'maint_out','maint_in','missing','found','cycle','count_check',
    'discard_requested','discard_approved','discard_rejected','voided','edited','received','returned_to_owner')),
  to_status text check (to_status in ('In service','In cleaning','In repair','At vendor','Missing','Discard pending','Discarded','Voided','Returned to owner')),
  to_set_id uuid references instrument_sets(id),
  add_reason text check (add_reason in ('initial','replacement','additional')),   -- for added_to_set
  replaces_instrument_id uuid references instruments(id),                          -- for add_reason = 'replacement'
  actor_id uuid references staff(id),
  actor_name text not null,
  note text,
  ref_type text,                -- 'instrument_maintenance' | 'ultrasonic_load' | 'discard_request' | 'cycle'
  ref_id uuid,
  details jsonb,
  constraint instrument_events_subject check (instrument_id is not null or set_id is not null),
  constraint instrument_events_replacement check ((add_reason = 'replacement') = (replaces_instrument_id is not null))
);
create index if not exists idx_instrument_events_inst on instrument_events (instrument_id, created_at desc);
create index if not exists idx_instrument_events_set on instrument_events (set_id, created_at desc);

-- ---------- DISCARD APPROVAL ----------
create table if not exists instrument_discard_requests (
  id uuid primary key default gen_random_uuid(),
  instrument_id uuid not null references instruments(id),
  reason text not null,
  requested_by_id uuid references staff(id),
  requested_by_name text not null,
  requested_at timestamptz not null default now(),
  status text not null default 'Pending' check (status in ('Pending','Approved','Rejected')),
  decided_by_id uuid references staff(id),
  decided_by_name text,
  decided_at timestamptz,
  decision_note text,
  constraint discard_decided_fields check (status = 'Pending' or (decided_by_id is not null and decided_by_name is not null))
);
create unique index if not exists uq_discard_one_pending on instrument_discard_requests (instrument_id) where status = 'Pending';

-- ---------- ULTRASONIC (one row per load; items are sets or loose instruments) ----------
create table if not exists ultrasonic_loads (
  id uuid primary key default gen_random_uuid(),
  serial_number text unique,    -- 'UC-0001' like the other logbooks (client generated, offline-safe)
  machine_id text references machines(machine_id),
  started_at timestamptz not null default now(),
  duration_minutes integer check (duration_minutes is null or duration_minutes > 0),
  temperature_c numeric,
  solution text,
  remarks text,
  staff_id uuid references staff(id),
  staff_name text not null,
  created_at timestamptz not null default now()
);
create table if not exists ultrasonic_load_items (
  id uuid primary key default gen_random_uuid(),
  load_id uuid not null references ultrasonic_loads(id) on delete cascade,
  set_id uuid references instrument_sets(id),
  instrument_id uuid references instruments(id),
  constraint ultrasonic_item_one_target check ((set_id is not null)::int + (instrument_id is not null)::int = 1)
);

-- ---------- EXISTING MAINTENANCE LOG: link to the master + sharpening / vendor ----------
alter table instrument_maintenance add column if not exists instrument_id uuid references instruments(id);
alter table instrument_maintenance add column if not exists set_id uuid references instrument_sets(id);
alter table instrument_maintenance add column if not exists external boolean not null default false;
alter table instrument_maintenance add column if not exists vendor text;
alter table instrument_maintenance add column if not exists cost numeric(12,2);
alter table instrument_maintenance drop constraint if exists instrument_maintenance_action_out_check;
alter table instrument_maintenance add constraint instrument_maintenance_action_out_check check (action_out in (
  'For Physical / Functional Repair','For Rust Removal Soaking','For Ultrasonic Cleaning','For Lubrication','For Sharpening','Other'));

-- ============================================================
-- TRIGGERS
-- ============================================================

-- app-generated serials and set codes
create or replace function instruments_before_insert() returns trigger as $$
begin
  if new.current_set_id is not null then
    raise exception 'a new instrument starts outside any set; add it to a set with an added_to_set event';
  end if;
  new.internal_code := 'INS-' || lpad(nextval('instrument_seq')::text, 6, '0');
  new.manufacturer_serial := nullif(btrim(new.manufacturer_serial), '');
  if new.received_on is null and new.source <> 'Existing stock' then new.received_on := current_date; end if;
  return new;
end; $$ language plpgsql;
drop trigger if exists trg_instruments_before_insert on instruments;
create trigger trg_instruments_before_insert before insert on instruments for each row execute function instruments_before_insert();

create or replace function instruments_after_insert() returns trigger as $$
begin
  insert into instrument_events (instrument_id, event_type, actor_id, actor_name, note, details)
    values (new.id, 'received', new.created_by_id, new.created_by, new.source_note,
            jsonb_build_object('source', new.source, 'received_on', new.received_on, 'internal_code', new.internal_code));
  return new;
end; $$ language plpgsql;
drop trigger if exists trg_instruments_after_insert on instruments;
create trigger trg_instruments_after_insert after insert on instruments for each row execute function instruments_after_insert();

create or replace function instrument_sets_after_insert() returns trigger as $$
begin
  insert into instrument_events (set_id, event_type, actor_id, actor_name, note, details)
    values (new.id, 'received', new.created_by_id, new.created_by, new.source_note,
            jsonb_build_object('source', new.source, 'received_on', new.received_on, 'set_code', new.set_code));
  return new;
end; $$ language plpgsql;
drop trigger if exists trg_instrument_sets_after_insert on instrument_sets;
create trigger trg_instrument_sets_after_insert after insert on instrument_sets for each row execute function instrument_sets_after_insert();

create or replace function instrument_sets_before_insert() returns trigger as $$
begin
  if new.set_code is null or btrim(new.set_code) = '' then
    new.set_code := 'SET-' || lpad(nextval('instrument_set_seq')::text, 4, '0');
  end if;
  if new.received_on is null and new.source <> 'Existing stock' then new.received_on := current_date; end if;
  return new;
end; $$ language plpgsql;
drop trigger if exists trg_instrument_sets_before_insert on instrument_sets;
create trigger trg_instrument_sets_before_insert before insert on instrument_sets for each row execute function instrument_sets_before_insert();

-- events are append-only
create or replace function instrument_events_block_changes() returns trigger as $$
begin raise exception 'instrument_events is append-only: % is not allowed', tg_op; end; $$ language plpgsql;
drop trigger if exists trg_instrument_events_no_update on instrument_events;
create trigger trg_instrument_events_no_update before update on instrument_events for each row execute function instrument_events_block_changes();
drop trigger if exists trg_instrument_events_no_delete on instrument_events;
create trigger trg_instrument_events_no_delete before delete on instrument_events for each row execute function instrument_events_block_changes();

-- apply each event to the instrument it is about (state can only change through an event)
create or replace function instrument_event_apply() returns trigger as $$
declare cur instruments%rowtype; newstatus text;
begin
  if new.instrument_id is null then return new; end if;
  select * into cur from instruments where id = new.instrument_id for update;
  if cur.status in ('Discarded','Voided','Returned to owner') and new.event_type not in ('edited','count_check') then
    raise exception 'instrument % is % and can no longer change', cur.internal_code, cur.status;
  end if;
  if cur.status = 'Discard pending' and new.event_type not in
     ('discard_approved','discard_rejected','voided','edited','count_check') then
    raise exception 'instrument % has a discard pending; decide it first', cur.internal_code;
  end if;
  if new.to_status in ('Discard pending','Discarded','Voided','Returned to owner')
     and new.event_type not in ('discard_requested','discard_approved','voided','returned_to_owner') then
    raise exception 'status % can only be reached through its own flow', new.to_status;
  end if;

  newstatus := new.to_status;
  case new.event_type
    when 'added_to_set' then
      if new.to_set_id is null then raise exception 'added_to_set needs to_set_id'; end if;
      if new.add_reason is null then raise exception 'added_to_set needs add_reason (initial, replacement or additional)'; end if;
      if cur.current_set_id is not null and cur.current_set_id <> new.to_set_id then
        raise exception 'instrument % is already in another set; remove it first', cur.internal_code;
      end if;
      if new.add_reason = 'replacement' then
        -- the piece being replaced leaves the set in the same step; its own fate (repair, discard,
        -- missing) is recorded separately by the app
        if not exists (select 1 from instruments where id = new.replaces_instrument_id and current_set_id = new.to_set_id) then
          raise exception 'the instrument being replaced is not in that set';
        end if;
        update instruments set current_set_id = null, loose_kind = 'Loose' where id = new.replaces_instrument_id;
        insert into instrument_events (instrument_id, set_id, event_type, actor_id, actor_name, note, details)
          values (new.replaces_instrument_id, new.to_set_id, 'removed_from_set', new.actor_id, new.actor_name,
                  'replaced by ' || cur.internal_code, jsonb_build_object('replaced_by', cur.id));
      end if;
      update instruments set current_set_id = new.to_set_id, loose_kind = null where id = cur.id;
    when 'removed_from_set' then
      update instruments set current_set_id = null,
        loose_kind = coalesce(nullif(new.details->>'loose_kind',''), 'Loose') where id = cur.id;
    when 'returned_to_owner' then
      if cur.source <> 'Loaner' then raise exception 'only a loaner can be returned to its owner'; end if;
      update instruments set current_set_id = null, loose_kind = null where id = cur.id;
      newstatus := 'Returned to owner';
    when 'cycle' then
      update instruments set cycle_count = cycle_count + 1 where id = cur.id;
    when 'missing' then newstatus := 'Missing';
    when 'found' then newstatus := 'In service';
    when 'discard_requested' then
      update instruments set prior_status = cur.status where id = cur.id;
      newstatus := 'Discard pending';
    when 'discard_approved' then
      if cur.status <> 'Discard pending' then raise exception 'no discard is pending for %', cur.internal_code; end if;
      update instruments set current_set_id = null, loose_kind = null where id = cur.id;
      newstatus := 'Discarded';
    when 'discard_rejected' then
      if cur.status <> 'Discard pending' then raise exception 'no discard is pending for %', cur.internal_code; end if;
      newstatus := coalesce(cur.prior_status, 'In service');
      update instruments set prior_status = null where id = cur.id;
    when 'voided' then
      update instruments set current_set_id = null, loose_kind = null where id = cur.id;
      newstatus := 'Voided';
    else null;
  end case;
  if newstatus is not null then
    update instruments set status = newstatus where id = cur.id;
  end if;
  update instruments set updated_at = now() where id = cur.id;
  return new;
end; $$ language plpgsql;
drop trigger if exists trg_instrument_event_apply on instrument_events;
create trigger trg_instrument_event_apply after insert on instrument_events for each row execute function instrument_event_apply();

-- discard requests drive the events, and only a superuser may decide
create or replace function discard_request_after_insert() returns trigger as $$
declare cur_set uuid;
begin
  select current_set_id into cur_set from instruments where id = new.instrument_id;
  insert into instrument_events (instrument_id, set_id, event_type, actor_id, actor_name, note, ref_type, ref_id)
    values (new.instrument_id, cur_set, 'discard_requested', new.requested_by_id, new.requested_by_name, new.reason, 'discard_request', new.id);
  return new;
end; $$ language plpgsql;
drop trigger if exists trg_discard_after_insert on instrument_discard_requests;
create trigger trg_discard_after_insert after insert on instrument_discard_requests for each row execute function discard_request_after_insert();

create or replace function discard_request_before_insert() returns trigger as $$
begin
  -- who may ask: superusers, admins and ticked inventory editors
  if not exists (select 1 from staff s where s.id = new.requested_by_id and s.active
        and (s.role in ('superuser','admin') or exists (select 1 from inventory_editors e where e.staff_id = s.id))) then
    raise exception 'only a superuser, admin or inventory editor can request a discard';
  end if;
  return new;
end; $$ language plpgsql;
drop trigger if exists trg_discard_before_insert on instrument_discard_requests;
create trigger trg_discard_before_insert before insert on instrument_discard_requests for each row execute function discard_request_before_insert();

create or replace function discard_request_before_update() returns trigger as $$
declare is_su boolean;
begin
  if old.status <> 'Pending' then raise exception 'this discard request was already decided'; end if;
  if new.instrument_id <> old.instrument_id or new.reason <> old.reason then
    raise exception 'a discard request cannot be edited, only decided';
  end if;
  if new.status in ('Approved','Rejected') then
    select (role = 'superuser') into is_su from staff where id = new.decided_by_id;
    if not coalesce(is_su, false) then raise exception 'only a superuser can decide a discard'; end if;
    if new.decided_by_id = old.requested_by_id then raise exception 'the person who requested a discard cannot decide it'; end if;
    new.decided_at := coalesce(new.decided_at, now());
  end if;
  return new;
end; $$ language plpgsql;
drop trigger if exists trg_discard_before_update on instrument_discard_requests;
create trigger trg_discard_before_update before update on instrument_discard_requests for each row execute function discard_request_before_update();

create or replace function discard_request_after_update() returns trigger as $$
begin
  if old.status = 'Pending' and new.status in ('Approved','Rejected') then
    insert into instrument_events (instrument_id, event_type, actor_id, actor_name, note, ref_type, ref_id)
      values (new.instrument_id, case when new.status = 'Approved' then 'discard_approved' else 'discard_rejected' end,
              new.decided_by_id, new.decided_by_name, new.decision_note, 'discard_request', new.id);
  end if;
  return new;
end; $$ language plpgsql;
drop trigger if exists trg_discard_after_update on instrument_discard_requests;
create trigger trg_discard_after_update after update on instrument_discard_requests for each row execute function discard_request_after_update();

-- an ultrasonic load logs one event per instrument (a set expands to its current members)
create or replace function ultrasonic_item_to_events() returns trigger as $$
declare l ultrasonic_loads%rowtype; m record;
begin
  select * into l from ultrasonic_loads where id = new.load_id;
  if new.instrument_id is not null then
    insert into instrument_events (instrument_id, set_id, event_type, actor_id, actor_name, ref_type, ref_id, details)
      select i.id, i.current_set_id, 'ultrasonic', l.staff_id, l.staff_name, 'ultrasonic_load', l.id,
             jsonb_build_object('load', l.serial_number, 'machine', l.machine_id)
      from instruments i where i.id = new.instrument_id;
  else
    insert into instrument_events (set_id, event_type, actor_id, actor_name, ref_type, ref_id, details)
      values (new.set_id, 'ultrasonic', l.staff_id, l.staff_name, 'ultrasonic_load', l.id,
              jsonb_build_object('load', l.serial_number, 'machine', l.machine_id));
    for m in select id from instruments where current_set_id = new.set_id
             and status not in ('Discarded','Voided','Discard pending','Returned to owner') loop
      insert into instrument_events (instrument_id, set_id, event_type, actor_id, actor_name, ref_type, ref_id, details)
        values (m.id, new.set_id, 'ultrasonic', l.staff_id, l.staff_name, 'ultrasonic_load', l.id,
                jsonb_build_object('load', l.serial_number, 'machine', l.machine_id));
    end loop;
  end if;
  return new;
end; $$ language plpgsql;
drop trigger if exists trg_ultrasonic_item_events on ultrasonic_load_items;
create trigger trg_ultrasonic_item_events after insert on ultrasonic_load_items for each row execute function ultrasonic_item_to_events();

-- the existing maintenance log keeps working; when it names an instrument or set it also updates the master
create or replace function instrument_maintenance_to_events() returns trigger as $$
declare m record; going_out boolean; repairish boolean; ev text; st text; who text; whoid uuid;
begin
  if new.instrument_id is null and new.set_id is null then return new; end if;
  going_out := (tg_op = 'INSERT');
  if not going_out and not (old.status = 'Out' and new.status = 'Returned') then return new; end if;
  repairish := new.action_out in ('For Physical / Functional Repair','For Sharpening');
  if going_out then
    ev := case when repairish then 'repair_out' else 'maint_out' end;
    st := case when repairish then (case when new.external then 'At vendor' else 'In repair' end) else 'In cleaning' end;
    who := new.staff_name; whoid := new.staff_id;
  else
    ev := case when repairish then 'repair_in' else 'maint_in' end;
    st := 'In service';
    who := coalesce(new.returned_by_name, new.staff_name); whoid := coalesce(new.returned_by_id, new.staff_id);
  end if;
  for m in
    select i.id, i.current_set_id from instruments i
    where (i.id = new.instrument_id or (new.instrument_id is null and i.current_set_id = new.set_id))
      and (case
        -- one named instrument: allowed from any away/home state (e.g. in-house repair -> vendor)
        when new.instrument_id is not null then
          (going_out and i.status in ('In service','In cleaning','In repair','At vendor'))
          or (not going_out and i.status in ('In cleaning','In repair','At vendor'))
        -- a whole set: only touch pieces that are home (out) or that this kind of trip took away (back),
        -- so a piece already at the vendor is not dragged along by a set-level cleaning
        else (going_out and i.status = 'In service')
          or (not going_out and ((repairish and i.status in ('In repair','At vendor')) or (not repairish and i.status = 'In cleaning')))
      end)
  loop
    insert into instrument_events (instrument_id, set_id, event_type, to_status, actor_id, actor_name, note, ref_type, ref_id, details)
      values (m.id, coalesce(new.set_id, m.current_set_id), ev, st, whoid, who, new.remarks, 'instrument_maintenance', new.id,
              jsonb_build_object('action', new.action_out, 'vendor', new.vendor));
  end loop;
  return new;
end; $$ language plpgsql;
drop trigger if exists trg_maintenance_events on instrument_maintenance;
create trigger trg_maintenance_events after insert or update on instrument_maintenance for each row execute function instrument_maintenance_to_events();

-- ============================================================
-- ACCESS (same pattern as every other table; real per-table rules arrive with security stage 2)
-- ============================================================
do $$ declare t text; begin
  foreach t in array array['instrument_models','instrument_sets','instrument_set_template','instruments',
    'instrument_events','instrument_discard_requests','ultrasonic_loads','ultrasonic_load_items','inventory_editors'] loop
    execute format('alter table %I enable row level security', t);
    execute format('drop policy if exists "allow all - %s" on %I', t, t);
    execute format('create policy "allow all - %s" on %I for all using (true) with check (true)', t, t);
  end loop;
end $$;

-- ---------- Instrument Inventory part 2 (any-staff discard requests, Under inspection) ----------
alter table instruments drop constraint if exists instruments_status_check;
alter table instruments add constraint instruments_status_check check (status in
  ('In service','In cleaning','Under inspection','In repair','At vendor','Missing','Discard pending','Discarded','Voided','Returned to owner'));
alter table instrument_events drop constraint if exists instrument_events_to_status_check;
alter table instrument_events add constraint instrument_events_to_status_check check (to_status in
  ('In service','In cleaning','Under inspection','In repair','At vendor','Missing','Discard pending','Discarded','Voided','Returned to owner'));

alter table instrument_maintenance drop constraint if exists instrument_maintenance_action_out_check;
alter table instrument_maintenance add constraint instrument_maintenance_action_out_check check (action_out in (
  'For Physical / Functional Repair','For Rust Removal Soaking','For Ultrasonic Cleaning','For Lubrication','For Sharpening','For General Inspection','Other'));

create or replace function instrument_maintenance_to_events() returns trigger as $$
declare m record; going_out boolean; repairish boolean; inspect boolean; ev text; st text; who text; whoid uuid;
begin
  if new.instrument_id is null and new.set_id is null then return new; end if;
  going_out := (tg_op = 'INSERT');
  if not going_out and not (old.status = 'Out' and new.status = 'Returned') then return new; end if;
  repairish := new.action_out in ('For Physical / Functional Repair','For Sharpening');
  inspect := (new.action_out = 'For General Inspection');
  if going_out then
    ev := case when repairish then 'repair_out' else 'maint_out' end;
    st := case when repairish then (case when new.external then 'At vendor' else 'In repair' end) when inspect then 'Under inspection' else 'In cleaning' end;
    who := new.staff_name; whoid := new.staff_id;
  else
    ev := case when repairish then 'repair_in' else 'maint_in' end;
    st := 'In service';
    who := coalesce(new.returned_by_name, new.staff_name); whoid := coalesce(new.returned_by_id, new.staff_id);
  end if;
  for m in
    select i.id, i.current_set_id from instruments i
    where (i.id = new.instrument_id or (new.instrument_id is null and i.current_set_id = new.set_id))
      and (case
        -- one named instrument: allowed from any away/home state (e.g. in-house repair -> vendor)
        when new.instrument_id is not null then
          (going_out and i.status in ('In service','In cleaning','Under inspection','In repair','At vendor'))
          or (not going_out and i.status in ('In cleaning','Under inspection','In repair','At vendor'))
        -- a whole set: only touch pieces that are home (out) or that this kind of trip took away (back),
        -- so a piece already at the vendor is not dragged along by a set-level cleaning
        else (going_out and i.status = 'In service')
          or (not going_out and ((repairish and i.status in ('In repair','At vendor')) or (not repairish and i.status = (case when inspect then 'Under inspection' else 'In cleaning' end))))
      end)
  loop
    insert into instrument_events (instrument_id, set_id, event_type, to_status, actor_id, actor_name, note, ref_type, ref_id, details)
      values (m.id, coalesce(new.set_id, m.current_set_id), ev, st, whoid, who, new.remarks, 'instrument_maintenance', new.id,
              jsonb_build_object('action', new.action_out, 'vendor', new.vendor));
  end loop;
  return new;
end; $$ language plpgsql;

create or replace function discard_request_before_insert() returns trigger as $$
begin
  -- who may ask: any active staff member (department accounts excluded). Deciding stays with a different superuser.
  if not exists (select 1 from staff s where s.id = new.requested_by_id and s.active and s.role in ('superuser','admin','user')) then
    raise exception 'only active staff can request a discard';
  end if;
  return new;
end; $$ language plpgsql;

notify pgrst, 'reload schema';

-- ---------- Instrument Inventory part 3 (privileges per action) ----------
alter table app_meta add column if not exists inventory_permissions jsonb not null default '{}'::jsonb;

-- ---------- Instrument Inventory part 4 (Inventory encoder role) ----------
do $$
declare c text;
begin
  for c in select conname from pg_constraint
           where conrelid = 'staff'::regclass and contype = 'c'
             and pg_get_constraintdef(oid) ilike '%superuser%' and pg_get_constraintdef(oid) ilike '%role%'
  loop
    execute format('alter table staff drop constraint %I', c);
  end loop;
  alter table staff add constraint staff_role_check
    check (role in ('superuser','admin','user','department','inventory_encoder'));
end $$;

-- The account-creation function (installed by migration_security_1a) checks the role list too.
do $outer$
begin
  if to_regproc('create_staff_account') is not null then
    execute $fn$
create or replace function create_staff_account(
    p_name text, p_job_title text, p_role text,
    p_shift_start time default null, p_shift_end time default null,
    p_department text default null, p_department_other text default null,
    p_actor_id uuid default null, p_actor_pin text default null) returns jsonb
language plpgsql security definer set search_path = public, extensions as $f$
declare r text; new_id uuid;
begin
  if p_role is null or p_role not in ('superuser','admin','user','department','inventory_encoder') then
    return jsonb_build_object('result', 'invalid');
  end if;
  if p_role <> 'department' then
    r := staff_actor_is_superuser(p_actor_id, p_actor_pin);
    if r <> 'ok' then return jsonb_build_object('result', r); end if;
  end if;
  insert into staff (name, job_title, role, shift_start, shift_end, department, department_other, pin, pin_hash, pin_changed, active)
  values (trim(p_name), p_job_title, p_role, p_shift_start, p_shift_end, p_department, p_department_other,
          case when staff_plaintext_retired() then null else '0000' end, crypt('0000', gen_salt('bf', 8)), false, true)
  returning id into new_id;
  return jsonb_build_object('result', 'ok', 'id', new_id);
exception when unique_violation then
  return jsonb_build_object('result', 'name_taken');
end;
$f$;
    $fn$;
  end if;
end $outer$;

notify pgrst, 'reload schema';

-- ---------- Instrument Inventory part 5 (sealed / serial still to be read) ----------
alter table instruments add column if not exists serial_unread boolean not null default false;

-- ---------- Instrument Inventory part 6 (bundles, CURE asset serial, etched serial) ----------
create table if not exists instrument_bundles (
  id uuid primary key default gen_random_uuid(),
  asset_serial text not null,
  model_id uuid not null references instrument_models(id),
  pieces_expected integer check (pieces_expected is null or pieces_expected > 0),
  source text,
  source_note text,
  received_on date,
  notes text,
  created_by text,
  created_by_id uuid references staff(id),
  created_at timestamptz not null default now()
);
create unique index if not exists uq_instrument_bundles_asset on instrument_bundles (lower(asset_serial));
create index if not exists idx_instrument_bundles_model on instrument_bundles (model_id);

alter table instruments add column if not exists bundle_id uuid references instrument_bundles(id);
alter table instruments add column if not exists etched_serial text;
create index if not exists idx_instruments_bundle on instruments (bundle_id);
create index if not exists idx_instruments_serial on instruments (lower(manufacturer_serial));
create index if not exists idx_instruments_etched on instruments (lower(etched_serial));

drop index if exists uq_instruments_model_serial;

alter table instrument_bundles enable row level security;
drop policy if exists "allow all - instrument_bundles" on instrument_bundles;
create policy "allow all - instrument_bundles" on instrument_bundles for all using (true) with check (true);

notify pgrst, 'reload schema';
