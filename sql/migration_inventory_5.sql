-- ============================================================
-- Migration: Instrument Inventory, part 5: instruments already in circulation
-- Instruments sealed in a sterile pouch cannot have their engraved serial read
-- without opening the pouch. serial_unread = true marks "serial still to be read
-- when the pouch is next opened", so it is not confused with "no serial is printed".
-- Safe to re-run. Changes no existing rows.
-- ============================================================
alter table instruments add column if not exists serial_unread boolean not null default false;
notify pgrst, 'reload schema';
