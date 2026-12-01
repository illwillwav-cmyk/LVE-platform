begin;
create extension if not exists pgtap with schema extensions;
select plan(43);

-- fixtures, as postgres: O and O2 = office, T = tech
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'o@example.test'),
  ('00000000-0000-0000-0000-00000000000c', 'o2@example.test'),
  ('00000000-0000-0000-0000-00000000000b', 't@example.test');
insert into profiles (id, full_name, role) values
  ('00000000-0000-0000-0000-00000000000a', 'O', 'office'),
  ('00000000-0000-0000-0000-00000000000c', 'O2', 'office'),
  ('00000000-0000-0000-0000-00000000000b', 'T', 'tech');
insert into customers (id, name) values ('00000000-0000-0000-0000-0000000000c1', 'Cust');
select '{"tile":1024,"levels":[{"scale":0.59259259,"width":2048,"height":1536}]}' as img \gset
-- ids: lines C1 ..101, C2 ..102, L1 ..103, X1 ..201, X2 ..202; sheets S1 ..5a1, S2 ..5a2, S3 ..5a3, S9 ..5a9; marks M1..M5 ..d01-d05

-- as O
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select create_estimate('First', '00000000-0000-0000-0000-0000000000c1');
select create_estimate('Other', '00000000-0000-0000-0000-0000000000c1');
select id as e1, current_version_id as v1 from estimates where title = 'First' \gset
select id as e2, current_version_id as v9 from estimates where title = 'Other' \gset
select id as sec1 from estimate_sections where version_id = :'v1' \gset
select id as sec9 from estimate_sections where version_id = :'v9' \gset
insert into estimate_lines (id, version_id, section_id, sort_order, measure, quantity, takeoff_style) values
  ('00000000-0000-0000-0000-000000000101', :'v1', :'sec1', 1, 'count', 40, 0),
  ('00000000-0000-0000-0000-000000000102', :'v1', :'sec1', 2, 'count', 1, 1),
  ('00000000-0000-0000-0000-000000000103', :'v1', :'sec1', 3, 'length', 1, 2),
  ('00000000-0000-0000-0000-000000000201', :'v9', :'sec9', 1, 'count', 1, null),
  ('00000000-0000-0000-0000-000000000202', :'v9', :'sec9', 2, 'length', 1, null);
insert into storage.objects (bucket_id, name) values
  ('drawings', :'e1' || '/00000000-0000-0000-0000-0000000005a1/0/0_0'),
  ('drawings', :'e1' || '/00000000-0000-0000-0000-0000000005a2/0/0_0'),
  ('drawings', :'e1' || '/00000000-0000-0000-0000-0000000005a3/0/0_0'),
  ('drawings', :'e2' || '/00000000-0000-0000-0000-0000000005a9/0/0_0');
select add_sheet('00000000-0000-0000-0000-0000000005a1', :'e1', 'D1.pdf', 1000, 3, 1, 'E-101', '{0,0,3456,2592}', 0, 1, :'img');
select add_sheet('00000000-0000-0000-0000-0000000005a2', :'e1', 'D1.pdf', 1000, 3, 2, 'E-102', '{0,0,3456,2592}', 0, 1, :'img');
select add_sheet('00000000-0000-0000-0000-0000000005a3', :'e1', 'D3.pdf', 2000, 1, 1, 'E-301', '{0,0,3456,2592}', 0, 1, :'img');
select add_sheet('00000000-0000-0000-0000-0000000005a9', :'e2', 'D2.pdf', 3000, 1, 1, 'E-901', '{0,0,3456,2592}', 0, 1, :'img');
select id as d1 from takeoff_drawings where file_name = 'D1.pdf' \gset
select id as d2 from takeoff_drawings where file_name = 'D2.pdf' \gset
select id as d3 from takeoff_drawings where file_name = 'D3.pdf' \gset

-- counting: Review Focus 2 and 5
select lives_ok(format($$insert into takeoff_marks (id, version_id, line_id, sheet_id, points)
                         values ('00000000-0000-0000-0000-000000000d01', %L, '00000000-0000-0000-0000-000000000101', '00000000-0000-0000-0000-0000000005a1', '[[500,500]]')$$, :'v1'));
select is((select quantity from estimate_lines where id = '00000000-0000-0000-0000-000000000101'), 1::numeric, 'the first marker replaces the typed quantity');
insert into takeoff_marks (id, version_id, line_id, sheet_id, points)
  values ('00000000-0000-0000-0000-000000000d02', :'v1', '00000000-0000-0000-0000-000000000102', '00000000-0000-0000-0000-0000000005a1', '[[900,500]]');
-- as O2
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000c","role":"authenticated"}';
insert into takeoff_marks (id, version_id, line_id, sheet_id, points)
  values ('00000000-0000-0000-0000-000000000d03', :'v1', '00000000-0000-0000-0000-000000000101', '00000000-0000-0000-0000-0000000005a2', '[[700,500]]');
select is((select quantity from estimate_lines where id = '00000000-0000-0000-0000-000000000101'), 2::numeric, 'markers from two users, on two sheets, add up');
select is((select takeoff_style::int from estimate_lines where id = '00000000-0000-0000-0000-000000000101'), 0, 'marks never change a line''s colour');
-- as O
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select throws_ok($$update estimate_lines set quantity = 9 where id = '00000000-0000-0000-0000-000000000101'$$, 'P0001', 'quantity comes from takeoff');
select lives_ok($$update estimate_lines set description = 'Dome', unit_cost_cents = 100 where id = '00000000-0000-0000-0000-000000000101'$$,
                'everything but the quantity stays editable');
select throws_ok($$update estimate_lines set measure = 'length' where id = '00000000-0000-0000-0000-000000000101'$$, 'P0001',
                 'a line with takeoff marks cannot change measure');
select throws_ok(format($$insert into takeoff_marks (version_id, line_id, sheet_id, points)
                          values (%L, '00000000-0000-0000-0000-000000000101', '00000000-0000-0000-0000-0000000005a1', '[[0,0],[10,10]]')$$, :'v1'),
                 'P0001', 'a count line takes single markers');
select throws_ok(format($$insert into takeoff_marks (version_id, line_id, sheet_id, points)
                          values (%L, '00000000-0000-0000-0000-000000000103', '00000000-0000-0000-0000-0000000005a1', '[[0,0]]')$$, :'v1'),
                 'P0001', 'a length line takes runs of two or more points');
select throws_ok(format($$insert into takeoff_marks (version_id, line_id, sheet_id, points)
                          values (%L, '00000000-0000-0000-0000-000000000101', '00000000-0000-0000-0000-0000000005a9', '[[1,1]]')$$, :'v1'),
                 'P0001', 'sheet belongs to another estimate');
select throws_ok($$update takeoff_marks set line_id = '00000000-0000-0000-0000-000000000102' where id = '00000000-0000-0000-0000-000000000d01'$$,
                 '42501', null, 'a mark cannot move to another line');

-- length and scale: Review Focus 3
select throws_ok(format($$insert into takeoff_marks (version_id, line_id, sheet_id, points)
                          values (%L, '00000000-0000-0000-0000-000000000103', '00000000-0000-0000-0000-0000000005a1', '[[0,0],[300,400]]')$$, :'v1'),
                 'P0001', 'sheet has no scale');
insert into takeoff_sheet_states (version_id, sheet_id, ft_per_pt) values
  (:'v1', '00000000-0000-0000-0000-0000000005a1', 0.11111111), (:'v1', '00000000-0000-0000-0000-0000000005a2', 0.25);
insert into takeoff_marks (id, version_id, line_id, sheet_id, points)
  values ('00000000-0000-0000-0000-000000000d04', :'v1', '00000000-0000-0000-0000-000000000103', '00000000-0000-0000-0000-0000000005a1', '[[0,0],[300,400],[300,1000]]');
select is((select quantity from estimate_lines where id = '00000000-0000-0000-0000-000000000103'), 122.22::numeric, '1100 units at 1/8 inch to the foot');
insert into takeoff_marks (id, version_id, line_id, sheet_id, points)
  values ('00000000-0000-0000-0000-000000000d05', :'v1', '00000000-0000-0000-0000-000000000103', '00000000-0000-0000-0000-0000000005a2', '[[0,0],[0,90]]');
select is((select quantity from estimate_lines where id = '00000000-0000-0000-0000-000000000103'), 144.72::numeric, 'runs on two sheets, each at its own scale');
update takeoff_sheet_states set ft_per_pt = 0.22222222 where version_id = :'v1' and sheet_id = '00000000-0000-0000-0000-0000000005a1';
select is((select quantity from estimate_lines where id = '00000000-0000-0000-0000-000000000103'), 266.94::numeric, 'setting a sheet''s scale again re-totals its runs');
select throws_ok(format($$update takeoff_sheet_states set ft_per_pt = null where version_id = %L and sheet_id = '00000000-0000-0000-0000-0000000005a1'$$, :'v1'),
                 'P0001', 'sheet has no scale');
update takeoff_sheet_states set is_done = true where version_id = :'v1' and sheet_id = '00000000-0000-0000-0000-0000000005a1';
select is((select quantity from estimate_lines where id = '00000000-0000-0000-0000-000000000103'), 266.94::numeric, 'a done tick changes no quantity');
update takeoff_marks set points = '[[0,0],[0,180]]' where id = '00000000-0000-0000-0000-000000000d05';
select is((select quantity from estimate_lines where id = '00000000-0000-0000-0000-000000000103'), 289.44::numeric, 'moving a run re-totals');
select is((select quantity from estimate_lines where id = '00000000-0000-0000-0000-000000000101'), 2::numeric, 'scale never touches a count line');
select throws_ok(format($$delete from takeoff_sheet_states where version_id = %L$$, :'v1'), '42501');

-- removing marks
delete from takeoff_marks where id = '00000000-0000-0000-0000-000000000d02';
select is((select quantity from estimate_lines where id = '00000000-0000-0000-0000-000000000102'), 0::numeric, 'no markers left: quantity 0');
select lives_ok($$update estimate_lines set quantity = 7 where id = '00000000-0000-0000-0000-000000000102'$$, 'and it can be typed again');

-- templates carry no takeoff
select create_estimate('Tpl', null, null, :'e1', true);
select results_eq($$select count(*)::int, count(l.takeoff_style)::int,
                           (select count(*)::int from takeoff_marks m where m.version_id = e.current_version_id),
                           (select count(*)::int from takeoff_sheet_states s where s.version_id = e.current_version_id)
                    from estimates e join estimate_lines l on l.version_id = e.current_version_id where e.title = 'Tpl' group by e.current_version_id$$,
                  $$values (3, 3, 0, 0)$$, 'a template copies the lines and their colours but no marks or scales');
select is((select l.quantity from estimates e join estimate_lines l on l.version_id = e.current_version_id where e.title = 'Tpl' and l.measure = 'length'),
          289.44::numeric, 'and keeps the quantities as typed numbers');

-- locking: Review Focus 4
insert into takeoff_sheet_states (version_id, sheet_id, is_done) values (:'v1', '00000000-0000-0000-0000-0000000005a3', true);   -- D3: a done tick, no marks
update estimate_versions set locked_at = now() where id = :'v1';
select throws_ok(format($$insert into takeoff_marks (version_id, line_id, sheet_id, points)
                          values (%L, '00000000-0000-0000-0000-000000000101', '00000000-0000-0000-0000-0000000005a1', '[[1,1]]')$$, :'v1'), '42501');
update takeoff_marks set points = '[[1,1]]' where id = '00000000-0000-0000-0000-000000000d01';
delete from takeoff_marks where id = '00000000-0000-0000-0000-000000000d03';
update takeoff_sheet_states set ft_per_pt = 1, is_done = false where version_id = :'v1';
select results_eq(format($$select (select points::text from takeoff_marks where id = '00000000-0000-0000-0000-000000000d01'),
                                  (select count(*)::int from takeoff_marks where version_id = %1$L),
                                  (select ft_per_pt from takeoff_sheet_states where version_id = %1$L and sheet_id = '00000000-0000-0000-0000-0000000005a1')$$, :'v1'),
                  $$values ('[[500, 500]]', 4, 0.22222222::numeric)$$, 'a locked version''s marks and scales cannot change');
delete from takeoff_drawings where id = :'d1';
select is((select count(*)::int from takeoff_drawings where id = :'d1'), 1, 'a drawing a locked version uses cannot be deleted');
select throws_ok(format($$select delete_drawing(%L)$$, :'d1'), 'P0001', 'drawing is used by a locked version');
delete from takeoff_drawings where id = :'d3';
select is((select count(*)::int from takeoff_sheet_states where version_id = :'v1' and sheet_id = '00000000-0000-0000-0000-0000000005a3'), 1,
          'nor can a drawing a locked version has only a done tick or scale on');
select throws_ok(format($$select delete_drawing(%L)$$, :'d3'), 'P0001', 'drawing is used by a locked version');

-- revising
select revise_estimate(:'e1');
select current_version_id as v2 from estimates where id = :'e1' \gset
select results_eq(format($$select (select count(*)::int from takeoff_marks where version_id = %1$L),
                                  (select count(*)::int from takeoff_sheet_states where version_id = %1$L and is_done),
                                  (select quantity from estimate_lines where version_id = %1$L and measure = 'length'),
                                  (select count(*)::int from estimate_lines where version_id = %1$L and takeoff_style = 0)$$, :'v2'),
                  $$values (4, 2, 289.44::numeric, 1)$$, 'a revision carries marks, scales, done ticks, quantities and colours');
insert into takeoff_marks (version_id, line_id, sheet_id, points)
  select :'v2', id, '00000000-0000-0000-0000-0000000005a1', '[[40,40]]' from estimate_lines where version_id = :'v2' and takeoff_style = 0;
select results_eq(format($$select (select quantity from estimate_lines where version_id = %1$L and takeoff_style = 0),
                                  (select quantity from estimate_lines where id = '00000000-0000-0000-0000-000000000101'),
                                  (select count(*)::int from takeoff_marks where version_id = %2$L)$$, :'v2', :'v1'),
                  $$values (3::numeric, 2::numeric, 4)$$, 'marking the revision leaves the locked version alone');

-- deleting a line and a drawing on an open version
insert into takeoff_sheet_states (version_id, sheet_id, ft_per_pt) values (:'v9', '00000000-0000-0000-0000-0000000005a9', 0.11);
insert into takeoff_marks (version_id, line_id, sheet_id, points) values
  (:'v9', '00000000-0000-0000-0000-000000000201', '00000000-0000-0000-0000-0000000005a9', '[[1,1]]'),
  (:'v9', '00000000-0000-0000-0000-000000000202', '00000000-0000-0000-0000-0000000005a9', '[[0,0],[0,4.5]]'),
  (:'v9', '00000000-0000-0000-0000-000000000202', '00000000-0000-0000-0000-0000000005a9', '[[0,0],[0,4.5]]');
select is((select quantity from estimate_lines where id = '00000000-0000-0000-0000-000000000202'), 1.00::numeric,
          'two runs of 0.495 ft are 1.00: each run is rounded, then they are added (same case as quantity.test.ts)');
select lives_ok(format($$select delete_drawing(%L)$$, :'d2'));
select results_eq(format($$select (select count(*)::int from takeoff_marks where version_id = %L),
                                  (select count(*)::int from takeoff_sheets where drawing_id = %L),
                                  (select sum(quantity) from estimate_lines where id in ('00000000-0000-0000-0000-000000000201', '00000000-0000-0000-0000-000000000202'))$$,
                         :'v9', :'d2'),
                  $$values (0, 0, 0::numeric)$$, 'deleting a drawing removes its sheets and marks and zeroes the lines they fed');
delete from estimate_lines where version_id = :'v2' and takeoff_style = 0;
select is((select count(*)::int from takeoff_marks m join estimate_lines l on l.id = m.line_id where m.version_id = :'v2' and l.measure = 'count'), 0,
          'deleting a line removes its marks');
select is((select count(*)::int from takeoff_marks where version_id = :'v2'), 2, 'and only its marks');

-- as T
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select is_empty('select * from takeoff_marks');
select is_empty('select * from takeoff_sheet_states');
select throws_ok(format($$insert into takeoff_marks (version_id, line_id, sheet_id, points)
                          values (%L, '00000000-0000-0000-0000-000000000103', '00000000-0000-0000-0000-0000000005a1', '[[0,0],[1,1]]')$$, :'v2'), '42501');
select throws_ok(format($$select delete_drawing(%L)$$, :'d1'), '42501');

-- shape, as postgres
reset role;
select col_type_is('estimate_lines', 'takeoff_style', 'smallint');
select throws_ok($$update estimate_lines set takeoff_style = 72 where id = '00000000-0000-0000-0000-000000000201'$$, '23514');

select * from finish();
rollback;
