begin;
create extension if not exists pgtap with schema extensions;
select plan(11);

-- fixtures, as postgres: O = office
insert into auth.users (id, email) values ('00000000-0000-0000-0000-00000000000a', 'o@example.test');
insert into profiles (id, full_name, role) values ('00000000-0000-0000-0000-00000000000a', 'O', 'office');
insert into customers (id, name) values ('00000000-0000-0000-0000-0000000000c1', 'Cust');
select '{"tile":1024,"levels":[{"scale":0.59259259,"width":2048,"height":1536}]}' as img \gset

-- as O
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select create_estimate('First', '00000000-0000-0000-0000-0000000000c1');
select create_estimate('Other', '00000000-0000-0000-0000-0000000000c1');
select id as e1, current_version_id as v1 from estimates where title = 'First' \gset
select id as e2, current_version_id as v9 from estimates where title = 'Other' \gset
select id as sec1 from estimate_sections where version_id = :'v1' \gset
insert into estimate_lines (id, version_id, section_id, sort_order, measure, quantity) values
  ('00000000-0000-0000-0000-000000000101', :'v1', :'sec1', 1, 'count', 0),
  ('00000000-0000-0000-0000-000000000103', :'v1', :'sec1', 2, 'length', 0);
insert into storage.objects (bucket_id, name) values
  ('drawings', :'e1' || '/00000000-0000-0000-0000-0000000005a1/0/0_0'),
  ('drawings', :'e1' || '/00000000-0000-0000-0000-0000000005a1/thumb'),
  ('drawings', :'e1' || '/00000000-0000-0000-0000-0000000005a7/0/0_0'),
  ('drawings', :'e2' || '/00000000-0000-0000-0000-0000000005a9/0/0_0');
select add_sheet('00000000-0000-0000-0000-0000000005a1', :'e1', 'D1.pdf', 1000, 1, 1, 'E-101', '{0,0,3456,2592}', 0, 1, :'img');
select add_sheet('00000000-0000-0000-0000-0000000005a9', :'e2', 'D2.pdf', 3000, 1, 1, 'E-901', '{0,0,3456,2592}', 0, 1, :'img');
insert into takeoff_sheet_states (version_id, sheet_id, ft_per_pt) values (:'v1', '00000000-0000-0000-0000-0000000005a1', 0.25);

-- a sheet state only for a sheet of the version's own estimate
select throws_ok(format($$insert into takeoff_sheet_states (version_id, sheet_id, is_done) values (%L, '00000000-0000-0000-0000-0000000005a9', true)$$, :'v1'),
                 'P0001', 'sheet belongs to another estimate');
select throws_ok(format($$update takeoff_sheet_states set sheet_id = '00000000-0000-0000-0000-0000000005a9' where version_id = %L$$, :'v1'),
                 'P0001', 'sheet belongs to another estimate');

-- points are [x, y] number pairs
select throws_ok(format($$insert into takeoff_marks (version_id, line_id, sheet_id, points)
                          values (%L, '00000000-0000-0000-0000-000000000103', '00000000-0000-0000-0000-0000000005a1', '[{"x":1},{"x":2}]')$$, :'v1'),
                 '23514', null, 'a point that is not an array is refused');
select throws_ok(format($$insert into takeoff_marks (version_id, line_id, sheet_id, points)
                          values (%L, '00000000-0000-0000-0000-000000000103', '00000000-0000-0000-0000-0000000005a1', '[[0],[0,90]]')$$, :'v1'),
                 '23514', null, 'a point that is not a pair is refused');
select throws_ok(format($$insert into takeoff_marks (version_id, line_id, sheet_id, points)
                          values (%L, '00000000-0000-0000-0000-000000000101', '00000000-0000-0000-0000-0000000005a1', '[[null,1]]')$$, :'v1'),
                 '23514', null, 'a coordinate that is not a number is refused');
select lives_ok(format($$insert into takeoff_marks (version_id, line_id, sheet_id, points)
                         values (%L, '00000000-0000-0000-0000-000000000103', '00000000-0000-0000-0000-0000000005a1', '[[0,0],[0,90.5]]')$$, :'v1'),
                'number pairs are taken');
select is((select quantity from estimate_lines where id = '00000000-0000-0000-0000-000000000103'), 22.63::numeric, 'and measured');

-- the images of a recorded sheet stay while its row does (only a deleted or never-recorded sheet's images go)
set local storage.allow_delete_query = 'true';
delete from storage.objects where bucket_id = 'drawings' and name like :'e1' || '/00000000-0000-0000-0000-0000000005a1/%';
select is((select count(*)::int from storage.objects where name like :'e1' || '/00000000-0000-0000-0000-0000000005a1/%'), 2,
          'a recorded sheet''s images cannot be deleted');
delete from storage.objects where bucket_id = 'drawings' and name = :'e1' || '/00000000-0000-0000-0000-0000000005a7/0/0_0';
select is((select count(*)::int from storage.objects where name like :'e1' || '/00000000-0000-0000-0000-0000000005a7/%'), 0,
          'a cancelled import''s images can');
select lives_ok(format($$select delete_drawing(id) from takeoff_drawings where estimate_id = %L$$, :'e2'));
delete from storage.objects where bucket_id = 'drawings' and name like :'e2' || '/%';
select is((select count(*)::int from storage.objects where name like :'e2' || '/%'), 0, 'and so can a deleted drawing''s');

select * from finish();
rollback;
