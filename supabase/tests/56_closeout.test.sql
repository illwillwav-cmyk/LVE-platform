begin;
create extension if not exists pgtap with schema extensions;
select plan(37);

-- O = office; S = supervisor; T on J1's task; T2 on J2's task only.
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'o@example.test'),
  ('00000000-0000-0000-0000-00000000000b', 't@example.test'),
  ('00000000-0000-0000-0000-00000000000c', 't2@example.test'),
  ('00000000-0000-0000-0000-00000000000d', 's@example.test');
insert into profiles (id, full_name, role) values
  ('00000000-0000-0000-0000-00000000000a', 'O', 'office'),
  ('00000000-0000-0000-0000-00000000000b', 'T', 'tech'),
  ('00000000-0000-0000-0000-00000000000c', 'T2', 'tech'),
  ('00000000-0000-0000-0000-00000000000d', 'S', 'supervisor');
insert into customers (id, name) values ('00000000-0000-0000-0000-0000000000c1', 'Cust');

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select create_estimate('P1', '00000000-0000-0000-0000-0000000000c1');
select create_estimate('P2', '00000000-0000-0000-0000-0000000000c1');
select accept_estimate_to_job(e.id, '{}', 1000, format('[{"section_id":"%s","material_cost_cents":0,"labour_cost_cents":0,"labour_hours":8,"overhead_cents":0,"material_sell_cents":0,"labour_sell_cents":0,"sell_cents":1000}]', s.id)::jsonb, '[]')
  from estimates e join estimate_sections s on s.version_id = e.current_version_id where e.title in ('P1', 'P2');
select j.id as j1, t.id as task1 from jobs j join tasks t on t.job_id = j.id join estimates e on e.id = j.estimate_id where e.title = 'P1' \gset
select j.id as j2, t.id as task2 from jobs j join tasks t on t.job_id = j.id join estimates e on e.id = j.estimate_id where e.title = 'P2' \gset
insert into task_assignees (task_id, job_id, user_id) values
  (:'task1', :'j1', '00000000-0000-0000-0000-00000000000b'),
  (:'task2', :'j2', '00000000-0000-0000-0000-00000000000c');

-- 1. S adds a punch item
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000d","role":"authenticated"}';
select lives_ok(
  format($$insert into tasks (id, job_id, title, punch, requires_photo) values ('00000000-0000-0000-0000-0000000000e1', %L, 'Patch ceiling tile', true, true)$$, :'j1'),
  'a supervisor adds a punch item');

-- 2. T cannot change punch
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select throws_ok(format($$update tasks set punch = true where id = %L$$, :'task1'), '42501', null, 'a tech cannot change punch');

-- 3. T signs test and aim; the author is who is signed in
select lives_ok(
  format($$insert into closeout_signoffs (job_id, kind, author_id, author_name) values (%L, 'test_aim', '00000000-0000-0000-0000-00000000000a', 'O')$$, :'j1'),
  'a tech on the job signs test and aim');
reset role;
select results_eq(format($$select author_id, author_name from closeout_signoffs where job_id = %L and kind = 'test_aim'$$, :'j1'),
  $$values ('00000000-0000-0000-0000-00000000000b'::uuid, 'T'::text)$$, 'the author is the tech, not the one the insert named');
set local role authenticated;

-- 4. T2 is not on J1
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000c","role":"authenticated"}';
select throws_ok(format($$insert into closeout_signoffs (job_id, kind) values (%L, 'test_aim')$$, :'j1'), '42501', null,
  'a tech not on the job cannot sign');

-- 5. a tech cannot skip a row
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select throws_ok(format($$insert into closeout_signoffs (job_id, kind, not_needed, note) values (%L, 'walkthrough', true, 'No customer')$$, :'j1'),
  '42501', null, 'a tech cannot mark Not needed');

-- 6, 7. the shape rules, as O
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select throws_ok(format($$insert into closeout_signoffs (job_id, kind, not_needed, note) values (%L, 'as_builts', true, '  ')$$, :'j1'),
  '23514', null, 'Not needed needs a reason');
select throws_ok(format($$insert into closeout_signoffs (job_id, kind, signer_name, signature_path) values (%L, 'walkthrough', '', %L)$$,
  :'j1', :'j1' || '/reports/00000000-0000-0000-0000-00000000000a/x/sig.png'), '23514', null, 'a walkthrough needs the customer''s name');

-- 8. T's signature path must be in T's own folder
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select throws_ok(format($$insert into closeout_signoffs (id, job_id, kind, signer_name, signature_path) values ('00000000-0000-0000-0000-0000000000f9', %L, 'walkthrough', 'Pat Lee', %L)$$,
  :'j1', :'j1' || '/reports/00000000-0000-0000-0000-00000000000a/00000000-0000-0000-0000-0000000000f9/sig.png'),
  '42501', null, 'a signature outside the signer''s folder is refused');

-- 9. one test and aim per job
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select throws_ok(format($$insert into closeout_signoffs (job_id, kind) values (%L, 'test_aim')$$, :'j1'), '23505', null,
  'a second test and aim is refused');

-- 10, 11. a tech deletes nothing and can never update
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
delete from closeout_signoffs;
reset role;
select is((select count(*)::int from closeout_signoffs), 1, 'a tech''s delete removes nothing');
set local role authenticated;
select throws_ok($$update closeout_signoffs set note = 'x'$$, '42501', null, 'nobody updates a sign-off');

-- 12. only a print is an as-built
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select throws_ok(format($$insert into job_files (job_id, kind, file_name, storage_path, task_id, as_built) values (%L, 'photo', 'a.jpg', %L, %L, true)$$,
  :'j1', :'j1' || '/reports/x/a.jpg', :'task1'), '23514', null, 'a photo cannot be an as-built');

-- 13. Complete is refused while the punch item is open
select throws_ok(format($$update jobs set status = 'complete', warranty_start = current_date where id = %L$$, :'j1'),
  'P0001', 'finish the closeout checklist first', 'an open punch item blocks Complete');

-- tick everything else: the punch item done, an as-built print, a walkthrough with its signature object
update tasks set status = 'done' where id = '00000000-0000-0000-0000-0000000000e1';
insert into job_files (job_id, kind, file_name, storage_path, as_built) values (:'j1', 'print', 'asbuilt.pdf', :'j1' || '/f9/asbuilt.pdf', true);
insert into storage.objects (bucket_id, name)
  values ('job-files', :'j1' || '/reports/00000000-0000-0000-0000-00000000000a/00000000-0000-0000-0000-0000000000f8/s-signature.png');
insert into closeout_signoffs (id, job_id, kind, signer_name, signature_path) values ('00000000-0000-0000-0000-0000000000f8', :'j1', 'walkthrough', 'Pat Lee',
  :'j1' || '/reports/00000000-0000-0000-0000-00000000000a/00000000-0000-0000-0000-0000000000f8/s-signature.png');

-- 14. the warranty start is needed
select throws_ok(format($$update jobs set status = 'complete' where id = %L$$, :'j1'),
  'P0001', 'set the warranty start first', 'Complete needs the warranty start');

-- 15-17. O completes it
select lives_ok(format($$update jobs set status = 'complete', warranty_start = '2026-12-02', warranty_months = 24 where id = %L$$, :'j1'),
  'the office completes a job whose checklist is done');
select is((select completed_by from jobs where id = :'j1'), '00000000-0000-0000-0000-00000000000a'::uuid, 'completed_by is the office user');
select isnt((select completed_at from jobs where id = :'j1'), null, 'completed_at is stamped');
-- staying complete keeps the stamp, whatever the update sends
update jobs set title = 'Renamed', completed_by = null where id = :'j1';
select is((select completed_by from jobs where id = :'j1'), '00000000-0000-0000-0000-00000000000a'::uuid, 'a complete job keeps its stamp');

-- review fixes: a complete job keeps its warranty start; no job is born complete
select throws_ok(format($$update jobs set warranty_start = null where id = %L$$, :'j1'),
  'a complete job keeps its warranty start', 'a complete job cannot lose its warranty start');
select throws_ok($$insert into jobs (job_number, customer_id, status, warranty_start) values (99999, '00000000-0000-0000-0000-0000000000c1', 'complete', current_date)$$,
  'finish the closeout checklist first', 'a job cannot be inserted as complete');
-- the office keeps a signature inside the job's own folder, and nobody backdates a sign-off
select throws_ok(format($$insert into closeout_signoffs (job_id, kind, signer_name, signature_path) values (%L, 'walkthrough', 'Pat', %L)$$,
    :'j2', :'j1' || '/reports/x/y/signature.png'),
  '42501', null, 'the office cannot point a signature at another job''s file');
insert into closeout_signoffs (job_id, kind, created_at) values (:'j2', 'test_aim', '2025-01-01');
select is((select created_at::date from closeout_signoffs where job_id = :'j2' and kind = 'test_aim'), current_date, 'a sign-off is stamped now, not when the client says');
delete from closeout_signoffs where job_id = :'j2';

-- 19. a supervisor cannot reopen (jobs update is office-only)
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000d","role":"authenticated"}';
select is_empty(format($$update jobs set status = 'active' where id = %L returning id$$, :'j1'), 'a supervisor changes no job');

-- 20, 21. nobody but the office signs on a complete job
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
delete from closeout_signoffs where kind = 'walkthrough';
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000d","role":"authenticated"}';
select throws_ok(format($$insert into closeout_signoffs (id, job_id, kind, signer_name, signature_path) values ('00000000-0000-0000-0000-0000000000f7', %L, 'walkthrough', 'Pat Lee', %L)$$,
  :'j1', :'j1' || '/reports/00000000-0000-0000-0000-00000000000d/00000000-0000-0000-0000-0000000000f7/sig.png'),
  '42501', null, 'a supervisor cannot sign on a complete job');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select throws_ok(format($$insert into closeout_signoffs (id, job_id, kind, signer_name, signature_path) values ('00000000-0000-0000-0000-0000000000f6', %L, 'walkthrough', 'Pat Lee', %L)$$,
  :'j1', :'j1' || '/reports/00000000-0000-0000-0000-00000000000b/00000000-0000-0000-0000-0000000000f6/sig.png'),
  '42501', null, 'nor can a tech');

-- the office puts the walkthrough back
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
insert into closeout_signoffs (id, job_id, kind, signer_name, signature_path) values ('00000000-0000-0000-0000-0000000000f8', :'j1', 'walkthrough', 'Pat Lee',
  :'j1' || '/reports/00000000-0000-0000-0000-00000000000a/00000000-0000-0000-0000-0000000000f8/s-signature.png');

-- 22-24. reopening clears the stamp and keeps the warranty
select lives_ok(format($$update jobs set status = 'active' where id = %L$$, :'j1'), 'the office reopens the job');
select results_eq(format($$select completed_at, completed_by from jobs where id = %L$$, :'j1'),
  $$values (null::timestamptz, null::uuid)$$, 'reopening clears completed_at and completed_by');
select results_eq(format($$select warranty_start, warranty_months from jobs where id = %L$$, :'j1'),
  $$values ('2026-12-02'::date, 24)$$, 'and keeps the warranty');
-- an active job cannot carry a stamp
update jobs set completed_by = '00000000-0000-0000-0000-00000000000a' where id = :'j1';
select is((select completed_by from jobs where id = :'j1'), null, 'an active job carries no completed_by');

-- 25-27. the crew on the job sees the sign-offs and the signature; nobody else does
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select is((select count(*)::int from closeout_signoffs), 2, 'a tech on the job reads its sign-offs');
select is((select count(*)::int from storage.objects where name = :'j1' || '/reports/00000000-0000-0000-0000-00000000000a/00000000-0000-0000-0000-0000000000f8/s-signature.png'),
  1, 'and opens the customer''s signature');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000c","role":"authenticated"}';
select is((select count(*)::int from closeout_signoffs), 0, 'a tech on another job reads none');
select is((select count(*)::int from storage.objects where name = :'j1' || '/reports/00000000-0000-0000-0000-00000000000a/00000000-0000-0000-0000-0000000000f8/s-signature.png'),
  0, 'and cannot open the signature');

-- 28, 29. a supervisor signs on an active job, from their own folder
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
delete from closeout_signoffs where kind = 'test_aim';
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000d","role":"authenticated"}';
select lives_ok(format($$insert into closeout_signoffs (job_id, kind) values (%L, 'test_aim')$$, :'j1'), 'a supervisor signs test and aim');
select throws_ok(format($$insert into closeout_signoffs (job_id, kind, not_needed, note) values (%L, 'as_builts', true, 'None')$$, :'j1'),
  '42501', null, 'a supervisor cannot mark Not needed');

-- 30. the readiness check is not open to signed-out visitors
reset role;
select is(has_function_privilege('anon', 'private.closeout_ready(uuid)', 'execute'), false, 'anon cannot run closeout_ready');

select * from finish();
rollback;
