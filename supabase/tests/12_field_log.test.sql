begin;
create extension if not exists pgtap with schema extensions;
select plan(56);

-- fixtures, as postgres: O = office, T and T2 = techs on job J, T3 = tech on nothing.
-- R1 = T's daily report, N1 = T's 'Gate code 4411' note.
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'o@example.test'),
  ('00000000-0000-0000-0000-00000000000b', 't@example.test'),
  ('00000000-0000-0000-0000-00000000000c', 't2@example.test'),
  ('00000000-0000-0000-0000-00000000000d', 't3@example.test');
insert into profiles (id, full_name, role) values
  ('00000000-0000-0000-0000-00000000000a', 'O', 'office'),
  ('00000000-0000-0000-0000-00000000000b', 'T', 'tech'),
  ('00000000-0000-0000-0000-00000000000c', 'T2', 'tech'),
  ('00000000-0000-0000-0000-00000000000d', 'T3', 'tech');
insert into customers (id, name, company_name) values ('00000000-0000-0000-0000-0000000000c1', 'Cust', 'Cust Co');
select '00000000-0000-0000-0000-00000000000a' as o, '00000000-0000-0000-0000-00000000000b' as t,
       '00000000-0000-0000-0000-00000000000c' as t2,
       '00000000-0000-0000-0000-0000000000d1' as r1, '00000000-0000-0000-0000-0000000000e1' as n1 \gset

-- as O: job J through accept_estimate_to_job, T and T2 on its task
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select create_estimate('F1', '00000000-0000-0000-0000-0000000000c1');
select e.id as e1, s.id as gen1 from estimates e
  join estimate_sections s on s.version_id = e.current_version_id where e.title = 'F1' \gset
select accept_estimate_to_job(:'e1', '{}', 1000, format('[{"section_id":"%s","material_cost_cents":0,"labour_cost_cents":0,"labour_hours":8,"overhead_cents":0,"material_sell_cents":0,"labour_sell_cents":0,"sell_cents":1000}]', :'gen1')::jsonb, '[]');
select id as j from jobs where estimate_id = :'e1' \gset
select id as t1 from tasks where job_id = :'j' \gset
insert into task_assignees (task_id, job_id, user_id) values (:'t1', :'j', :'t'), (:'t1', :'j', :'t2');
-- photo paths: {job}/reports/{user}/{parent id}/{file}
select :'j' || '/reports/' || :'t' || '/' || :'r1' || '/' as t_r1, :'j' || '/reports/' || :'t' || '/' || :'n1' || '/' as t_n1,
       :'j' || '/reports/' || :'t2' || '/' || :'r1' || '/' as t2_r1, :'j' || '/reports/' || :'t2' || '/' || :'n1' || '/' as t2_n1 \gset
-- REP(date, hours, work_done): a daily report on J with no id given
select format('insert into daily_reports (job_id, report_date, hours, work_done) values (%L, %%s, %%s, %%L)', :'j') as rep \gset

-- as T
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select lives_ok(format($$insert into job_notes (id, job_id, body) values (%L, %L, 'Gate code 4411')$$, :'n1', :'j'));
select results_eq('select author_id, author_name from job_notes', format($$values (%L::uuid, 'T')$$, :'t'),
                  'the author is stamped, not sent');
select lives_ok(format($$insert into job_notes (job_id, author_id, author_name, body) values (%L, %L, 'Boss', 'forged')$$, :'j', :'o'));
select results_eq($$select author_id, author_name from job_notes where body = 'forged'$$, format($$values (%L::uuid, 'T')$$, :'t'),
                  'a forged author is overwritten');
select throws_ok(format($$insert into job_notes (job_id, body) values (%L, '  ')$$, :'j'), '23514');
select throws_ok($$update job_notes set body = 'edited'$$, '42501');          -- no update grant for anyone
select throws_ok($$delete from job_notes$$, '42501');                          -- nor delete
select lives_ok(format($$insert into daily_reports (id, job_id, report_date, hours, work_done) values (%L, %L, current_date, 6.5, 'Pulled 12 drops')$$, :'r1', :'j'));
-- Review Focus 4, database half: a retry with the same id is refused, not doubled
select throws_ok(format($$insert into daily_reports (id, job_id, report_date, hours, work_done) values (%L, %L, current_date, 6.5, 'again')$$, :'r1', :'j'), '23505');
select throws_ok(format(:'rep', 'current_date', 0, 'x'), '23514');
select throws_ok(format(:'rep', 'current_date', 25, 'x'), '23514');
select throws_ok(format(:'rep', 'current_date', 1, ''), '23514');
select throws_ok(format(:'rep', 'current_date - 9', 1, 'x'), '42501');
select throws_ok(format(:'rep', 'current_date + 2', 1, 'x'), '42501');
select lives_ok(format(:'rep', 'current_date - 8', 1, 'x'),
                'the oldest day the form allows is accepted even when the phone''s date is a day behind the database''s');
select throws_ok($$update daily_reports set hours = 1$$, '42501');             -- a filed report is not edited, by anyone
select throws_ok($$delete from daily_reports$$, '42501');
-- photos
select lives_ok(format($$insert into job_files (job_id, kind, file_name, storage_path, daily_report_id) values (%L, 'photo', 'a.jpg', %L, %L)$$,
                       :'j', :'t_r1' || 'f1-a.jpg', :'r1'));
select throws_ok(format($$insert into job_files (job_id, kind, file_name, storage_path, daily_report_id) values (%L, 'print', 'a.jpg', %L, %L)$$,
                        :'j', :'t_r1' || 'f1-b.jpg', :'r1'), '42501');
select throws_ok(format($$insert into job_files (job_id, kind, file_name, storage_path, daily_report_id) values (%L, 'photo', 'a.jpg', %L, %L)$$,
                        :'j', :'t2_r1' || 'f1-a.jpg', :'r1'), '42501');
select lives_ok(format($$insert into storage.objects (bucket_id, name) values ('job-files', %L)$$, :'t_r1' || 'f1-a.jpg'));
select throws_ok(format($$insert into storage.objects (bucket_id, name) values ('job-files', %L)$$, :'t2_r1' || 'x.jpg'), '42501');
select throws_ok(format($$insert into storage.objects (bucket_id, name) values ('job-files', %L)$$, :'j' || '/f9/plan.pdf'), '42501');
select throws_ok(format($$insert into storage.objects (bucket_id, name) values ('job-files', %L)$$, 'not-a-uuid/reports/' || :'t' || '/x/y.jpg'), '42501');
-- note photos (Review Focus 5)
select lives_ok(format($$insert into job_files (job_id, kind, file_name, storage_path, job_note_id) values (%L, 'photo', 'n.jpg', %L, %L)$$,
                       :'j', :'t_n1' || 'f3-n.jpg', :'n1'), 'a photo on my own note');
select throws_ok(format($$insert into job_files (job_id, kind, file_name, storage_path, daily_report_id, job_note_id) values (%L, 'photo', 'x.jpg', %L, %L, %L)$$,
                        :'j', :'t_r1' || 'f4-x.jpg', :'r1', :'n1'), '23514', null, 'a photo hangs on exactly one thing');
-- with no parent a tech's row matches no insert policy, so the policy refuses it before the check is reached
select throws_ok(format($$insert into job_files (job_id, kind, file_name, storage_path) values (%L, 'photo', 'x.jpg', %L)$$,
                        :'j', :'t_n1' || 'f5-x.jpg'), '42501');

-- as postgres: the note photo's object
reset role;
insert into storage.objects (bucket_id, name) values ('job-files', :'t_n1' || 'f3-n.jpg');

-- as T2 (same job)
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000c","role":"authenticated"}';
select is((select count(*)::int from job_notes), 2, 'crew on the job read each other''s notes');
select is_empty('select * from daily_reports', 'but not each other''s reports');
select results_eq($$select file_name from job_files where kind = 'photo'$$, $$values ('n.jpg')$$,
                  'the crew sees a note''s photo, never a report''s');
select results_eq($$select name from storage.objects where bucket_id = 'job-files' and name like '%/reports/%'$$,
                  format($$values (%L)$$, :'t_n1' || 'f3-n.jpg'), 'and can open only that object');
select throws_ok(format($$insert into job_files (job_id, kind, file_name, storage_path, daily_report_id) values (%L, 'photo', 'x.jpg', %L, %L)$$,
                        :'j', :'t2_r1' || 'f6-x.jpg', :'r1'), '42501');   -- not their report
select throws_ok(format($$insert into job_files (job_id, kind, file_name, storage_path, job_note_id) values (%L, 'photo', 'x.jpg', %L, %L)$$,
                        :'j', :'t2_n1' || 'f6-x.jpg', :'n1'), '42501', null, 'nor a photo on another tech''s note');

-- as T3
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000d","role":"authenticated"}';
select is_empty('select * from job_notes');
select is_empty('select * from daily_reports');
select throws_ok(format($$insert into job_notes (job_id, body) values (%L, 'x')$$, :'j'), '42501');
select throws_ok(format(:'rep', 'current_date', 1, 'x'), '42501');

-- as O
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select is((select count(*)::int from daily_reports), 2);
select is((select count(*)::int from job_files where kind = 'photo'), 2, 'the office sees the report photo and the note photo');
select is((select count(*)::int from job_notes), 2, 'the office reads every note');
-- corrections arrive with job costing, with a history
select throws_ok(format($$update daily_reports set hours = 7 where id = %L$$, :'r1'), '42501');
select throws_ok($$delete from job_notes where body = 'forged'$$, '42501');
select lives_ok(format($$insert into job_notes (job_id, body) values (%L, 'Office note')$$, :'j'));
insert into closeout_signoffs (job_id, kind, not_needed, note) select :'j', k, true, 'Not needed in this test' from unnest(enum_range(null::closeout_check)) k;   -- slice 6: Complete needs a done closeout
update jobs set status = 'complete', warranty_start = current_date where id = :'j';

-- as T
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select lives_ok(format($$insert into job_notes (job_id, body) values (%L, 'Late note')$$, :'j'), 'a complete job still takes a late note');

-- as O
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
update jobs set status = 'cancelled' where id = :'j';

-- as T (still assigned)
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select throws_ok(format($$insert into job_notes (job_id, body) values (%L, 'x')$$, :'j'), '42501', null, 'a cancelled job takes nothing more');
select throws_ok(format(:'rep', 'current_date', 1, 'x'), '42501');
select throws_ok(format($$insert into job_files (job_id, kind, file_name, storage_path, daily_report_id) values (%L, 'photo', 'b.jpg', %L, %L)$$,
                        :'j', :'t_r1' || 'f2-b.jpg', :'r1'), '42501');
select throws_ok(format($$insert into job_files (job_id, kind, file_name, storage_path, job_note_id) values (%L, 'photo', 'c.jpg', %L, %L)$$,
                        :'j', :'t_n1' || 'f7-c.jpg', :'n1'), '42501');
-- after cancel (Review Focus 5). T uploaded n.jpg on N1 and a.jpg on R1 themselves
select is_empty('select * from job_notes');
select is_empty($$select * from job_files where job_note_id is not null$$,
                'a cancelled job''s note photos are gone too, from the tech who took them as well');
select is_empty(format($$select * from storage.objects where bucket_id = 'job-files' and name like %L$$, '%/' || :'n1' || '/%'),
                'and so is the object');
select results_eq($$select file_name from job_files$$, $$values ('a.jpg')$$,
                  'what stays is the photo on their own report, like the report itself');
select throws_ok(format($$insert into storage.objects (bucket_id, name) values ('job-files', %L)$$, :'t_r1' || 'f8-late.jpg'),
                 '42501', null, 'a cancelled job takes no upload into storage either');

-- as T2 (same crew, uploaded nothing)
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000c","role":"authenticated"}';
select is_empty('select * from job_files', 'the rest of the crew reads no file of a cancelled job');

-- as anon
set local role anon;
select throws_ok('select * from job_notes', '42501');
select throws_ok('select * from daily_reports', '42501');

reset role;
select * from finish();
rollback;
