begin;
create extension if not exists pgtap with schema extensions;
select plan(94);

-- fixtures, as postgres. Generated ids are captured with \gset; inside $$ strings they go in through format(%L).
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'o@example.test'),
  ('00000000-0000-0000-0000-00000000000b', 't@example.test');
insert into profiles (id, full_name, role) values
  ('00000000-0000-0000-0000-00000000000a', 'O', 'office'),
  ('00000000-0000-0000-0000-00000000000b', 'T', 'tech');
insert into customers (id, name) values ('00000000-0000-0000-0000-0000000000c1', 'Cust');
insert into properties (id, customer_id, street1) values
  ('00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-0000000000c1', '1 A St');
insert into labour_classes (id, name, cost_rate_cents, is_active) values
  ('00000000-0000-0000-0000-0000000000a1', 'Technician', 4500, true),
  ('00000000-0000-0000-0000-0000000000a2', 'Old', 1000, false);
update company_settings set default_material_markup_bp = 3000, default_labour_markup_bp = 5000,
  default_overhead_bp = 1000, default_tax_bp = 825, default_cable_waste_bp = 1000,
  default_labour_class_id = '00000000-0000-0000-0000-0000000000a1';
insert into items (id, name, unit_cost_cents, labour_hours_per_unit, labour_class_id) values
  ('00000000-0000-0000-0000-0000000000d1', 'Dome camera', 18950, 1.5, '00000000-0000-0000-0000-0000000000a1'),
  ('00000000-0000-0000-0000-0000000000d2', 'Cat6 plenum', 18.5, 0.01, '00000000-0000-0000-0000-0000000000a1'),
  ('00000000-0000-0000-0000-0000000000d3', 'Line-only item', 1, 0, null),
  ('00000000-0000-0000-0000-0000000000d4', 'Component-only item', 1, 0, null);
insert into assemblies (id, name) values ('00000000-0000-0000-0000-0000000000e1', 'Camera drop');
insert into assembly_items (assembly_id, item_id, quantity) values
  ('00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-0000000000d1', 1),
  ('00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-0000000000d2', 15);
-- a full component row for line L1 (id 101); line L2 (id 102) is never saved
create temp table comp_rows as select * from (values
  ('00000000-0000-0000-0000-000000000201'::uuid, '00000000-0000-0000-0000-0000000000d1'::uuid, 'Dome camera', 1::numeric, 18950::numeric, 1.5::numeric, 1::float8),
  ('00000000-0000-0000-0000-000000000202'::uuid, '00000000-0000-0000-0000-0000000000d2'::uuid, 'Cat6 plenum', 15::numeric, 18.5::numeric, 0.01::numeric, 2::float8)
) as c(id, item_id, description, quantity_per, unit_cost_cents, labour_hours_per_unit, sort_order);
grant select on comp_rows to authenticated;

-- as O
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select lives_ok($$select create_estimate('First', '00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000f1')$$);
select lives_ok($$select create_estimate('Second', '00000000-0000-0000-0000-0000000000c1')$$, 'site is optional');
select id as e1 from estimates where title = 'First' \gset
select id as v1 from estimate_versions where estimate_id = :'e1' \gset
select id as s1 from estimate_sections where version_id = :'v1' \gset
select cmp_ok((select estimate_number from estimates where title = 'First'), '>=', 1001);
select is((select estimate_number from estimates where title = 'Second'),
          (select estimate_number + 1 from estimates where title = 'First'), 'numbers run in sequence');
select results_eq(format($$select version_no, material_markup_bp, labour_markup_bp, overhead_bp, tax_bp, cable_waste_bp, locked_at is null
                    from estimate_versions where estimate_id = %L$$, :'e1'), $$values (1, 3000, 5000, 1000, 825, 1000, true)$$);
select results_eq(format($$select tax_labour, default_labour_class_id from estimate_versions where id = %L$$, :'v1'),
                  $$values (false, '00000000-0000-0000-0000-0000000000a1'::uuid)$$, 'tax-labour and default class from settings');
select results_eq(format($$select cost_rate_cents from estimate_labour_rates where version_id = %L$$, :'v1'), $$values (4500)$$, 'active classes only');
select results_eq(format($$select name from estimate_sections where version_id = %L$$, :'v1'), $$values ('General')$$);
select is((select current_version_id from estimates where id = :'e1'), :'v1'::uuid, 'current version set');
select throws_ok($$select create_estimate('No customer')$$, '23514');

select lives_ok(format($$select add_assembly_line(%L, %L)$$,
  jsonb_build_object('id', '00000000-0000-0000-0000-000000000101', 'created_at', now(), 'version_id', :'v1', 'section_id', :'s1',
    'sort_order', 1, 'item_id', null, 'assembly_id', '00000000-0000-0000-0000-0000000000e1', 'takeoff_item_id', null,
    'description', 'Camera drop', 'unit', 'ea', 'measure', 'count', 'quantity', 4, 'run_count', null, 'drop_per_run', null,
    'waste_bp', null, 'unit_cost_cents', 0, 'labour_hours_per_unit', 0, 'labour_class_id', null, 'labour_rate_cents', null,
    'material_markup_bp', null, 'labour_markup_bp', null),
  (select jsonb_agg(to_jsonb(c) || jsonb_build_object('created_at', now(), 'line_id', '00000000-0000-0000-0000-000000000101',
     'unit', 'ea', 'labour_class_id', '00000000-0000-0000-0000-0000000000a1')) from comp_rows c)));
select is((select count(*)::int from estimate_line_components where line_id = '00000000-0000-0000-0000-000000000101'), 2,
          'line saved with the component rows it was given');
select throws_ok(format($$select add_assembly_line(%L, %L)$$,
  jsonb_build_object('id', '00000000-0000-0000-0000-000000000102', 'created_at', now(), 'version_id', :'v1', 'section_id', :'s1',
    'sort_order', 2, 'assembly_id', '00000000-0000-0000-0000-0000000000e1', 'description', 'Camera drop', 'unit', 'ea',
    'measure', 'count', 'quantity', 1, 'unit_cost_cents', 0, 'labour_hours_per_unit', 0),
  jsonb_build_array(jsonb_build_object('id', '00000000-0000-0000-0000-000000000203', 'created_at', now(),
    'line_id', '00000000-0000-0000-0000-000000000999', 'description', 'x', 'unit', 'ea', 'quantity_per', 1,
    'unit_cost_cents', 1, 'labour_hours_per_unit', 0, 'sort_order', 1))));
select is((select count(*)::int from estimate_lines where version_id = :'v1'), 1, 'a failed component insert leaves no line behind');

-- templates; the takeoff link stays with its own estimate
update estimate_lines set takeoff_item_id = '00000000-0000-0000-0000-000000000301' where id = '00000000-0000-0000-0000-000000000101';
select lives_ok(format($$select create_estimate('Tpl', null, null, %L, true)$$, :'e1'));
select is((select estimate_number from estimates where title = 'Tpl'), null);
select results_eq($$select count(*)::int, count(l.takeoff_item_id)::int from estimate_lines l
                    join estimates e on e.current_version_id = l.version_id where e.is_template$$,
                  $$values (1, 0)$$, 'a template copies the line but not the takeoff link');
select results_eq($$select count(*)::int from estimate_line_components c join estimate_lines l on l.id = c.line_id
                    join estimates e on e.current_version_id = l.version_id where e.is_template$$,
                  $$values (2)$$, 'a template copies the components');

-- locking: once locked, nothing hanging off the version changes, through any table or verb
select throws_ok(format($$select revise_estimate(%L)$$, :'e1'), 'current version is not locked');
update estimate_versions set locked_at = now() where id = :'v1';
-- lines
update estimate_lines set quantity = 99 where version_id = :'v1';
select is((select quantity from estimate_lines where version_id = :'v1'), 4::numeric, 'a locked version cannot be edited');
select throws_ok(format($$insert into estimate_lines (version_id, section_id, sort_order) values (%L, %L, 9)$$, :'v1', :'s1'), '42501');
delete from estimate_lines where version_id = :'v1';
select is((select count(*)::int from estimate_lines where version_id = :'v1'), 1, 'a locked line cannot be deleted');
-- sections
select throws_ok(format($$insert into estimate_sections (version_id, name, sort_order) values (%L, 'x', 2)$$, :'v1'), '42501');
update estimate_sections set name = 'x' where version_id = :'v1';
select is((select name from estimate_sections where id = :'s1'), 'General', 'a locked section cannot be renamed');
delete from estimate_sections where version_id = :'v1';
select is((select count(*)::int from estimate_sections where version_id = :'v1'), 1, 'a locked section cannot be deleted');
-- line components
select throws_ok($$insert into estimate_line_components (line_id, quantity_per, unit_cost_cents, labour_hours_per_unit)
                   values ('00000000-0000-0000-0000-000000000101', 1, 1, 0)$$, '42501');
update estimate_line_components set unit_cost_cents = 1 where line_id = '00000000-0000-0000-0000-000000000101';
select is((select sum(unit_cost_cents) from estimate_line_components where line_id = '00000000-0000-0000-0000-000000000101'),
          18968.5::numeric, 'a locked component cannot be edited');
delete from estimate_line_components where line_id = '00000000-0000-0000-0000-000000000101';
select is((select count(*)::int from estimate_line_components where line_id = '00000000-0000-0000-0000-000000000101'), 2,
          'a locked component cannot be deleted');
-- labour rates (R2: inserts and upserts are refused on a locked version)
select throws_ok(format($$insert into estimate_labour_rates (version_id, labour_class_id, cost_rate_cents)
                          values (%L, '00000000-0000-0000-0000-0000000000a2', 1)$$, :'v1'), '42501');
select throws_ok(format($$insert into estimate_labour_rates (version_id, labour_class_id, cost_rate_cents)
                          values (%L, '00000000-0000-0000-0000-0000000000a1', 1)
                          on conflict (version_id, labour_class_id) do update set cost_rate_cents = excluded.cost_rate_cents$$, :'v1'),
                 '42501', null, 'a rate upsert on a locked version is refused, not silently skipped');
update estimate_labour_rates set cost_rate_cents = 1 where version_id = :'v1';
select is((select cost_rate_cents from estimate_labour_rates where version_id = :'v1'), 4500, 'a locked rate cannot be edited');
delete from estimate_labour_rates where version_id = :'v1';
select is((select count(*)::int from estimate_labour_rates where version_id = :'v1'), 1, 'a locked rate cannot be deleted');
-- the version row itself
update estimate_versions set locked_at = null, tax_bp = 0 where id = :'v1';
select isnt((select locked_at from estimate_versions where id = :'v1'), null, 'a locked version cannot be unlocked');
select is((select tax_bp from estimate_versions where id = :'v1'), 825, 'a locked version''s settings cannot be changed');
delete from estimate_versions where id = :'v1';
select is((select count(*)::int from estimate_versions where id = :'v1'), 1, 'a locked version cannot be deleted');

-- revising
select lives_ok(format($$select revise_estimate(%L)$$, :'e1'));
select current_version_id as v2 from estimates where id = :'e1' \gset
select is((select version_no from estimate_versions where id = :'v2'), 2);
select is((select locked_at from estimate_versions where id = :'v2'), null, 'the revision is unlocked');
select is((select tax_bp from estimate_versions where id = :'v2'), 825, 'the revision keeps its settings');
select is((select takeoff_item_id from estimate_lines where version_id = :'v2'),
          '00000000-0000-0000-0000-000000000301'::uuid, 'a revision keeps its takeoff link');
select isnt((select id from estimate_lines where version_id = :'v2'), '00000000-0000-0000-0000-000000000101'::uuid, 'copied under a new id');
select is((select section_id from estimate_lines where version_id = :'v2'),
          (select id from estimate_sections where version_id = :'v2'), 'the copied line sits in the copied section');
select is((select status::text from estimates where id = :'e1'), 'draft');
select is((select count(*)::int from estimate_lines where version_id = :'v1'), 1, 'old version kept');
select results_eq(format($$select c.item_id, c.quantity_per, c.unit_cost_cents, c.sort_order from estimate_line_components c
                           join estimate_lines l on l.id = c.line_id where l.version_id = %L order by c.sort_order$$, :'v2'),
                  $$select item_id, quantity_per, unit_cost_cents, sort_order from comp_rows order by sort_order$$, 'components copied');
select results_eq(format($$select labour_class_id, cost_rate_cents from estimate_labour_rates where version_id = %L$$, :'v2'),
                  $$values ('00000000-0000-0000-0000-0000000000a1'::uuid, 4500)$$, 'rates copied');
update estimate_lines set quantity = 7 where version_id = :'v2';
select is((select quantity from estimate_lines where version_id = :'v1'), 4::numeric, 'editing v2 leaves v1 alone');
select is((select quantity from estimate_lines where version_id = :'v2'), 7::numeric, 'an unlocked version can be edited');

-- R2: on an unlocked version a rate row can be inserted (a class added later) or upserted
select lives_ok(format($$insert into estimate_labour_rates (version_id, labour_class_id, cost_rate_cents)
                         values (%L, '00000000-0000-0000-0000-0000000000a2', 1000)$$, :'v2'), 'a new rate row on an unlocked version');
select lives_ok(format($$insert into estimate_labour_rates (version_id, labour_class_id, cost_rate_cents)
                         values (%L, '00000000-0000-0000-0000-0000000000a1', 5000)
                         on conflict (version_id, labour_class_id) do update set cost_rate_cents = excluded.cost_rate_cents$$, :'v2'));
select results_eq(format($$select labour_class_id, cost_rate_cents from estimate_labour_rates where version_id = %L order by cost_rate_cents$$, :'v2'),
                  $$values ('00000000-0000-0000-0000-0000000000a2'::uuid, 1000), ('00000000-0000-0000-0000-0000000000a1'::uuid, 5000)$$);

-- R13: a line sits only in a section of its own version
select throws_ok(format($$insert into estimate_lines (version_id, section_id, sort_order) values (%L, %L, 9)$$, :'v2', :'s1'),
                 '23503', null, 'a line cannot sit in another version''s section');
-- R11: the estimate row's accepted state
select current_version_id as vsec from estimates where title = 'Second' \gset
select throws_ok(format($$update estimates set current_version_id = %L where id = %L$$, :'vsec', :'e1'),
                 '23503', null, 'the current version must be one of the estimate''s own');
select throws_ok(format($$update estimates set status = 'accepted', accepted_at = now() where id = %L$$, :'e1'),
                 'P0001', 'an accepted estimate needs a locked current version and accepted_at', 'accepted needs a locked current version');
insert into estimates (title, is_template) values ('Bare', true);
select throws_ok($$select accept_estimate((select id from estimates where title = 'Bare'), '{}', 1)$$,
                 'P0001', 'estimate has no current version');
select throws_ok(format($$select accept_estimate(%L, array[%L]::uuid[], 1)$$, :'e1', :'s1'),
                 'P0001', 'not an alternate section of the current version');
insert into estimate_sections (version_id, name, sort_order, is_alternate) values (:'v2', 'Alt', 2, true);
select id as alt from estimate_sections where version_id = :'v2' and is_alternate \gset

-- accepting by hand locks the version
select lives_ok(format($$select accept_estimate(%L, array[%L]::uuid[], 12345)$$, :'e1', :'alt'));
select results_eq(format($$select e.status::text, e.value_cents, e.accepted_at is not null, v.locked_at is not null from estimates e
                    join estimate_versions v on v.id = e.current_version_id where e.id = %L$$, :'e1'),
                  $$values ('accepted', 12345::bigint, true, true)$$);
select is((select accepted_alternate_ids from estimates where id = :'e1'), array[:'alt'::uuid], 'accepted alternates recorded');
select throws_ok(format($$select accept_estimate(%L, '{}', 1)$$, :'e1'), 'P0001', 'estimate is already accepted');
select throws_ok(format($$update estimates set accepted_alternate_ids = '{}' where id = %L$$, :'e1'),
                 'P0001', 'an accepted estimate cannot change its acceptance', 'accepted alternates are frozen');
select throws_ok(format($$update estimates set value_cents = 1 where id = %L$$, :'e1'),
                 'P0001', 'an accepted estimate cannot change its acceptance', 'accepted value is frozen');
select throws_ok(format($$update estimates set current_version_id = %L where id = %L$$, :'v1', :'e1'),
                 'P0001', 'an accepted estimate cannot change its acceptance', 'accepted version is frozen');
select throws_ok(format($$update estimates set accepted_at = now() - interval '1 day' where id = %L$$, :'e1'),
                 'P0001', 'an accepted estimate cannot change its acceptance', 'accepted_at is frozen');
update estimate_lines set quantity = 50 where version_id = :'v2';
select is((select quantity from estimate_lines where version_id = :'v2'), 7::numeric, 'an accepted version cannot be edited');
select throws_ok(format($$insert into estimate_labour_rates (version_id, labour_class_id, cost_rate_cents)
                          values (%L, '00000000-0000-0000-0000-0000000000a1', 1)
                          on conflict (version_id, labour_class_id) do update set cost_rate_cents = excluded.cost_rate_cents$$, :'v2'),
                 '42501', null, 'an accepted version''s rates cannot be changed');
-- leaving accepted is allowed; the version stays locked
select lives_ok(format($$update estimates set status = 'declined', value_cents = 1 where id = %L$$, :'e1'), 'leaving accepted is allowed');
select isnt((select locked_at from estimate_versions where id = :'v2'), null, 'the version stays locked');
select throws_ok(format($$update estimates set status = 'accepted', accepted_at = null where id = %L$$, :'e1'),
                 'P0001', 'an accepted estimate needs a locked current version and accepted_at', 'accepted needs accepted_at');
select lives_ok(format($$update estimates set status = 'accepted' where id = %L$$, :'e1'), 'back to accepted on the locked version');
select lives_ok(format($$select revise_estimate(%L)$$, :'e1'), 'an accepted estimate can be revised');
select results_eq(format($$select v.version_no, e.status::text, e.accepted_at is null, e.accepted_alternate_ids from estimates e
                    join estimate_versions v on v.id = e.current_version_id where e.id = %L$$, :'e1'),
                  $$values (3, 'draft', true, '{}'::uuid[])$$, 'revising reopens the estimate as a draft');
select current_version_id as v3 from estimates where id = :'e1' \gset

-- R11(c): template flag and a given estimate number never change
select throws_ok(format($$update estimates set is_template = true where id = %L$$, :'e1'),
                 'P0001', 'is_template and estimate_number cannot change');
select throws_ok(format($$update estimates set estimate_number = 1 where id = %L$$, :'e1'),
                 'P0001', 'is_template and estimate_number cannot change');

-- R12: library rows used by an estimate cannot be deleted
insert into estimate_lines (id, version_id, section_id, sort_order, item_id)
  select '00000000-0000-0000-0000-000000000103', :'v3', id, 5, '00000000-0000-0000-0000-0000000000d3'
  from estimate_sections where version_id = :'v3' and name = 'General';
insert into estimate_line_components (line_id, item_id, quantity_per, unit_cost_cents, labour_hours_per_unit)
  values ('00000000-0000-0000-0000-000000000103', '00000000-0000-0000-0000-0000000000d4', 1, 1, 0);
select throws_ok($$delete from items where id = '00000000-0000-0000-0000-0000000000d3'$$, '23503', null, 'an item on a line cannot be deleted');
select throws_ok($$delete from items where id = '00000000-0000-0000-0000-0000000000d4'$$, '23503', null, 'an item on a component cannot be deleted');
select throws_ok($$delete from assemblies where id = '00000000-0000-0000-0000-0000000000e1'$$, '23503', null, 'an assembly on a line cannot be deleted');

-- tracking: real estimates are never deleted
delete from estimates where id = :'e1';
select is((select count(*)::int from estimates where id = :'e1'), 1);
delete from estimates where is_template;
select is((select count(*)::int from estimates where is_template), 0, 'templates can be deleted');
select lives_ok($$select create_estimate('Tpl2', null, null, null, true)$$);
update estimate_versions set locked_at = now() where estimate_id = (select id from estimates where title = 'Tpl2');
delete from estimates where title = 'Tpl2';
select is((select count(*)::int from estimates where title = 'Tpl2'), 1, 'a template holding a locked version is never deleted');

-- as T: the pricing rule
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select is_empty('select * from estimates');
select is_empty('select * from estimate_versions');
select is_empty('select * from estimate_labour_rates');
select is_empty('select * from estimate_sections');
select is_empty('select * from estimate_lines');
select is_empty('select * from estimate_line_components');
select throws_ok($$select create_estimate('x', '00000000-0000-0000-0000-0000000000c1')$$, '42501');
select throws_ok(format($$select revise_estimate(%L)$$, :'e1'), '42501');
select throws_ok(format($$select accept_estimate(%L, '{}', 1)$$, :'e1'), '42501');
select throws_ok($$select add_assembly_line('{}', '[]')$$, '42501');
select throws_ok(format($$select private.copy_version(%L, %L, 9)$$, :'v1', :'e1'), '42501');
select is(private.version_editable(:'v3'), false, 'nothing is editable to a tech');

-- as anon: no function is callable
reset role;
set local role anon;
select throws_ok($$select create_estimate('x', '00000000-0000-0000-0000-0000000000c1')$$, '42501');

select * from finish();
rollback;
