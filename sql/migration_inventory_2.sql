-- ============================================================
-- Migration: Instrument Inventory, part 2
--  1. any staff member may request a discard ("damaged, can't be repaired"). A different
--     superuser still has to approve it (unchanged).
--  2. a new "Under inspection" status and a "For General Inspection" maintenance action.
-- Safe to re-run. Changes no existing rows.
-- ============================================================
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
