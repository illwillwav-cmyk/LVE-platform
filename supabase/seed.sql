-- Local dev data only (npm run db:dev). db:test resets with no seed.
insert into public.labour_classes (name, cost_rate_cents, sort_order) values
  ('Technician', 4500, 0),
  ('Lead', 6000, 1);

update public.company_settings set
  company_name = 'Dev LV Co',
  default_material_markup_bp = 3000,
  default_labour_markup_bp = 5000,
  default_overhead_bp = 1000,
  default_tax_bp = 825,
  default_cable_waste_bp = 1000,
  default_labour_class_id = (select id from public.labour_classes where name = 'Technician');

insert into public.items (name, unit, measure, unit_cost_cents, labour_hours_per_unit, labour_class_id, device_type,
                          cable_kind, device_type_confirmed) values
  ('Dome camera', 'ea', 'count', 18950, 1.5, (select id from public.labour_classes where name = 'Technician'), 'camera', null, true),
  ('Cat6 plenum', 'ft', 'length', 18.5, 0.01, (select id from public.labour_classes where name = 'Technician'), 'cable', 'cat_copper', true);

insert into public.assemblies (name, category, device_type) values ('Camera drop', 'CCTV', 'camera');
insert into public.assembly_items (assembly_id, item_id, quantity, sort_order) values
  ((select id from public.assemblies where name = 'Camera drop'), (select id from public.items where name = 'Dome camera'), 1, 0),
  ((select id from public.assemblies where name = 'Camera drop'), (select id from public.items where name = 'Cat6 plenum'), 15, 1);
