begin;
create extension if not exists pgtap with schema extensions;
select plan(40);

-- 20261201050000_assembly_tags_similar_quote.sql. O = office, T = tech, S = supervisor.
-- Customers C1 (the old quote's) and C2 (the new one's, with a special cost on the camera and an expired one on the mount).
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'o@example.test'),
  ('00000000-0000-0000-0000-00000000000b', 't@example.test'),
  ('00000000-0000-0000-0000-00000000000d', 's@example.test');
insert into profiles (id, full_name, role) values
  ('00000000-0000-0000-0000-00000000000a', 'O', 'office'),
  ('00000000-0000-0000-0000-00000000000b', 'T', 'tech'),
  ('00000000-0000-0000-0000-00000000000d', 'S', 'supervisor');
insert into customers (id, name) values
  ('00000000-0000-0000-0000-0000000000c1', 'Old Co'), ('00000000-0000-0000-0000-0000000000c2', 'New Co');
insert into properties (id, customer_id, street1, city) values
  ('00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-0000000000c1', '1 Old St', 'Phoenix'),
  ('00000000-0000-0000-0000-0000000000f2', '00000000-0000-0000-0000-0000000000c2', '2 New St', 'Mesa');
insert into items (id, name, unit_cost_cents) values
  ('00000000-0000-0000-0000-0000000000e1', 'Camera', 20000),
  ('00000000-0000-0000-0000-0000000000e2', 'Mount', 1500),
  ('00000000-0000-0000-0000-0000000000e3', 'Cable', 100);
insert into customer_item_costs (customer_id, item_id, unit_cost_cents, expires_on) values
  ('00000000-0000-0000-0000-0000000000c2', '00000000-0000-0000-0000-0000000000e1', 15000, null),
  ('00000000-0000-0000-0000-0000000000c2', '00000000-0000-0000-0000-0000000000e2', 1000, '2020-01-01'),
  ('00000000-0000-0000-0000-0000000000c2', '00000000-0000-0000-0000-0000000000e3', 90, null);

-- 1. shape and grants
select has_column('public', 'assemblies', 'tags', 'an assembly has tags');
select has_column('public', 'estimates', 'copied_from', 'an estimate remembers the quote it was copied from');
select is(has_function_privilege('anon', 'public.save_lines_as_assembly(text, text, text, text[], jsonb)', 'execute'), false,
  'anon cannot save lines as an assembly');
select is(has_function_privilege('anon', 'public.copy_estimate(uuid, uuid, uuid, text)', 'execute'), false,
  'anon cannot copy an estimate');
select is((select prosecdef from pg_proc where proname = 'copy_estimate'), false, 'copy_estimate is security invoker');
select is((select prosecdef from pg_proc where proname = 'save_lines_as_assembly'), false, 'save_lines_as_assembly is security invoker');

-- 2. the tag rule (lowercased, trimmed, unique, at most 20, each 1–40 characters)
select throws_ok($$insert into assemblies (name, tags) values ('x', '{Exterior}')$$, '23514', null, 'an upper-case tag is refused');
select throws_ok($$insert into assemblies (name, tags) values ('x', '{" exterior"}')$$, '23514', null, 'an untrimmed tag is refused');
select throws_ok($$insert into assemblies (name, tags) values ('x', '{a,a}')$$, '23514', null, 'a repeated tag is refused');
select throws_ok($$insert into assemblies (name, tags) values ('x', '{""}')$$, '23514', null, 'a blank tag is refused');
select throws_ok($$insert into assemblies (name, tags) values ('x', array[repeat('a', 41)])$$, '23514', null, 'a 41-character tag is refused');
select throws_ok($$insert into assemblies (name, tags) select 'x', array_agg('t' || g) from generate_series(1, 21) g$$,
  '23514', null, 'a 21st tag is refused');
select lives_ok($$insert into assemblies (name, tags) select 'x', array_agg('t' || g) from generate_series(1, 20) g$$, 'twenty tags are fine');
delete from assemblies;

-- 3. the old quote (as O, through create_estimate), filled as postgres: two sections, an item line from a takeoff at an
-- old cost, a mount line, an assembly line, a free-text line, proposal options; then sent, accepted and pushed to Jobber
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select set_config('t.old', create_estimate('Old quote', '00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000f1')::text, true);
reset role;
select set_config('t.ov', (select current_version_id::text from estimates where id = current_setting('t.old')::uuid), true);
insert into estimate_sections (id, version_id, name, sort_order) values
  ('00000000-0000-0000-0000-000000005002', current_setting('t.ov')::uuid, 'Second', 2);
insert into estimate_lines (id, version_id, section_id, sort_order, item_id, description, quantity, unit_cost_cents, takeoff_style, material_markup_bp)
  select '00000000-0000-0000-0000-000000006001', v.id, s.id, 1, '00000000-0000-0000-0000-0000000000e1', 'Camera', 4, 99999, 3, 2500
  from estimate_versions v join estimate_sections s on s.version_id = v.id and s.name = 'General' where v.id = current_setting('t.ov')::uuid;
insert into estimate_lines (id, version_id, section_id, sort_order, item_id, description, quantity, unit_cost_cents)
  select '00000000-0000-0000-0000-000000006002', v.id, s.id, 2, '00000000-0000-0000-0000-0000000000e2', 'Mount', 4, 1200
  from estimate_versions v join estimate_sections s on s.version_id = v.id and s.name = 'General' where v.id = current_setting('t.ov')::uuid;
insert into assemblies (id, name) values ('00000000-0000-0000-0000-0000000000a1', 'Cable run');
insert into estimate_lines (id, version_id, section_id, sort_order, assembly_id, description, quantity)
  values ('00000000-0000-0000-0000-000000006003', current_setting('t.ov')::uuid, '00000000-0000-0000-0000-000000005002', 1,
          '00000000-0000-0000-0000-0000000000a1', 'Cable run', 2);
insert into estimate_line_components (line_id, item_id, description, quantity_per, unit_cost_cents, labour_hours_per_unit)
  values ('00000000-0000-0000-0000-000000006003', '00000000-0000-0000-0000-0000000000e3', 'Cable', 50, 60, 0);
insert into estimate_lines (id, version_id, section_id, sort_order, description, quantity, unit_cost_cents)
  values ('00000000-0000-0000-0000-000000006004', current_setting('t.ov')::uuid, '00000000-0000-0000-0000-000000005002', 2, 'Lift rental', 1, 77700);
insert into proposals (version_id, options, inclusions, terms)
  values (current_setting('t.ov')::uuid, '{"hide_unit_prices": true}', 'Includes testing', 'Net 30');
set local session_replication_role = replica;
update estimates set status = 'accepted', accepted_at = now(), jobber_quote_id = 'Q1', jobber_quote_url = 'https://jobber.test/q1'
  where id = current_setting('t.old')::uuid;
update estimate_versions set locked_at = now() where id = current_setting('t.ov')::uuid;
set local session_replication_role = origin;

-- 4. as T and S: neither function; a tech reads no assembly or tag
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select throws_ok($$select save_lines_as_assembly('Drop', '', '', '{}', '[{"item_id":"00000000-0000-0000-0000-0000000000e1","quantity":1}]')$$,
  '42501', null, 'a tech cannot save lines as an assembly');
select throws_ok(format($$select copy_estimate(%L, '00000000-0000-0000-0000-0000000000c2', null, 'x')$$, current_setting('t.old')),
  '42501', null, 'a tech cannot copy an estimate');
select is((select count(*)::int from assemblies), 0, 'a tech reads no assembly, so no tag');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000d","role":"authenticated"}';
select throws_ok($$select save_lines_as_assembly('Drop', '', '', '{}', '[{"item_id":"00000000-0000-0000-0000-0000000000e1","quantity":1}]')$$,
  '42501', null, 'a supervisor cannot save lines as an assembly');
select throws_ok(format($$select copy_estimate(%L, '00000000-0000-0000-0000-0000000000c2', null, 'x')$$, current_setting('t.old')),
  '42501', null, 'a supervisor cannot copy an estimate');
-- a supervisor already reads assemblies (and so tags) through private.can_see_prices() (20261115020000_supervisor.sql)
select is((select count(*)::int from assemblies), 1, 'a supervisor still reads assemblies as before (price reader), but cannot write');

-- 5. as O: save lines as an assembly
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select set_config('t.asm', save_lines_as_assembly(' Camera drop ', 'CCTV/Drops', 'One camera', '{exterior}',
  '[{"item_id":"00000000-0000-0000-0000-0000000000e1","quantity":1},
    {"item_id":"00000000-0000-0000-0000-0000000000e2","quantity":1},
    {"new_item":{"name":"Misc hardware","unit":"lot","measure":"count","unit_cost_cents":2500,"labour_hours_per_unit":0.25,
                 "labour_class_id":null,"device_type":"other","cable_kind":null},"quantity":0.25}]')::text, true);
select results_eq(format($$select name, category, tags from assemblies where id = %L$$, current_setting('t.asm')),
  $$values ('Camera drop', 'CCTV/Drops', '{exterior}'::text[])$$, 'the assembly is saved with its name, folder and tag');
select results_eq(format($$select i.name, ai.quantity from assembly_items ai join items i on i.id = ai.item_id
                           where ai.assembly_id = %L order by ai.sort_order$$, current_setting('t.asm')),
  $$values ('Camera', 1.000::numeric), ('Mount', 1.000), ('Misc hardware', 0.250)$$, 'it holds its three parts, in order');
select results_eq($$select category, unit, unit_cost_cents, labour_hours_per_unit, device_type::text from items where name = 'Misc hardware'$$,
  $$values ('CCTV/Drops', 'lot', 2500::numeric, 0.25::numeric, 'other')$$, 'the free-text line became a catalogue item in the folder');
select throws_ok($$select save_lines_as_assembly('Bad', 'X', '', '{"Bad Tag"}',
  '[{"new_item":{"name":"Orphan item"},"quantity":1},{"item_id":"00000000-0000-0000-0000-0000000000e1","quantity":1}]')$$,
  '23514', null, 'a bad tag refuses the whole save');
select is((select count(*)::int from items where name = 'Orphan item'), 0, 'and leaves no new item behind');
select is((select count(*)::int from assemblies where name = 'Bad'), 0, 'and no assembly');
select throws_ok($$select save_lines_as_assembly('Zero', '', '', '{}', '[{"new_item":{"name":"Orphan 2"},"quantity":1},
  {"item_id":"00000000-0000-0000-0000-0000000000e1","quantity":0}]')$$, '22023', null, 'a part of quantity 0 is refused');
select is((select count(*)::int from items where name = 'Orphan 2'), 0, 'with no item left behind');
select throws_ok($$select save_lines_as_assembly(' ', '', '', '{}', '[{"item_id":"00000000-0000-0000-0000-0000000000e1","quantity":1}]')$$,
  '22023', null, 'an assembly needs a name');
select throws_ok($$select save_lines_as_assembly('Empty', '', '', '{}', '[]')$$, '22023', null, 'and a part');

-- 6. as O: create a similar quote for C2 at its site
select throws_ok(format($$select copy_estimate(%L, '00000000-0000-0000-0000-0000000000c2', '00000000-0000-0000-0000-0000000000f1', 'x')$$,
  current_setting('t.old')), '22023', null, 'a site of another customer is refused');
select set_config('t.new', copy_estimate(current_setting('t.old')::uuid, '00000000-0000-0000-0000-0000000000c2',
  '00000000-0000-0000-0000-0000000000f2', 'New quote')::text, true);
select set_config('t.nv', (select current_version_id::text from estimates where id = current_setting('t.new')::uuid), true);
select results_eq(format($$select customer_id, property_id, title, status::text, copied_from, accepted_at, jobber_quote_id, jobber_quote_url,
                                  estimate_number <> (select estimate_number from estimates where id = %L), parent_estimate_id, change_order_job_id
                           from estimates where id = %L$$, current_setting('t.old'), current_setting('t.new')),
  format($$values ('00000000-0000-0000-0000-0000000000c2'::uuid, '00000000-0000-0000-0000-0000000000f2'::uuid, 'New quote', 'draft',
                   %L::uuid, null::timestamptz, null::text, null::text, true, null::uuid, null::uuid)$$, current_setting('t.old')),
  'the new quote is a fresh draft for C2 with its own number, linked only by copied_from');
select results_eq($$select version_no, locked_at from estimate_versions where id = current_setting('t.nv')::uuid$$,
  $$values (1, null::timestamptz)$$, 'on an unlocked version 1');
select results_eq($$select name from estimate_sections where version_id = current_setting('t.nv')::uuid order by sort_order$$,
  $$values ('General'), ('Second')$$, 'with the same sections in order');
select results_eq($$select description, unit_cost_cents, quantity, material_markup_bp, takeoff_style from estimate_lines
                    where version_id = current_setting('t.nv')::uuid and assembly_id is null order by description$$,
  $$values ('Camera', 15000::numeric, 4::numeric, 2500, null::smallint), ('Lift rental', 77700, 1, null, null), ('Mount', 1500, 4, null, null)$$,
  'item lines take C2''s special cost or today''s catalogue cost (the expired one is ignored); the free-text line keeps its cost; no takeoff style');
select results_eq($$select c.unit_cost_cents, c.quantity_per from estimate_line_components c join estimate_lines l on l.id = c.line_id
                    where l.version_id = current_setting('t.nv')::uuid$$,
  $$values (90::numeric, 50::numeric)$$, 'an assembly part takes C2''s special cost too');
select is((select count(*)::int from estimate_lines where version_id = current_setting('t.nv')::uuid and takeoff_item_id is not null), 0,
  'no line keeps a takeoff link');
select is((select count(*)::int from takeoff_marks where version_id = current_setting('t.nv')::uuid), 0, 'and no marks came over');
select results_eq($$select options, inclusions, terms, sent_at, token from proposals where version_id = current_setting('t.nv')::uuid$$,
  $$values ('{"hide_unit_prices": true}'::jsonb, 'Includes testing', 'Net 30', null::timestamptz, null::text)$$,
  'the proposal options and wording came over, unsent');
select results_eq(format($$select e.status::text, e.jobber_quote_url, e.current_version_id::text, (select unit_cost_cents from estimate_lines where id = '00000000-0000-0000-0000-000000006001')
                           from estimates e where e.id = %L$$, current_setting('t.old')),
  format($$values ('accepted', 'https://jobber.test/q1', %L, 99999::numeric)$$, current_setting('t.ov')),
  'the old quote is unchanged');
select set_config('t.blank', copy_estimate(current_setting('t.old')::uuid, '00000000-0000-0000-0000-0000000000c2',
  '00000000-0000-0000-0000-0000000000f2', '  ')::text, true);
select is((select title from estimates where id = current_setting('t.blank')::uuid),
  (select title from estimates where id = current_setting('t.old')::uuid), 'a blank title keeps the old quote''s title');

select * from finish();
rollback;
