-- Device icons: styles, device pins and the job Devices layer (job_device_marks). Fixtures follow 82_job_plans.test.sql.
begin;
create extension if not exists pgtap with schema extensions;
select plan(26);

\set o '00000000-0000-0000-0000-00000000000a'
\set t '00000000-0000-0000-0000-00000000000b'
\set u '00000000-0000-0000-0000-00000000000f'
\set c1 '00000000-0000-0000-0000-0000000000c1'
\set ja '00000000-0000-0000-0000-00000000a001'
\set jb '00000000-0000-0000-0000-00000000a002'
\set jc '00000000-0000-0000-0000-00000000a003'
\set ta1 '00000000-0000-0000-0000-00000000b001'
\set tb1 '00000000-0000-0000-0000-00000000b003'
\set tc1 '00000000-0000-0000-0000-00000000b004'
\set s1 '00000000-0000-0000-0000-0000000005a1'
\set sec2 '00000000-0000-0000-0000-00000000f002'
\set sec3 '00000000-0000-0000-0000-00000000f003'
\set icam '00000000-0000-0000-0000-00000000e001'
\set ianc '00000000-0000-0000-0000-00000000e002'
\set ird '00000000-0000-0000-0000-00000000e003'
\set l1 '00000000-0000-0000-0000-000000000101'
\set l2 '00000000-0000-0000-0000-000000000102'
\set l3 '00000000-0000-0000-0000-000000000103'
\set l4 '00000000-0000-0000-0000-000000000104'
\set l5 '00000000-0000-0000-0000-000000000105'
\set l6 '00000000-0000-0000-0000-000000000106'
\set m1 '00000000-0000-0000-0000-000000000d01'
\set m2 '00000000-0000-0000-0000-000000000d02'
\set m3 '00000000-0000-0000-0000-000000000d03'
\set m4 '00000000-0000-0000-0000-000000000d04'
\set m5 '00000000-0000-0000-0000-000000000d05'
\set m6 '00000000-0000-0000-0000-000000000d06'
\set img '{"tile":1024,"levels":[{"scale":0.5,"width":2048,"height":1536}]}'

insert into auth.users (id, email) values (:'o', 'o@example.test'), (:'t', 't@example.test'), (:'u', 'u@example.test');
insert into profiles (id, full_name, role) values (:'o', 'O', 'office'), (:'t', 'T', 'tech'), (:'u', 'U', 'tech');
insert into customers (id, name) values (:'c1', 'Cust');

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select create_estimate('Icons', :'c1') as e1 \gset
select current_version_id as v1 from estimates where id = :'e1' \gset
select id as sec1 from estimate_sections where version_id = :'v1' \gset
insert into storage.objects (bucket_id, name) values ('drawings', :'e1' || '/' || :'s1' || '/0/0_0');
select add_sheet(:'s1', :'e1', 'Set A.pdf', 1000, 1, 1, 'E-101', '{0,0,3456,2592}', 0, 1, :'img');

reset role;
set local request.jwt.claims = '{}';
select throws_ok($$insert into items (name, device_type, device_style) values ('Bad', 'card_reader', 'dome')$$,
                 '23514', null, 'a camera style on a card reader item is refused');
insert into items (id, name, device_type, device_style) values (:'icam', 'Dome 4MP', 'camera', 'dome'),
  (:'ianc', 'Anchor', null, null), (:'ird', 'Prox reader', 'card_reader', null);
insert into estimate_sections (id, version_id, name, sort_order, is_alternate) values
  (:'sec2', :'v1', 'Lobby', 2, false), (:'sec3', :'v1', 'Garage', 3, false);
insert into estimate_lines (id, version_id, section_id, sort_order, item_id, device_type, measure, description) values
  (:'l1', :'v1', :'sec1', 1, :'icam', 'camera', 'count', 'Cam line'),
  (:'l2', :'v1', :'sec2', 1, :'icam', 'camera', 'count', 'Cam line 2'),
  (:'l3', :'v1', :'sec3', 1, :'icam', 'camera', 'count', 'Unaccepted cam'),
  (:'l4', :'v1', :'sec1', 2, :'ianc', null, 'count', 'Anchors'),
  (:'l5', :'v1', :'sec1', 3, null, 'camera', 'length', 'Camera run');
select lives_ok(format($$insert into estimate_lines (id, version_id, section_id, sort_order, device_type, device_style, measure, description)
                         values (%L, %L, %L, 4, 'camera', 'ptz', 'count', 'Spare PTZ')$$, :'l6', :'v1', :'sec1'),
                'a ptz style on a camera line saves');
select throws_ok(format($$update estimate_lines set device_style = 'reader_keypad' where id = %L$$, :'l1'), '23514', null,
                 'a keypad reader style on a camera line is refused');
select throws_ok(format($$update estimate_lines set device_type = null, device_style = 'reader_keypad' where id = %L$$, :'l1'), '23514', null,
                 'and an untyped line is checked against its item''s type');
insert into items (id, name, device_type, device_style) values ('00000000-0000-0000-0000-00000000e009', 'Retyped', 'camera', 'bullet');
update items set device_type = 'wap' where id = '00000000-0000-0000-0000-00000000e009';
select is((select device_style::text from items where id = '00000000-0000-0000-0000-00000000e009'), null,
          'retyping an item drops a style that no longer fits');
insert into estimate_lines (id, version_id, section_id, sort_order, device_type, device_style, measure, description)
  values ('00000000-0000-0000-0000-000000000109', :'v1', :'sec1', 9, 'camera', 'box', 'count', 'Retyped line');
update estimate_lines set device_type = 'wap' where id = '00000000-0000-0000-0000-000000000109';
select is((select device_style::text from estimate_lines where id = '00000000-0000-0000-0000-000000000109'), null,
          'and so does retyping a line');
insert into takeoff_sheet_states (version_id, sheet_id, ft_per_pt) values (:'v1', :'s1', 0.25);
insert into takeoff_marks (id, version_id, line_id, sheet_id, points) values
  (:'m1', :'v1', :'l1', :'s1', '[[100,200]]'), (:'m2', :'v1', :'l2', :'s1', '[[300,400]]'),
  (:'m3', :'v1', :'l3', :'s1', '[[500,600]]'), (:'m4', :'v1', :'l4', :'s1', '[[700,800]]'),
  (:'m5', :'v1', :'l5', :'s1', '[[0,0],[10,10]]'), (:'m6', :'v1', :'l6', :'s1', '[[900,1000]]');

insert into jobs (id, job_number, customer_id, title, estimate_id, baseline_version_id) values (:'ja', 98101, :'c1', 'A', :'e1', :'v1');
insert into jobs (id, job_number, customer_id, title) values (:'jb', 98102, :'c1', 'B'), (:'jc', 98103, :'c1', 'C');
set local lve.baseline_write = 'on';   -- the fixture's accepted sections
insert into job_baseline (job_id, section_id, section_name, sort_order, is_alternate, material_cost_cents, labour_cost_cents,
                          overhead_cents, material_sell_cents, labour_sell_cents, sell_cents, labour_hours) values
  (:'ja', :'sec1', 'Main', 1, false, 0, 0, 0, 0, 0, 0, 0), (:'ja', :'sec2', 'Lobby', 2, false, 0, 0, 0, 0, 0, 0, 0);
insert into tasks (id, job_id, title) values (:'ta1', :'ja', 'Mount'), (:'tb1', :'jb', 'B task'), (:'tc1', :'jc', 'C task');
insert into task_assignees (task_id, job_id, user_id) values (:'ta1', :'ja', :'t'), (:'tb1', :'jb', :'u'), (:'tc1', :'jc', :'t');
insert into device_slots (job_id, device_type, label, takeoff_mark_id) values (:'ja', 'camera', 'CAM-07', :'m1');
set local session_replication_role = replica;
update jobs set status = 'complete' where id = :'jc';
set local session_replication_role = origin;

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select seed_job_sheets(:'ja');
select id as js1 from job_sheets where takeoff_sheet_id = :'s1' \gset
select create_pinned_device(:'ja', :'js1', 10, 20, 'camera', 'dome', ' CAM-25 ', 'By the door') as pd \gset
select results_eq(format($$select kind::text, device_type::text, device_style::text, label, note, created_by from plan_pins where id = %L$$, :'pd'),
                  format($$values ('device', 'camera', 'dome', 'CAM-25', 'By the door', %L::uuid)$$, :'t'),
                  'T drops a dome camera pin labelled CAM-25');
select throws_ok(format($$select create_pinned_device(%L, %L, 1, 1, 'camera')$$, :'jc', :'js1'), '42501', null,
                 'T cannot drop a device on a complete job');
select throws_ok(format($$select create_pinned_device(%L, %L, 1, 1, 'wap', 'dome')$$, :'ja', :'js1'), '23514', null,
                 'nor a dome style on a WAP');
select lives_ok(format($$select move_pin(%L, 11, 21)$$, :'pd'), 'T moves their device pin');
select results_eq(format($$select mark_id, job_sheet_id, x, y, device_type::text, device_style::text, item_name, slot_label
                          from job_device_marks(%L) order by mark_id$$, :'ja'),
                  format($$values (%L::uuid, %L::uuid, 100::numeric, 200::numeric, 'camera', 'dome', 'Dome 4MP', 'CAM-07'),
                                  (%L::uuid, %L::uuid, 300::numeric, 400::numeric, 'camera', 'dome', 'Dome 4MP', null),
                                  (%L::uuid, %L::uuid, 900::numeric, 1000::numeric, 'camera', 'ptz', 'Spare PTZ', null)$$,
                         :'m1', :'js1', :'m2', :'js1', :'m6', :'js1'),
                  'typed count marks of accepted sections only: not section 3, the untyped anchors or the camera run');
select unalike(pg_get_function_result('public.job_device_marks(uuid)'::regprocedure), '%cost%', 'no cost column');
select unalike(pg_get_function_result('public.job_device_marks(uuid)'::regprocedure), '%price%', 'no price column');
select unalike(pg_get_function_result('public.job_device_marks(uuid)'::regprocedure), '%cents%', 'no cents column');
select unalike(pg_get_function_result('public.job_device_marks(uuid)'::regprocedure), '%quantity%', 'no quantity column');

set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000f","role":"authenticated"}';
select is((select count(*)::int from job_device_marks(:'ja')), 0, 'U reads no marks of job A');
select throws_ok(format($$select create_pinned_device(%L, %L, 1, 1, 'camera')$$, :'ja', :'js1'), '42501', null,
                 'and cannot drop a device on it');

reset role;
set local request.jwt.claims = '{}';
select throws_ok(format($$insert into plan_pins (created_by, job_id, sheet_id, x, y, kind, device_type, task_id)
                         values (%L, %L, %L, 1, 1, 'device', 'camera', %L)$$, :'t', :'ja', :'js1', :'ta1'),
                 '23514', null, 'a device pin cannot point at a task');
update estimate_lines set device_type = 'speaker' where id = :'l2';
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select results_eq(format($$select device_type::text, device_style::text from job_device_marks(%L) where mark_id = %L$$, :'ja', :'m2'),
                  $$values ('speaker', null::text)$$, 'a re-typed line shows its new type, without the item''s camera style');
reset role;
update estimate_lines set device_type = 'other' where id = :'l2';
-- a PTZ override on an untyped line of a camera item, then the item is retyped: the line's style goes stale
insert into items (id, name, device_type) values ('00000000-0000-0000-0000-00000000e00a', 'Guessed cam', 'camera');
insert into estimate_lines (id, version_id, section_id, sort_order, item_id, device_style, measure, description)
  values ('00000000-0000-0000-0000-00000000010a', :'v1', :'sec1', 10, '00000000-0000-0000-0000-00000000e00a', 'ptz', 'count', 'Stale PTZ');
update items set device_type = 'card_reader' where id = '00000000-0000-0000-0000-00000000e00a';
set local role authenticated;
select is((select count(*)::int from job_device_marks(:'ja') where mark_id = :'m2'), 0, 'a line typed other is untyped: no device');
select lives_ok(format($$select private.copy_version(%L, %L, 3)$$, :'v1', :'e1'), 'a revision lives past a stale line style');
select is((select l.device_style::text from estimate_lines l join estimate_versions v on v.id = l.version_id
           where v.estimate_id = :'e1' and v.version_no = 3 and l.description = 'Stale PTZ'), null, 'and drops it');
select private.copy_version(:'v1', :'e1', 2) as v2 \gset
select is((select device_style::text from estimate_lines where version_id = :'v2' and description = 'Spare PTZ'), 'ptz',
          'a revision keeps the line''s own style');
reset role;
delete from takeoff_marks where id = :'m1';
select is((select takeoff_mark_id from device_slots where label = 'CAM-07'), null::uuid, 'a deleted mark leaves its slot, unlinked');
-- Slots loaded before marks were remembered: m6 is the one recordable mark left, so the first slot (a camera) takes it
delete from device_slots where job_id = :'ja';
insert into device_slots (job_id, device_type, label, sort_order) values (:'ja', 'camera', 'CAM-01', 0), (:'ja', 'card_reader', 'RDR-01', 1);
select private.link_device_slots();
select is((select slot_label from job_device_marks(:'ja') where mark_id = :'m6'), 'CAM-01', 'an old slot is linked to its mark');
select is((select takeoff_mark_id from device_slots where label = 'RDR-01'), null::uuid, 'and a slot with no mark of its type stays unlinked');

select * from finish();
rollback;
