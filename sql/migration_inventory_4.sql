-- ============================================================
-- Migration: Instrument Inventory, part 4: the "Inventory encoder" role
-- A data-entry account that can open ONLY the Instrument Inventory module
-- (receive a set, receive an instrument, add pieces, fill in serials, set the
-- storage label). Created in Admin like any other account.
-- Safe to re-run. Changes no existing rows.
-- ============================================================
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
