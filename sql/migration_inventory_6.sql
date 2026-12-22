-- ============================================================
-- Instrument Inventory part 6: bundles and the three numbers on an instrument.
--   1. CURE asset serial  = assigned by CURE staff to a whole bundle (e.g. 7 needle holders)  -> instrument_bundles.asset_serial
--   2. Engraved serial    = on the instrument itself (several pieces of a bundle may share one) -> instruments.manufacturer_serial
--   3. Etched serial      = a second number etched on some instruments                         -> instruments.etched_serial
-- A bundle is a group of pieces of ONE instrument model that arrived together. Each piece is still tracked on its own.
-- The old rule "same model + same engraved serial = duplicate" is removed, because pieces of a bundle can share a number.
-- Safe to re-run. Changes no existing rows.
-- ============================================================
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
