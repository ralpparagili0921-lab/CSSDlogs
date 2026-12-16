-- ============================================================
-- Migration: Instrument Inventory, part 3
-- Lets a superuser choose, per action, who may do it (any staff / inventory
-- editors / superuser only) from Admin > Inventory privileges.
-- Safe to re-run. Empty = every action keeps its default.
-- ============================================================
alter table app_meta add column if not exists inventory_permissions jsonb not null default '{}'::jsonb;
notify pgrst, 'reload schema';
