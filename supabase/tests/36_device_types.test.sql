begin;
create extension if not exists pgtap with schema extensions;
select plan(29);

-- Smart layer stage 1: device type, cable kind, capacity and section fields. Revise and accept carry them,
-- Programming/labour dollars never reach what a supervisor reads (Review Focus 1 and 3), and confirming an item's
-- type fills untyped lines only in versions still open.

-- fixtures, as postgres: O = office, S = supervisor
\set o '00000000-0000-0000-0000-00000000000a'
\set s '00000000-0000-0000-0000-00000000000d'
\set cust '00000000-0000-0000-0000-0000000036f1'
\set prop '00000000-0000-0000-0000-0000000036f2'
\set icam '00000000-0000-0000-0000-0000000036c1'
\set ir '00000000-0000-0000-0000-0000000036c2'
\set iun '00000000-0000-0000-0000-0000000036c3'
\set lcam '00000000-0000-0000-0000-0000000036e1'
\set lprog '00000000-0000-0000-0000-0000000036e2'
\set lr '00000000-0000-0000-0000-0000000036e3'
insert into auth.users (id, email) values (:'o', 'o@example.test'), (:'s', 's@example.test');
insert into profiles (id, full_name, role) values (:'o', 'O', 'office'), (:'s', 'S', 'supervisor');
insert into customers (id, name, company_name) values (:'cust', 'Cust', 'Cust Co');
insert into properties (id, customer_id, street1, city) values (:'prop', :'cust', '1 Main St', 'Austin');
insert into items (id, name, unit_cost_cents, device_type, device_type_confirmed, jobber_id) values
  (:'icam', 'Cam', 1000, 'camera', true, 'J1'),
  (:'ir', 'Retyped cam', 2500, 'camera', true, null),
  (:'iun', 'Unconfirmed cam', 700, null, false, null);

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';

select throws_ok(format($$update items set ports = -1 where id = %L$$, :'icam'), '23514', null, 'a capacity number is never negative');

-- revise carries device types and section fields (Review Focus 3)
select create_estimate('R1', :'cust', :'prop');
select e.id as e1, e.current_version_id as v1, s.id as sec1 from estimates e
  join estimate_sections s on s.version_id = e.current_version_id where e.title = 'R1' \gset
update estimate_sections set kind = 'head_end', uses_existing_cabling = true where id = :'sec1';
insert into estimate_lines (id, version_id, section_id, sort_order, description, quantity, device_type)
  values ('00000000-0000-0000-0000-0000000036d1', :'v1', :'sec1', 1, 'Cam', 1, 'camera');
insert into estimate_lines (id, version_id, section_id, sort_order, description, quantity)
  values ('00000000-0000-0000-0000-0000000036d2', :'v1', :'sec1', 2, 'Drop', 1);
insert into estimate_line_components (line_id, description, quantity_per, unit_cost_cents, labour_hours_per_unit, device_type, cable_kind)
  values ('00000000-0000-0000-0000-0000000036d2', 'Cat6', 15, 18.5, 0.01, 'cable', 'cat_copper');
update estimate_versions set locked_at = now() where id = :'v1';
select revise_estimate(:'e1') as v2 \gset
select results_eq(format($$select kind::text, uses_existing_cabling, door_hardware_by_others from estimate_sections where version_id = %L$$, :'v2'),
  $$values ('head_end'::text, true, false)$$, 'revise carries device types and section fields: the section');
select results_eq(format($$select description, device_type::text, cable_kind::text from estimate_lines where version_id = %L order by sort_order$$, :'v2'),
  $$values ('Cam'::text, 'camera'::text, null::text), ('Drop', null, null)$$, 'revise carries device types and section fields: the lines');
select results_eq(format($$select c.device_type::text, c.cable_kind::text from estimate_line_components c
  join estimate_lines l on l.id = c.line_id where l.version_id = %L$$, :'v2'),
  $$values ('cable'::text, 'cat_copper'::text)$$, 'revise carries device types and section fields: the component');

-- an accepted job with a camera line, a Programming/labour line with a unit cost, and a camera line retyped later
select create_estimate('A1', :'cust', :'prop');
select e.id as ea, e.current_version_id as va, s.id as seca from estimates e
  join estimate_sections s on s.version_id = e.current_version_id where e.title = 'A1' \gset
insert into estimate_lines (id, version_id, section_id, sort_order, item_id, description, quantity, unit_cost_cents, device_type) values
  (:'lcam', :'va', :'seca', 1, :'icam', 'Cam', 2, 1000, 'camera'),
  (:'lprog', :'va', :'seca', 2, null, 'Programming', 1, 3000, 'programming_labour'),
  (:'lr', :'va', :'seca', 3, :'ir', 'Retyped cam', 1, 2500, 'camera');
select accept_estimate_to_job(:'ea', '{}', 9000,
  format('[{"section_id":"%s","material_cost_cents":9000,"labour_cost_cents":0,"labour_hours":1,"overhead_cents":0,"material_sell_cents":9000,"labour_sell_cents":0,"sell_cents":9000,"labour_material_cost_cents":3000,"labour_material_sell_cents":3000}]', :'seca')::jsonb,
  format('[{"section_id":"%1$s","item_id":"%2$s","description":"Cam","unit":"ea","quantity":2,"sort_order":1,"device_type":"camera","cable_kind":null},
           {"section_id":"%1$s","item_id":null,"description":"Programming","unit":"ea","quantity":1,"sort_order":2,"device_type":"programming_labour"},
           {"section_id":"%1$s","item_id":"%3$s","description":"Retyped cam","unit":"ea","quantity":1,"sort_order":3,"device_type":"camera"}]',
         :'seca', :'icam', :'ir')::jsonb);
select id as ja from jobs where estimate_id = :'ea' \gset
select results_eq(format($$select description, device_type::text, cable_kind::text from job_materials where job_id = %L order by sort_order$$, :'ja'),
  $$values ('Cam'::text, 'camera'::text, null::text), ('Retyped cam', 'camera', null)$$, 'create_job copies device type onto job materials');
select is((select count(*)::int from job_materials where job_id = :'ja' and device_type = 'programming_labour'), 0,
  'no programming_labour row in job_materials');

-- today's callers still accept: a baseline without the two new keys
select create_estimate('A2', :'cust', :'prop');
select e.id as eb, s.id as secb from estimates e join estimate_sections s on s.version_id = e.current_version_id where e.title = 'A2' \gset
select accept_estimate_to_job(:'eb', '{}', 1000,
  format('[{"section_id":"%s","material_cost_cents":600,"labour_cost_cents":200,"labour_hours":8,"overhead_cents":0,"material_sell_cents":750,"labour_sell_cents":250,"sell_cents":1000}]', :'secb')::jsonb,
  '[]'::jsonb);
select results_eq(format($$select b.labour_material_cost_cents, b.labour_material_sell_cents from job_baseline b join jobs j on j.id = b.job_id
  where j.estimate_id = %L$$, :'eb'), $$values (0::bigint, 0::bigint)$$, 'today''s callers still accept');

-- confirming fills untyped lines in an open version only: a draft line and component, and a locked version's line
select create_estimate('D1', :'cust', :'prop');
select e.current_version_id as vd, s.id as secd from estimates e join estimate_sections s on s.version_id = e.current_version_id where e.title = 'D1' \gset
insert into estimate_lines (id, version_id, section_id, sort_order, item_id, description, quantity) values
  ('00000000-0000-0000-0000-0000000036a4', :'vd', :'secd', 1, :'iun', 'Unconfirmed cam', 1),
  ('00000000-0000-0000-0000-0000000036a5', :'vd', :'secd', 2, null, 'Assembly', 1);
insert into estimate_line_components (id, line_id, item_id, description, quantity_per, unit_cost_cents, labour_hours_per_unit)
  values ('00000000-0000-0000-0000-0000000036a6', '00000000-0000-0000-0000-0000000036a5', :'iun', 'Unconfirmed cam', 1, 700, 0);
select create_estimate('D2', :'cust', :'prop');
select e.current_version_id as vl, s.id as secl from estimates e join estimate_sections s on s.version_id = e.current_version_id where e.title = 'D2' \gset
insert into estimate_lines (id, version_id, section_id, sort_order, item_id, description, quantity)
  values ('00000000-0000-0000-0000-0000000036a7', :'vl', :'secl', 1, :'iun', 'Unconfirmed cam', 1);
update estimate_versions set locked_at = now() where id = :'vl';
update items set device_type = 'camera', device_type_confirmed = true where id = :'iun';
select is((select device_type::text from estimate_lines where id = '00000000-0000-0000-0000-0000000036a4'), 'camera',
  'confirming fills untyped lines in an open version only: the draft line');
select is((select device_type::text from estimate_line_components where id = '00000000-0000-0000-0000-0000000036a6'), 'camera',
  'confirming fills untyped lines in an open version only: the draft component');
select is((select device_type::text from estimate_lines where id = '00000000-0000-0000-0000-0000000036a7'), null,
  'confirming fills untyped lines in an open version only: the locked line stays');

-- the Jobber import never overwrites a device type
select import_jobber_items('[{"jobber_id":"J1","name":"Renamed","description":"","category":"","unit_cost_cents":5}]'::jsonb);
select results_eq(format($$select device_type::text, device_type_confirmed from items where id = %L$$, :'icam'),
  $$values ('camera'::text, true)$$, 'the Jobber import never overwrites a device type');

-- as S: a Programming/labour line with a unit cost adds nothing a supervisor reads (Review Focus 1)
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000d","role":"authenticated"}';
select is((select material_cost_cents from job_budget(:'ja') where section_id is not null), 6000::bigint,
  'a Programming/labour line with a unit cost adds nothing a supervisor reads: job_budget');
select is_empty($$select 1 from information_schema.routines r join information_schema.parameters p on p.specific_name = r.specific_name
  where r.routine_schema = 'public' and r.routine_name = 'job_budget' and p.parameter_name = 'material_sell_cents'$$,
  'job_budget returns no material sell: it carries overhead, which with the markup gives the overhead % away');
select results_eq(format($$select x->>'id' from jsonb_array_elements(job_bom(%L)->'lines') x order by 1$$, :'ea'),
  format($$values (%L::text), (%L::text)$$, :'lcam', :'lr'),
  'a Programming/labour line with a unit cost adds nothing a supervisor reads: job_bom');

-- a line retyped to Programming/labour after accept leaves the BOM
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
update items set device_type = 'programming_labour' where id = :'ir';
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000d","role":"authenticated"}';
select is_empty(format($$select 1 from jsonb_array_elements(job_bom(%L)->'lines') x where x->>'item_id' = %L$$, :'ea', :'ir'),
  'a line retyped to Programming/labour after accept leaves the BOM');

-- an assembly typed Programming/labour keeps its real parts on the BOM; its Programming/labour component leaves it
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select create_estimate('A3', :'cust', :'prop');
select e.id as ec, e.current_version_id as vc, s.id as secc from estimates e
  join estimate_sections s on s.version_id = e.current_version_id where e.title = 'A3' \gset
insert into estimate_lines (id, version_id, section_id, sort_order, description, quantity, device_type)
  values ('00000000-0000-0000-0000-0000000036f7', :'vc', :'secc', 1, 'Setup kit', 1, 'programming_labour');
insert into estimate_line_components (id, line_id, description, quantity_per, unit_cost_cents, labour_hours_per_unit, device_type) values
  ('00000000-0000-0000-0000-0000000036f8', '00000000-0000-0000-0000-0000000036f7', 'Patch cord', 2, 500, 0, 'cable'),
  ('00000000-0000-0000-0000-0000000036f9', '00000000-0000-0000-0000-0000000036f7', 'Programming', 1, 3000, 0, 'programming_labour');
select accept_estimate_to_job(:'ec', '{}', 4000,
  format('[{"section_id":"%s","material_cost_cents":4000,"labour_cost_cents":0,"labour_hours":0,"overhead_cents":0,"material_sell_cents":4000,"labour_sell_cents":0,"sell_cents":4000,"labour_material_cost_cents":3000,"labour_material_sell_cents":3000}]', :'secc')::jsonb,
  '[]'::jsonb);
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000d","role":"authenticated"}';
select results_eq(format($$select x->>'id' from jsonb_array_elements(job_bom(%L)->'lines') x$$, :'ec'),
  $$values ('00000000-0000-0000-0000-0000000036f7'::text)$$, 'an assembly typed Programming/labour stays on the BOM');
select results_eq(format($$select x->>'description' from jsonb_array_elements(job_bom(%L)->'components') x$$, :'ec'),
  $$values ('Patch cord'::text)$$, 'its real parts stay; its Programming/labour component leaves');

-- confirming a type finds lines and components by item_id through an index
select has_index('public', 'estimate_lines', 'estimate_lines_item_id', 'estimate_lines has an item_id index');

-- Programming/labour prices are office only (Owner answer 4; Review Focus 1)
reset role;
\set ip '00000000-0000-0000-0000-0000000036a1'
\set ic '00000000-0000-0000-0000-0000000036a2'
\set iu '00000000-0000-0000-0000-0000000036a3'
\set a  '00000000-0000-0000-0000-0000000036b1'
insert into items (id, name, unit_cost_cents, device_type, device_type_confirmed) values
  (:'ip', 'Programming', 4321, 'programming_labour', true),
  (:'ic', 'Dome camera X', 1234, 'camera', true),
  (:'iu', 'Panel programming', 999, null, false);
insert into assemblies (id, name) values (:'a', 'Camera with setup');
insert into assembly_items (assembly_id, item_id, quantity) values (:'a', :'ip', 1), (:'a', :'ic', 1);
select is_empty($$select policyname from pg_policies where schemaname = 'public' and tablename = 'items'
  and cmd in ('SELECT','ALL') and coalesce(qual,'') ~ '(is_supervisor|can_see_prices)' and coalesce(qual,'') !~ 'programming_labour'$$,
  'every supervisor arm on items excludes Programming/labour');
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000d","role":"authenticated"}';
select is_empty(format($$select unit_cost_cents from items where id = %L$$, :'ip'), 'supervisor: no row, so no price, for a Programming/labour item');
select is_empty($$select 1 from items where device_type = 'programming_labour'$$, 'supervisor: no Programming/labour row at all');
select is((select unit_cost_cents from items where id = :'ic'), 1234::numeric(12,4), 'supervisor still reads other items and their cost');
select is((select count(*)::int from assembly_items where assembly_id = :'a'), 2, 'supervisor: assembly rows stay (they carry no price)');
select results_eq(format($$select i.id from assembly_items ai join items i on i.id = ai.item_id where ai.assembly_id = %L$$, :'a'),
  format($$values (%L::uuid)$$, :'ic'), 'supervisor: an assembly join reaches only the other item');
select is((select count(*)::int from items where id = :'iu'), 1, 'accepted gap: an unconfirmed null-type item stays readable until confirmed');
select throws_ok($$select * from import_jobber_items('[]'::jsonb)$$, '42501', null, 'supervisor: the Jobber import is office only');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select is((select unit_cost_cents from items where id = :'ip'), 4321::numeric(12,4), 'the office still reads it');
update items set device_type = 'camera' where id = :'ip';
update items set device_type = 'programming_labour' where id = :'ic';
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000d","role":"authenticated"}';
select is((select count(*)::int from items where id = :'ip'), 1, 'retyped away from Programming/labour: the row comes back');
select is((select count(*)::int from items where id = :'ic'), 0, 'retyped to Programming/labour: the row disappears');

select * from finish();
rollback;
