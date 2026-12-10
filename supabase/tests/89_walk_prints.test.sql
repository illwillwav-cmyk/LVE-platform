-- 20261209070000_walk_prints.sql: prints and their markup on a job walk. Office, supervisor and the walk's tech add, edit
-- and delete; another tech sees nothing; tiles mirror walk photos; pin photos stay walk photos; the convert makes each
-- print a takeoff sheet (same id, tiles where they are, the walk's scale) and the walk's markup goes read only.
-- O = office, S = supervisor, T = W1's tech, U = another tech.
begin;
create extension if not exists pgtap with schema extensions;
select plan(52);

\set o '00000000-0000-0000-0000-00000000000a'
\set s '00000000-0000-0000-0000-00000000000f'
\set t '00000000-0000-0000-0000-00000000000b'
\set u '00000000-0000-0000-0000-00000000000c'
\set w1 '00000000-0000-0000-0000-0000000000a1'
\set w2 '00000000-0000-0000-0000-0000000000a2'
\set p1 '00000000-0000-0000-0000-0000000000d1'
\set p2 '00000000-0000-0000-0000-0000000000d2'
\set p3 '00000000-0000-0000-0000-0000000000d3'
\set pu '00000000-0000-0000-0000-0000000000d9'
\set m1 '00000000-0000-0000-0000-0000000000e1'
\set m2 '00000000-0000-0000-0000-0000000000e2'
\set cam '00000000-0000-0000-0000-0000000000f1'

insert into auth.users (id, email) values (:'o', 'o@example.test'), (:'s', 's@example.test'), (:'t', 't@example.test'), (:'u', 'u@example.test');
insert into profiles (id, full_name, role) values (:'o', 'Olive Office', 'office'), (:'s', 'Sam Super', 'supervisor'),
  (:'t', 'Ana Tech', 'tech'), (:'u', 'Devon Tech', 'tech');
insert into customers (id, name) values ('00000000-0000-0000-0000-0000000000c1', 'Cust');
insert into job_walks (id, title, visit_assignee_id, customer_id) values
  (:'w1', 'Gate walk', :'t', '00000000-0000-0000-0000-0000000000c1'), (:'w2', 'Barn walk', :'u', null);
insert into items (id, name, unit, device_type, device_style, hfov_deg, unit_cost_cents) values (:'cam', 'Bullet cam', 'ea', 'camera', 'bullet', 98.3, 25000);
-- tiles already stored for the prints the test adds (the row needs its overview first)
insert into storage.objects (bucket_id, name) values ('drawings', 'walks/' || :'w1' || '/' || :'p1' || '/0/0_0'),
  ('drawings', 'walks/' || :'w1' || '/' || :'p3' || '/0/0_0'), ('drawings', 'walks/' || :'w2' || '/' || :'pu' || '/0/0_0');
insert into job_walk_prints (id, walk_id, file_name, size_bytes, page_count, page_no, page_box, page_rotate, images)
  values (:'pu', :'w2', 'barn.pdf', 10, 1, 1, '{0,0,612,792}', 0, '{"tile":1024,"levels":[]}');
create function pg_temp.print_sql(p_id text, p_walk text, p_page int) returns text language sql as $$
  select format($q$insert into job_walk_prints (id, walk_id, file_name, size_bytes, page_count, page_no, page_box, page_rotate, images)
    values (%L, %L, 'site.pdf', 1000, 3, %s, '{0,0,612,792}', 0, '{"tile":1024,"levels":[{"scale":1,"width":612,"height":792}]}')$q$, p_id, p_walk, p_page)
$$;
grant execute on function pg_temp.print_sql(text, text, int) to authenticated;

-- storage.objects rows are deleted directly here; the API deletes them in the app
set local storage.allow_delete_query = 'true';

-- ---- the walk's tech
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select is(private.can_edit_walk(:'w1'), true, 'the assigned tech may edit their walk');
select is(private.can_edit_walk(:'w2'), false, 'and not another''s');
select lives_ok(pg_temp.print_sql(:'p1', :'w1', 1), 'the tech adds a print to their walk');
select throws_ok(pg_temp.print_sql(:'p2', :'w1', 2), '42501', null, 'not before its overview tile is stored');
select lives_ok(format($$insert into storage.objects (bucket_id, name) values ('drawings', %L)$$, 'walks/' || :'w1' || '/' || :'p2' || '/0/0_0'),
  'uploads a tile into their walk');
select lives_ok(pg_temp.print_sql(:'p2', :'w1', 2), 'then the print goes in');
select throws_ok(format($$insert into storage.objects (bucket_id, name) values ('drawings', %L)$$, 'walks/' || :'w2' || '/x/0/0_0'),
  '42501', null, 'cannot upload a tile into another''s walk');
select lives_ok(format($$update job_walk_prints set ft_per_pt = 0.5, name = 'E1.1' where id = %L$$, :'p1'), 'sets the scale and name');
select throws_ok(format($$update job_walk_prints set walk_id = %L where id = %L$$, :'w2', :'p1'), '42501', null, 'cannot move a print to another walk');
select lives_ok(format($$insert into job_walk_print_marks (id, walk_id, print_id, kind, points, device_type, device_style, item_id, label)
  values (%L, %L, %L, 'device', '[[100,200]]', 'camera', 'bullet', %L, 'NE corner')$$, :'m1', :'w1', :'p1', :'cam'), 'drops a camera pin linked to the catalogue');
select lives_ok(format($$insert into job_walk_print_marks (id, walk_id, print_id, kind, points, note)
  values (%L, %L, %L, 'cable', '[[0,0],[30,40]]', '')$$, :'m2', :'w1', :'p1'), 'draws a cable run');
select lives_ok(format($$insert into job_walk_print_marks (walk_id, print_id, kind, points, note) values (%L, %L, 'question', '[[5,5]]', 'Where is the IDF?')$$, :'w1', :'p1'),
  'asks a question');
select lives_ok(format($$insert into job_walk_print_marks (walk_id, print_id, kind, points, color) values (%L, %L, 'cloud', '[[5,5],[50,60]]', '#3b82f6')$$, :'w1', :'p1'),
  'clouds an area in blue');
select throws_ok(format($$insert into job_walk_print_marks (walk_id, print_id, kind, points, note) values (%L, %L, 'text', '[[5,5]]', ' ')$$, :'w1', :'p1'),
  '23514', null, 'a text mark needs words');
select throws_ok(format($$insert into job_walk_print_marks (walk_id, print_id, kind, points) values (%L, %L, 'note', '[[5,5],[6,6]]')$$, :'w1', :'p1'),
  '23514', null, 'a pin is one point');
select throws_ok(format($$insert into job_walk_print_marks (walk_id, print_id, kind, points, fov_angle) values (%L, %L, 'note', '[[5,5]]', 90)$$, :'w1', :'p1'),
  '23514', null, 'only a device has a view cone');
select throws_ok(format($$insert into job_walk_print_marks (walk_id, print_id, kind, points) values (%L, %L, 'note', '[[5,5]]')$$, :'w1', :'pu'),
  '23503', null, 'a mark''s print is on the mark''s own walk');
select lives_ok(format($$update job_walk_print_marks set fov_dir = 45, fov_angle = 99, fov_range = 120 where id = %L$$, :'m1'), 'aims the camera');
select lives_ok(format($$update job_walk_print_marks set note = 'Over the gate' where id = %L$$, :'m1'), 'one field at a time');
select results_eq(format($$select fov_angle::numeric, note from job_walk_print_marks where id = %L$$, :'m1'), $$values (99::numeric, 'Over the gate')$$,
  'a save of one field keeps the others');
select throws_ok(format($$update job_walk_print_marks set kind = 'note' where id = %L$$, :'m1'), '42501', null, 'cannot change what a mark is');
select results_eq($$select * from walk_camera_items()$$, format($$values (%L::uuid, 'Bullet cam'::text, 'bullet'::device_style, 98.3::numeric)$$, :'cam'),
  'reads the catalogue cameras'' angles, never their cost');
insert into job_walk_photos (walk_id, storage_path, print_mark_id) values (:'w1', :'w1' || '/pin.jpg', :'m1');
select is((select count(*)::int from job_walk_photos where print_mark_id = :'m1'), 1, 'a photo on their pin');
select throws_ok(format($$insert into job_walk_photos (walk_id, storage_path, print_mark_id) values (%L, %L, %L)$$, :'w1', :'w1' || '/x.jpg', '00000000-0000-0000-0000-0000000000e9'),
  '23503', null, 'a photo''s pin is on its own walk');
select is((select count(*)::int from job_walk_prints), 2, 'the tech sees only their walk''s prints');
select is((select count(*)::int from storage.objects where bucket_id = 'drawings'), 3, 'and only its tiles');

-- ---- the other tech
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000c","role":"authenticated"}';
select is((select count(*)::int from job_walk_prints where walk_id = :'w1'), 0, 'an unassigned tech sees none of the walk''s prints');
select is((select count(*)::int from job_walk_print_marks), 0, 'nor its marks');
select is((select count(*)::int from storage.objects where bucket_id = 'drawings' and name like 'walks/' || :'w1' || '/%'), 0, 'nor its tiles');
select throws_ok(format($$insert into job_walk_print_marks (walk_id, print_id, kind, points) values (%L, %L, 'note', '[[5,5]]')$$, :'w1', :'p1'),
  '42501', null, 'cannot add a mark');
update job_walk_print_marks set note = 'hacked' where id = :'m1';
delete from job_walk_print_marks where id = :'m2';
delete from job_walk_prints where id = :'p1';

-- ---- the supervisor
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000f","role":"authenticated"}';
select results_eq(format($$select note from job_walk_print_marks where id = %L$$, :'m1'), $$values ('Over the gate')$$, 'the other tech changed nothing');
select is((select count(*)::int from job_walk_prints where walk_id = :'w1'), 2, 'nor deleted anything');
select lives_ok(format($$update job_walk_print_marks set label = 'Gate' where id = %L$$, :'m1'), 'a supervisor edits a mark');
select lives_ok(format($$delete from job_walk_print_marks where id = %L$$, :'m2'), 'and deletes one');
select lives_ok(format($$delete from job_walk_prints where id = %L$$, :'p2'), 'and a print');
select lives_ok(format($$delete from storage.objects where bucket_id = 'drawings' and name = %L$$, 'walks/' || :'w1' || '/' || :'p2' || '/0/0_0'),
  'whose tiles can go once its row is gone');
select is((select count(*)::int from storage.objects where name = 'walks/' || :'w1' || '/' || :'p2' || '/0/0_0'), 0, 'and do');
delete from storage.objects where bucket_id = 'drawings' and name = 'walks/' || :'w1' || '/' || :'p1' || '/0/0_0';
select is((select count(*)::int from storage.objects where name = 'walks/' || :'w1' || '/' || :'p1' || '/0/0_0'), 1, 'a live print''s tiles stay');

-- ---- the office
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select lives_ok(pg_temp.print_sql(:'p3', :'w1', 3), 'the office adds a print while setting up the walk');
insert into storage.objects (bucket_id, name) values ('drawings', 'walks/' || :'w1' || '/00000000-0000-0000-0000-0000000000d9/0/0_0');
select throws_ok(pg_temp.print_sql('00000000-0000-0000-0000-0000000000d9', :'w1', 3), '23505', null,
  'the same page of the same file goes on a walk once (two people adding it at once)');
delete from storage.objects where bucket_id = 'drawings' and name = 'walks/' || :'w1' || '/' || :'p1' || '/0/0_0';
select is((select count(*)::int from storage.objects where name = 'walks/' || :'w1' || '/' || :'p1' || '/0/0_0'), 1, 'not even the office deletes a live print''s tiles');
select convert_job_walk_to_estimate(:'w1') as est \gset
select results_eq(format($$select s.id, s.name, s.images->>'prefix', d.file_name from takeoff_sheets s join takeoff_drawings d on d.id = s.drawing_id
  where d.estimate_id = %L order by s.page_no$$, :'est'),
  format($$values (%L::uuid, 'E1.1', %L, 'site.pdf'), (%L::uuid, 'site.pdf', %L, 'site.pdf')$$, :'p1', 'walks/' || :'w1', :'p3', 'walks/' || :'w1'),
  'the convert makes each print a takeoff sheet with its own id and tiles');
select results_eq(format($$select st.sheet_id, st.ft_per_pt from takeoff_sheet_states st join estimates e on e.current_version_id = st.version_id where e.id = %L$$, :'est'),
  format($$values (%L::uuid, 0.5::numeric)$$, :'p1'), 'with the walk''s scale');
select is((select count(*)::int from takeoff_marks m join estimates e on e.current_version_id = m.version_id where e.id = :'est'), 0,
  'and no takeoff marks: the walk''s markup is a reference, not a count');
select is((select count(*)::int from job_walk_print_marks where print_id = :'p1'), 3, 'the office reads the reference layer by sheet id');
update job_walk_print_marks set note = 'late' where id = :'m1';
select results_eq(format($$select note from job_walk_print_marks where id = %L$$, :'m1'), $$values ('Over the gate')$$, 'a converted walk''s markup is read only');
delete from job_walk_prints where id = :'p1';
select is((select count(*)::int from job_walk_prints where id = :'p1'), 1, 'and its prints stay');

-- ---- a supervisor sets the converted walk back to draft by hand: the estimate's sheets still keep their markup and tiles
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000f","role":"authenticated"}';
update job_walks set status = 'draft' where id = :'w1';
select is((select status from job_walks where id = :'w1'), 'draft', '(the supervisor may set the status)');
delete from job_walk_prints where id = :'p1';
select is((select count(*)::int from job_walk_prints where id = :'p1'), 1, 'but its prints stay: it was converted');
delete from storage.objects where bucket_id = 'drawings' and name = 'walks/' || :'w1' || '/' || :'p1' || '/0/0_0';
select is((select count(*)::int from storage.objects where name = 'walks/' || :'w1' || '/' || :'p1' || '/0/0_0'), 1,
  'and the takeoff sheet''s tiles stay, though a supervisor cannot read takeoff sheets');

-- ---- the tech, after the convert
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select throws_ok(format($$insert into job_walk_print_marks (walk_id, print_id, kind, points) values (%L, %L, 'note', '[[5,5]]')$$, :'w1', :'p1'),
  '42501', null, 'the tech cannot add to a converted walk');

-- ---- a pin deleted keeps its photo (as the service role: the walk is converted)
reset role;
delete from job_walk_print_marks where id = :'m1';
select is((select count(*)::int from job_walk_photos where storage_path = :'w1' || '/pin.jpg' and print_mark_id is null), 1,
  'deleting a pin keeps its photo as a walk photo');

select * from finish();
rollback;
