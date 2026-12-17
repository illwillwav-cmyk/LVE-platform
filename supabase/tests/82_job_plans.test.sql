begin;
create extension if not exists pgtap with schema extensions;
select plan(77);

-- Job plans with pins (spec 2026-12-05-lve-job-plans-pins-design.md): a job's sheets (its estimate's takeoff sheets
-- plus job uploads), pins of four kinds, and who sees and writes them. A tech on job A sees nothing of job B.

\set o '00000000-0000-0000-0000-00000000000a'
\set t '00000000-0000-0000-0000-00000000000b'
\set s '00000000-0000-0000-0000-00000000000d'
\set t2 '00000000-0000-0000-0000-00000000000e'
\set u '00000000-0000-0000-0000-00000000000f'
\set c1 '00000000-0000-0000-0000-0000000000c1'
\set ja '00000000-0000-0000-0000-00000000a001'
\set jb '00000000-0000-0000-0000-00000000a002'
\set jc '00000000-0000-0000-0000-00000000a003'
\set ta1 '00000000-0000-0000-0000-00000000b001'
\set ta2 '00000000-0000-0000-0000-00000000b002'
\set tb1 '00000000-0000-0000-0000-00000000b003'
\set tc1 '00000000-0000-0000-0000-00000000b004'
\set s1 '00000000-0000-0000-0000-0000000005a1'
\set s2 '00000000-0000-0000-0000-0000000005a2'
\set s3 '00000000-0000-0000-0000-0000000005a3'
\set sx '00000000-0000-0000-0000-0000000005a9'
\set sb '00000000-0000-0000-0000-00000000c002'
\set sc '00000000-0000-0000-0000-00000000c003'
\set ub '00000000-0000-0000-0000-00000000d002'
\set uc '00000000-0000-0000-0000-00000000d003'
\set pb '00000000-0000-0000-0000-00000000e002'
\set pc '00000000-0000-0000-0000-00000000e003'
\set ns1 '00000000-0000-0000-0000-00000000c101'
\set ns2 '00000000-0000-0000-0000-00000000c102'
\set pp '00000000-0000-0000-0000-00000000e101'
\set img '{"tile":1024,"levels":[{"scale":0.5,"width":2048,"height":1536}]}'
\set meta '{"images":{"tile":1024,"levels":[]},"page_box":[0,0,3456,2592],"page_rotate":0,"user_unit":1,"sheet_number":"R-1","title":"Riser"}'

-- fixtures, as postgres: O office, S supervisor, T and T2 techs on job A, U a tech on job B only
insert into auth.users (id, email) values (:'o', 'o@example.test'), (:'t', 't@example.test'), (:'s', 's@example.test'),
  (:'t2', 't2@example.test'), (:'u', 'u@example.test');
insert into profiles (id, full_name, role) values (:'o', 'O', 'office'), (:'t', 'T', 'tech'), (:'s', 'S', 'supervisor'),
  (:'t2', 'T2', 'tech'), (:'u', 'U', 'tech');
insert into customers (id, name) values (:'c1', 'Cust');

-- as O: estimate E1 with two takeoff sheets, estimate E2 with one
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select create_estimate('Plans', :'c1') as e1 \gset
select create_estimate('Other', :'c1') as e2 \gset
select current_version_id as v1 from estimates where id = :'e1' \gset
insert into storage.objects (bucket_id, name) values ('drawings', :'e1' || '/' || :'s1' || '/0/0_0'),
  ('drawings', :'e1' || '/' || :'s2' || '/0/0_0'), ('drawings', :'e2' || '/' || :'sx' || '/0/0_0');
select add_sheet(:'s1', :'e1', 'Set A.pdf', 1000, 2, 1, 'E-101', '{0,0,3456,2592}', 0, 1, :'img');
select add_sheet(:'s2', :'e1', 'Set A.pdf', 1000, 2, 2, 'E-102', '{0,0,3456,2592}', 90, 1, :'img');
select add_sheet(:'sx', :'e2', 'Other.pdf', 1000, 1, 1, 'X-1', '{0,0,3456,2592}', 0, 1, :'img');
select id as d1 from takeoff_drawings where estimate_id = :'e1' \gset
select id as dx from takeoff_drawings where estimate_id = :'e2' \gset

-- as postgres: job A on E1, job B (no estimate) with an uploaded sheet and U's pin, job C complete with T's pin
reset role;
set local request.jwt.claims = '{}';
insert into jobs (id, job_number, customer_id, title, estimate_id, baseline_version_id) values (:'ja', 98001, :'c1', 'A', :'e1', :'v1');
insert into jobs (id, job_number, customer_id, title) values (:'jb', 98002, :'c1', 'B'), (:'jc', 98003, :'c1', 'C');
insert into tasks (id, job_id, title) values (:'ta1', :'ja', 'Pull cable'), (:'ta2', :'ja', 'Mount'), (:'tb1', :'jb', 'B task'),
  (:'tc1', :'jc', 'C task');
insert into task_assignees (task_id, job_id, user_id) values (:'ta1', :'ja', :'t'), (:'ta2', :'ja', :'t2'), (:'tb1', :'jb', :'u'),
  (:'tc1', :'jc', :'t');
insert into job_plan_uploads (id, job_id, file_name, size_bytes, page_count) values (:'ub', :'jb', 'B.pdf', 10, 1), (:'uc', :'jc', 'C.pdf', 10, 1);
insert into job_sheets (id, job_id, upload_id, page_no, images, page_box, page_rotate) values
  (:'sb', :'jb', :'ub', 1, :'img', '{0,0,10,10}', 0), (:'sc', :'jc', :'uc', 1, :'img', '{0,0,10,10}', 0);
insert into storage.objects (bucket_id, name) values ('drawings', 'jobs/' || :'jb' || '/' || :'sb' || '/0/0_0');
insert into plan_pins (id, created_by, job_id, sheet_id, x, y, kind, task_id) values
  (:'pb', :'u', :'jb', :'sb', 1, 1, 'task', :'tb1'), (:'pc', :'t', :'jc', :'sc', 1, 1, 'task', :'tc1');
set local session_replication_role = replica;   -- skip the closeout guard, for the fixture only
update jobs set status = 'complete' where id = :'jc';
set local session_replication_role = origin;

select throws_ok(format($$insert into plan_pins (created_by, job_id, sheet_id, x, y, kind, task_id, roadblock_id)
                         values (%L, %L, %L, 1, 1, 'task', %L, gen_random_uuid())$$, :'u', :'jb', :'sb', :'tb1'),
                 '23514', null, 'a pin has exactly one target, the one its kind names');
select throws_ok(format($$insert into plan_pins (created_by, job_id, sheet_id, x, y, kind, task_id) values (%L, %L, %L, 1, 1, 'rfi', %L)$$, :'u', :'jb', :'sb', :'tb1'),
                 '23514', null, 'and that target matches its kind');
select throws_ok(format($$insert into job_sheets (job_id, page_no, images, page_box, page_rotate) values (%L, 1, '{}', '{0,0,1,1}', 0)$$, :'jb'),
                 '23514', null, 'a job sheet is a takeoff sheet or an upload''s page');

-- as T: seeding on first open, and only job A
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select is(seed_job_sheets(:'ja'), 2, 'first open adds the estimate''s two takeoff sheets');
select is(seed_job_sheets(:'ja'), 0, 'a second open adds nothing');
select results_eq($$select sheet_number, page_no, takeoff_sheet_id, upload_id, version, archived from job_sheets
                    where job_id <> '00000000-0000-0000-0000-00000000a003' order by sort_order$$,
                  format($$values ('E-101', 1, %L::uuid, null::uuid, 1, false), ('E-102', 2, %L::uuid, null::uuid, 1, false)$$, :'s1', :'s2'),
                  'T reads A''s sheets, numbered from the takeoff sheet names, and none of B''s');
select throws_ok(format($$select seed_job_sheets(%L)$$, :'jb'), '42501', null, 'T cannot seed a job they are not on');
select id as js1 from job_sheets where takeoff_sheet_id = :'s1' \gset
select results_eq($$select name from storage.objects where bucket_id = 'drawings' order by name$$,
                  format($$values (%L::text), (%L)$$, :'e1' || '/' || :'s1' || '/0/0_0', :'e1' || '/' || :'s2' || '/0/0_0'),
                  'T reads the tiles of A''s sheets only: not E2''s, not B''s');
select results_eq($$select title from tasks order by title$$, $$values ('C task'), ('Mount'), ('Pull cable')$$,
                  'T reads every task of the jobs they are on (all of A''s), none of B''s');
update tasks set status = 'in_progress' where id = :'ta2';
select is((select status::text from tasks where id = :'ta2'), 'todo', 'but cannot change a task they are not on');

-- T drops a task pin
select create_pinned_task(:'ja', :'js1', 100.5, 200.25, 'Fix drop', 'By the door', 'high', null) as pt \gset
select results_eq(format($$select t.title, t.description, t.priority::text, t.section_id, t.created_by from tasks t
                          join plan_pins p on p.task_id = t.id where p.id = %L$$, :'pt'),
                  format($$values ('Fix drop', 'By the door', 'high', null::uuid, %L::uuid)$$, :'t'),
                  'a task pin makes a hand-added task, made by T');
select is((select count(*)::int from task_assignees a join plan_pins p on p.task_id = a.task_id where p.id = :'pt' and a.user_id = :'t'), 1,
          'and T is assigned to it');
select lives_ok(format($$update tasks set status = 'in_progress' where id = (select task_id from plan_pins where id = %L)$$, :'pt'),
                'T updates their new task');
select is((select t.status::text from tasks t join plan_pins p on p.task_id = t.id where p.id = :'pt'), 'in_progress', 'and it took');
select results_eq(format($$select kind::text, x, y, created_by from plan_pins where job_id in (%L, %L)$$, :'ja', :'jb'),
                  format($$values ('task', 100.5, 200.25, %L::uuid)$$, :'t'), 'T reads their pin and none of B''s');
select throws_ok(format($$select create_pinned_task(%L, %L, 1, 1, 'x', '', 'normal', null)$$, :'jb', :'sb'), '42501', null,
                 'T cannot pin on B');
select throws_ok(format($$select create_pinned_task(%L, %L, 1, 1, 'x', '', 'normal', null)$$, :'jc', :'sc'), '42501', null,
                 'nor on a complete job');
select throws_ok(format($$select create_pinned_task(%L, %L, 1, 1, 'x', '', 'normal', null)$$, :'ja', :'sb'), '23503', null,
                 'nor on another job''s sheet');
select throws_ok(format($$insert into plan_pins (job_id, sheet_id, x, y, kind, task_id) values (%L, %L, 1, 1, 'task', %L)$$, :'ja', :'js1', :'ta1'),
                 '42501', null, 'pins are written only through the functions');
select throws_ok(format($$select move_pin(%L, 2, 2)$$, :'pc'), '42501', null, 'a pin on a complete job does not move');
select throws_ok(format($$select delete_pin(%L)$$, :'pc'), '42501', null, 'nor go');

-- problem pins: the roadblock rules
select create_pinned_problem(:'ja', :'js1', 5, 5, 'problem', 'No power', :'ta1') as pr \gset
select results_eq(format($$select b.reason, b.task_id, b.author_id from roadblocks b join plan_pins p on p.roadblock_id = b.id where p.id = %L$$, :'pr'),
                  format($$values ('No power', %L::uuid, %L::uuid)$$, :'ta1', :'t'), 'a problem pin raises a roadblock by T');
select is((select status::text from tasks where id = :'ta1'), 'blocked', 'which blocks T''s task');
select throws_ok(format($$select create_pinned_problem(%L, %L, 5, 5, 'problem', 'x', %L)$$, :'ja', :'js1', :'ta2'), '42501', null,
                 'T cannot block a task they are not on');
select lives_ok(format($$select create_pinned_problem(%L, %L, 6, 6, 'problem', 'Water leak', null)$$, :'ja', :'js1'),
                'a problem pin may have no task');

-- photo pins: <job>/plans/<uid>/<pin>/<file>
select lives_ok(format($$insert into storage.objects (bucket_id, name) values ('job-files', %L)$$,
                       :'ja' || '/plans/' || :'t' || '/' || :'pp' || '/p.jpg'), 'T uploads a plan photo on A');
select throws_ok(format($$insert into storage.objects (bucket_id, name) values ('job-files', %L)$$,
                        :'jb' || '/plans/' || :'t' || '/' || :'pp' || '/p.jpg'), '42501', null, 'but not on B');
select throws_ok(format($$select create_pinned_photo(%L, %L, 1, 1, %L, 'image/jpeg', 10)$$, :'ja', :'js1',
                        :'ja' || '/plans/' || :'t2' || '/' || :'pp' || '/p.jpg'), '42501', null, 'a photo pin names T''s own folder');
select throws_ok(format($$select create_pinned_photo(%L, %L, 1, 1, %L, 'image/jpeg', 10)$$, :'ja', :'js1',
                        :'ja' || '/plans/' || :'t' || '/' || :'pp' || '/q.jpg'), 'photo not uploaded');
select is(create_pinned_photo(:'ja', :'js1', 7, 8, :'ja' || '/plans/' || :'t' || '/' || :'pp' || '/p.jpg', 'image/jpeg', 10),
          :'pp'::uuid, 'the photo pin takes the id its folder names');
select results_eq(format($$select f.kind::text, f.file_name, f.plan_pin_id from job_files f join plan_pins p on p.job_file_id = f.id where p.id = %L$$, :'pp'),
                  format($$values ('photo', 'p.jpg', %L::uuid)$$, :'pp'), 'and is a job photo on that pin');

-- T moves their own pin; T cannot do the leads' sheet work
select lives_ok(format($$select move_pin(%L, 300, 400)$$, :'pt'), 'T moves their own pin');
select results_eq(format($$select x, y from plan_pins where id = %L$$, :'pt'), $$values (300::numeric, 400::numeric)$$, 'to the new spot');
select throws_ok(format($$insert into storage.objects (bucket_id, name) values ('drawings', %L)$$, 'jobs/' || :'ja' || '/' || :'ns2' || '/0/0_0'),
                 '42501', null, 'T cannot store a job sheet image');
select throws_ok(format($$insert into job_plan_uploads (job_id, file_name, size_bytes, page_count) values (%L, 'x.pdf', 1, 1)$$, :'ja'),
                 '42501', null, 'nor record an upload');
select throws_ok(format($$select add_job_sheet(%L, %L, %L, 1, %L)$$, :'ja', :'ub', :'ns2', :'meta'), '42501', null, 'nor add a sheet');
update job_sheets set archived = true where id = :'js1';
select is((select archived from job_sheets where id = :'js1'), false, 'nor archive one');
select throws_ok(format($$select pin_rfi(%L, %L, 1, 1, gen_random_uuid())$$, :'ja', :'js1'), '42501', null, 'nor pin an RFI');

-- as T2: everyone on A sees T's pins, the task and the photo; only the creator, office or leads move them
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000e","role":"authenticated"}';
select is((select count(*)::int from plan_pins where job_id = :'ja'), 4, 'T2 sees every pin on A');
select is((select count(*)::int from tasks t join plan_pins p on p.task_id = t.id where p.id = :'pt'), 1, 'and T''s pinned task');
select is((select count(*)::int from job_files where plan_pin_id = :'pp'), 1, 'and T''s plan photo');
select is((select count(*)::int from storage.objects where bucket_id = 'job-files' and name like '%/plans/%'), 1, 'and can open it');
select throws_ok(format($$select move_pin(%L, 1, 1)$$, :'pt'), '42501', null, 'T2 cannot move T''s pin');
select throws_ok(format($$select delete_pin(%L)$$, :'pt'), '42501', null, 'nor delete it');
set local storage.allow_delete_query = 'true';
delete from storage.objects where bucket_id = 'job-files' and name like '%/plans/%';
select is((select count(*)::int from storage.objects where bucket_id = 'job-files' and name like '%/plans/%'), 1, 'nor remove T''s plan photo');

-- as U (on B only): nothing of A
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000f","role":"authenticated"}';
select is((select count(*)::int from job_sheets where job_id = :'ja') + (select count(*)::int from plan_pins where job_id = :'ja')
          + (select count(*)::int from tasks where job_id = :'ja') + (select count(*)::int from job_files where job_id = :'ja')
          + (select count(*)::int from storage.objects where name like :'e1' || '/%' or name like '%' || :'ja' || '%'), 0,
          'U reads no sheet, pin, task, photo or tile of A');
select is((select count(*)::int from storage.objects where name = 'jobs/' || :'jb' || '/' || :'sb' || '/0/0_0'), 1,
          'U reads B''s own job sheet tile');
select throws_ok(format($$select job_rfi_pins(%L)$$, :'ja'), '42501', null, 'U cannot list A''s RFI pins');
select throws_ok(format($$select move_pin(%L, 1, 1)$$, :'pt'), '42501', null, 'nor move a pin on A');

-- as S: leads upload, add and archive sheets, and move anyone's pin; no assignment for a lead's task pin
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000d","role":"authenticated"}';
insert into job_plan_uploads (job_id, file_name, size_bytes, page_count) values (:'ja', 'Riser.pdf', 1000, 2) returning id as up1 \gset
select throws_ok(format($$select add_job_sheet(%L, %L, %L, 1, %L)$$, :'ja', :'up1', :'ns1', :'meta'), 'sheet images not uploaded');
select lives_ok(format($$insert into storage.objects (bucket_id, name) values ('drawings', %L), ('drawings', %L)$$,
                       'jobs/' || :'ja' || '/' || :'ns1' || '/0/0_0', 'jobs/' || :'ja' || '/' || :'ns2' || '/0/0_0'),
                'S stores job sheet images');
select is(add_job_sheet(:'ja', :'up1', :'ns1', 1, :'meta'), :'ns1'::uuid, 'S adds a sheet from the upload');
select is(add_job_sheet(:'ja', :'up1', :'ns1', 1, :'meta'), :'ns1'::uuid, 'adding it again changes nothing');
select results_eq(format($$select sheet_number, title, page_box, user_unit from job_sheets where id = %L$$, :'ns1'),
                  $$values ('R-1', 'Riser', '{0,0,3456,2592}'::numeric[], 1::numeric)$$, 'the sheet keeps its number, title and page');
select throws_ok(format($$select add_job_sheet(%L, %L, %L, 3, %L)$$, :'ja', :'up1', :'ns2', :'meta'), 'page out of range');
select throws_ok(format($$select add_job_sheet(%L, %L, %L, 1, %L)$$, :'ja', :'ub', :'ns2', :'meta'), 'upload not found');
update job_sheets set archived = true, sheet_number = 'R-1A' where id = :'ns1';
select results_eq(format($$select archived, sheet_number from job_sheets where id = %L$$, :'ns1'), $$values (true, 'R-1A')$$,
                  'S renames and archives a sheet');
set local storage.allow_delete_query = 'true';
delete from storage.objects where bucket_id = 'drawings' and name like 'jobs/' || :'ja' || '/%';
select results_eq(format($$select name from storage.objects where bucket_id = 'drawings' and name like %L order by name$$, 'jobs/' || :'ja' || '/%'),
                  format($$values (%L::text)$$, 'jobs/' || :'ja' || '/' || :'ns1' || '/0/0_0'),
                  'a recorded job sheet''s image stays; an unrecorded one goes');
select lives_ok(format($$select move_pin(%L, 10, 10)$$, :'pt'), 'S moves T''s pin');
select create_pinned_task(:'ja', :'js1', 1, 1, 'Lead task', '', 'normal', null) as spt \gset
select is((select count(*)::int from task_assignees a join plan_pins p on p.task_id = a.task_id where p.id = :'spt'), 0,
          'a lead''s task pin assigns nobody');
select throws_ok(format($$select add_job_sheet(%L, %L, %L, 1, %L)$$, :'jc', :'uc', :'ns2', :'meta'), '42501', null,
                 'nobody adds sheets to a complete job');

-- as O: RFI pins, the copy of the takeoff sheet, a later drawing, and a drawing on a job's plans
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select ok((select bool_and(js.images = ts.images and js.page_box = ts.page_box and js.page_rotate = ts.page_rotate
                           and js.rotation = ts.rotation and js.user_unit = ts.user_unit and js.page_no = ts.page_no)
           from job_sheets js join takeoff_sheets ts on ts.id = js.takeoff_sheet_id), 'a takeoff sheet''s row copies its image set and page');
insert into rfis (estimate_id, customer_id, subject, background) values (:'e1', :'c1', 'Intercom heights', 'Secret background') returning id as r1 \gset
insert into rfis (estimate_id, customer_id, subject) values (:'e2', :'c1', 'Elsewhere') returning id as r2 \gset
select pin_rfi(:'ja', :'js1', 9, 9, :'r1') as prf \gset
select throws_ok(format($$select pin_rfi(%L, %L, 9, 9, %L)$$, :'ja', :'js1', :'r2'), 'rfi is not on this job');
select throws_ok(format($$select pin_rfi(%L, %L, 9, 9, %L)$$, :'jc', :'sc', :'r1'), '42501', null, 'a complete job takes no pin, even from the office');
select is((select count(*)::int from task_assignees a join plan_pins p on p.task_id = a.task_id
           where p.id = create_pinned_task(:'ja', :'js1', 1, 1, 'Office task', '', 'normal', null)), 0, 'an office task pin assigns nobody');
select throws_ok(format($$select delete_drawing(%L)$$, :'d1'), 'This drawing is on a job''s plans.');
select lives_ok(format($$select delete_drawing(%L)$$, :'dx'), 'a drawing on no job''s plans still goes');
insert into storage.objects (bucket_id, name) values ('drawings', :'e1' || '/' || :'s3' || '/0/0_0');
select add_sheet(:'s3', :'e1', 'Set B.pdf', 2000, 1, 1, 'E-201', '{0,0,3456,2592}', 0, 1, :'img');

-- as T: the field reads an RFI pin's number, subject and status only; a later drawing appears on the next open
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select results_eq(format($$select * from job_rfi_pins(%L)$$, :'ja'),
                  format($$values (%L::uuid, null::text, 'Intercom heights', 'draft'::rfi_status)$$, :'prf'),
                  'T reads the RFI pin''s number, subject and status');
select is((select count(*)::int from rfis), 0, 'and never the RFI itself');
reset role;
set local session_replication_role = replica;   -- A complete for a moment, with that later sheet not yet on it
update jobs set status = 'complete' where id = :'ja';
set local role authenticated;
select is(seed_job_sheets(:'ja'), 0, 'opening a complete job''s Plans adds no sheets');
reset role;
update jobs set status = 'active' where id = :'ja';
set local session_replication_role = origin;
set local role authenticated;
select is(seed_job_sheets(:'ja'), 1, 'a sheet added to the estimate later is added on the next open');
delete from storage.objects where bucket_id = 'job-files' and name = :'ja' || '/plans/' || :'t' || '/' || :'pp' || '/p.jpg';
select is((select count(*)::int from storage.objects where bucket_id = 'job-files' and name like '%/plans/%'), 0, 'T removes their own plan photo''s picture');
select lives_ok(format($$select delete_pin(%L)$$, :'pp'), 'T deletes their own photo pin');
select is((select count(*)::int from job_files where plan_pin_id = :'pp'), 0, 'and its photo row goes with it');

-- site_other_jobs (fixed here): put A and B at one site; T (on A) lists B, a tech on no job lists nothing
reset role;
insert into properties (id, customer_id, street1, city) values ('00000000-0000-0000-0000-0000000000f1', :'c1', '1 Main St', 'Mesa');
update jobs set property_id = '00000000-0000-0000-0000-0000000000f1' where id in (:'ja', :'jb');
insert into auth.users (id, email) values ('00000000-0000-0000-0000-000000000011', 'x@example.test');
insert into profiles (id, full_name, role) values ('00000000-0000-0000-0000-000000000011', 'X', 'tech');
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select results_eq(format('select id from site_other_jobs(%L)', :'ja'), format($$values (%L::uuid)$$, :'jb'),
                  'a tech on A lists the other job at A''s site, as before');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-000000000011","role":"authenticated"}';
select is_empty(format('select * from site_other_jobs(%L)', :'ja'), 'a tech on no job lists nothing at A''s site');

-- drift guard: private.sees_job writes out jobs_select for definer callers; if this changes, change private.sees_job too
reset role;
select is((select qual from pg_policies where schemaname = 'public' and tablename = 'jobs' and policyname = 'jobs_select'),
          -- 20261209100000 wrapped the checks in (select ...) for speed; 20261209120000 added the Trash filters (sees_job
          -- checks the job's own; its customer, estimate and site can't be in the Trash while the job is not)
          '((( SELECT private.is_office() AS is_office) OR ((status = ''active''::job_status) AND ( SELECT private.is_supervisor() AS is_supervisor)) OR ((status <> ''cancelled''::job_status) AND private.is_on_job(id))) AND ((customer_id IS NULL) OR (NOT (customer_id IN ( SELECT private.trashed(''customer''::text) AS trashed)))) AND ((estimate_id IS NULL) OR (NOT (estimate_id IN ( SELECT private.trashed(''estimate''::text) AS trashed)))) AND ((project_estimate_id IS NULL) OR (NOT (project_estimate_id IN ( SELECT private.trashed(''estimate''::text) AS trashed)))) AND ((property_id IS NULL) OR (NOT (property_id IN ( SELECT private.trashed(''site''::text) AS trashed)))) AND ((warranty_of_job_id IS NULL) OR (NOT (warranty_of_job_id IN ( SELECT private.trashed(''job''::text) AS trashed)))) AND (NOT (id IN ( SELECT private.trashed(''job''::text) AS trashed))))',
          'jobs_select is the rule private.sees_job copies');

select * from finish();
rollback;
