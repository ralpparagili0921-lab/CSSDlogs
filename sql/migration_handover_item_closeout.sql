-- ============================================================
-- Migration: lets a superuser CLOSE OUT a handover item that was already
-- dealt with outside the app (for example, returned before the release
-- buttons worked on PCs). The item stops alarming and stops counting as open,
-- but it is NOT recorded as released: the real release time stays empty,
-- so turnaround reports are not distorted. Who, when and why are kept.
-- Safe to re-run. Changes no existing rows.
-- ============================================================
alter table handover_items add column if not exists closed_out_at timestamptz;
alter table handover_items add column if not exists closed_out_by_id uuid references staff(id);
alter table handover_items add column if not exists closed_out_by_name text;
alter table handover_items add column if not exists closed_out_reason text;
notify pgrst, 'reload schema';
