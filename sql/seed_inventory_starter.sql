-- ============================================================
-- Starter data for the Instrument Master Inventory.
-- Run AFTER migration_inventory_1.sql. Safe to re-run (a set that already
-- exists by name is skipped).
--
-- Loads 2 sets from the old Google Form sheet:
--   Daniel Rib Harvest Instruments Set   (11 pieces)
--   Cleft and Palate Repair Instruments Set (19 pieces)
-- The Rhinoplasty sets are NOT loaded (to be redone).
--
-- Notes on what was cleaned:
--   * The sheet's "serial" column held catalog codes, several shared by different
--     instruments, so they are stored as the model's catalog code. Every piece has
--     its own internal code (INS-...) and a blank manufacturer serial to fill in.
--   * Spelling fixed (e.g. Respatory -> Raspatory, Langenback -> Langenbeck).
--   * Parker Langenbeck was quantity 2, so it is 2 pieces.
--   * Dingman Mouth Gag appeared twice in the cleft set ("with 3 blades" and
--     "set with 3 blades", same code); loaded once. Correct it if it is really 2.
--   * The cleft set's case number was just "1" in the sheet, so it is left blank.
-- ============================================================

do $$
declare s_id uuid; r record; m_id uuid; i_id uuid; k int;
begin
  if exists (select 1 from instrument_sets where name = 'Daniel Rib Harvest Instruments Set') then
    raise notice 'Starter set Daniel Rib Harvest Instruments Set already exists - skipped';
    return;
  end if;
  insert into instrument_sets (name, manufacturer_case_number, specialty, source, created_by, notes)
    values ('Daniel Rib Harvest Instruments Set', 'NM-DI-788102', 'Rib harvest', 'Existing stock', 'Starter import',
            'Loaded from the Google Form sheet. Catalog codes are on the models; real engraved serials are still to be recorded.')
    returning id into s_id;
  for r in select * from (values
      ('Russian Tissue Forceps 15cm', 'NMD020158', 1),
      ('Strandell Stille Retractor 6x15mm, 17cm', 'NM-DI-788206', 1),
      ('Flexible Neck Retractor 3 Prongs, 8mm Tip, 17cm', 'NM-DI-7871011', 1),
      ('Parker Langenbeck (US Army) Retractor 21cm, Double Ended', 'NM-DI-789056', 2),
      ('Daniel Raspatory 17.5cm, 6mm, Sharp, Slightly Curved', 'NM-DI-788350', 1),
      ('Daniel Raspatory 17.5cm, 6mm, Sharp, Medium Curved', 'NM-DI-788350', 1),
      ('Daniel Raspatory 17.5cm, 6mm, Sharp, Strong Curved', 'NM-DI-788350', 1),
      ('Daniel Rib Raspatory Right 17cm, 5mm', 'NM-DI-788351', 1),
      ('Daniel Rib Raspatory Left 17cm, 5mm', 'NM-DI-788351', 1),
      ('Daniel Raspatory 21.5cm, Double Ended, 4mm, Sharp/Abrasive', 'NM-DI-788348', 1)
    ) as t(name, code, qty)
  loop
    insert into instrument_models (name, catalog_code, specialty) values (r.name, r.code, 'Rib harvest')
      on conflict (lower(name), coalesce(lower(catalog_code), '')) do nothing;
    select id into m_id from instrument_models
      where lower(name) = lower(r.name) and coalesce(lower(catalog_code), '') = coalesce(lower(r.code), '');
    insert into instrument_set_template (set_id, model_id, qty_expected) values (s_id, m_id, r.qty)
      on conflict (set_id, model_id) do update set qty_expected = instrument_set_template.qty_expected + excluded.qty_expected;
    for k in 1..r.qty loop
      insert into instruments (model_id, source, created_by, notes)
        values (m_id, 'Existing stock', 'Starter import', 'Real serial not yet recorded')
        returning id into i_id;
      insert into instrument_events (instrument_id, set_id, event_type, to_set_id, add_reason, actor_name, note)
        values (i_id, s_id, 'added_to_set', s_id, 'initial', 'Starter import', 'Starter data');
    end loop;
  end loop;
end $$;

do $$
declare s_id uuid; r record; m_id uuid; i_id uuid; k int;
begin
  if exists (select 1 from instrument_sets where name = 'Cleft and Palate Repair Instruments Set') then
    raise notice 'Starter set Cleft and Palate Repair Instruments Set already exists - skipped';
    return;
  end if;
  insert into instrument_sets (name, manufacturer_case_number, specialty, source, created_by, notes)
    values ('Cleft and Palate Repair Instruments Set', null, 'Cleft & palate', 'Existing stock', 'Starter import',
            'Loaded from the Google Form sheet. Catalog codes are on the models; real engraved serials are still to be recorded.')
    returning id into s_id;
  for r in select * from (values
      ('Dingman Mouth Gag with 3 Blades', 'NM-DI-789610', 1),
      ('Adson Dressing Forceps', 'NM-DI-786304', 1),
      ('Iris Supercut Scissors, Curved 11.5cm', 'NM-DI-786233', 1),
      ('Iris Supercut Scissors, Straight 11.5cm', 'NM-DI-788369', 1),
      ('Ragnell Kilner Scissors, Curved 13cm', 'NM-DI-786227', 1),
      ('Kelly Dissecting Supercut Plus Scissors, Curved 16cm, TC', 'NM-DI-788371', 1),
      ('Metzenbaum Scissors, Curved 18cm, TC', 'NM-DI-786244', 1),
      ('Crile Wood Needle Holder 15cm, TC', 'NM-DI-786253', 1),
      ('Blocksma Cleft Palate Hook 3mm, 2 Prongs, 18cm', '9823675', 1),
      ('Cleft Palate Raspatory #1 Left 14cm', 'NMD020181', 1),
      ('Cleft Palate Raspatory #1 Right 14cm', 'NMD020181', 1),
      ('Kahre Cleft Palate Raspatory 17cm', '9823676', 1),
      ('McIndoe Cleft Palate Raspatory 16.5cm', '9823677', 1),
      ('Muco-Periosteal Retractor 19cm', '9823678', 1),
      ('Wang Cleft Palate Elevator 15.5cm', '9823679', 1),
      ('Wang Cleft Palate Elevator 18cm, Right', '9823680', 1),
      ('Wang Cleft Palate Elevator 18cm, Left', '9823680', 1),
      ('Wang Cleft Palate Elevator 18cm, Right-Angled', '9823681', 1),
      ('Wang Cleft Palate Elevator 18cm, Left-Angled', '9823681', 1)
    ) as t(name, code, qty)
  loop
    insert into instrument_models (name, catalog_code, specialty) values (r.name, r.code, 'Cleft & palate')
      on conflict (lower(name), coalesce(lower(catalog_code), '')) do nothing;
    select id into m_id from instrument_models
      where lower(name) = lower(r.name) and coalesce(lower(catalog_code), '') = coalesce(lower(r.code), '');
    insert into instrument_set_template (set_id, model_id, qty_expected) values (s_id, m_id, r.qty)
      on conflict (set_id, model_id) do update set qty_expected = instrument_set_template.qty_expected + excluded.qty_expected;
    for k in 1..r.qty loop
      insert into instruments (model_id, source, created_by, notes)
        values (m_id, 'Existing stock', 'Starter import', 'Real serial not yet recorded')
        returning id into i_id;
      insert into instrument_events (instrument_id, set_id, event_type, to_set_id, add_reason, actor_name, note)
        values (i_id, s_id, 'added_to_set', s_id, 'initial', 'Starter import', 'Starter data');
    end loop;
  end loop;
end $$;
