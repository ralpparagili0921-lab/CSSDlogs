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

notify pgrst, 'reload schema';
