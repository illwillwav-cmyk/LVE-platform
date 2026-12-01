begin;
create extension if not exists pgtap with schema extensions;
select plan(21);

-- fixtures, as postgres: O = office, T = tech on job J, T2 = tech on nothing
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'o@example.test'),
  ('00000000-0000-0000-0000-00000000000b', 't@example.test'),
  ('00000000-0000-0000-0000-00000000000c', 't2@example.test');
insert into profiles (id, full_name, role) values
  ('00000000-0000-0000-0000-00000000000a', 'O', 'office'),
  ('00000000-0000-0000-0000-00000000000b', 'T', 'tech'),
  ('00000000-0000-0000-0000-00000000000c', 'T2', 'tech');
insert into customers (id, name, company_name) values ('00000000-0000-0000-0000-0000000000c1', 'Cust', 'Cust Co');

-- as O: job J through accept_estimate_to_job, T on its task, a crew file and an office file
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select create_estimate('F1', '00000000-0000-0000-0000-0000000000c1');
select e.id as e1, s.id as gen1 from estimates e
  join estimate_sections s on s.version_id = e.current_version_id where e.title = 'F1' \gset
select accept_estimate_to_job(:'e1', '{}', 1000, format('[{"section_id":"%s","material_cost_cents":0,"labour_cost_cents":0,"labour_hours":8,"overhead_cents":0,"material_sell_cents":0,"labour_sell_cents":0,"sell_cents":1000}]', :'gen1')::jsonb, '[]');
select id as j from jobs where estimate_id = :'e1' \gset
select id as t1 from tasks where job_id = :'j' \gset
select :'j' || '/f1/plan.pdf' as print_path, :'j' || '/f2/signed-proposal.pdf' as doc_path \gset
insert into task_assignees (task_id, job_id, user_id) values (:'t1', :'j', '00000000-0000-0000-0000-00000000000b');
insert into job_files (job_id, kind, file_name, storage_path) values
  (:'j', 'print', 'plan.pdf', :'print_path'),
  (:'j', 'office', 'signed-proposal.pdf', :'doc_path');

-- as postgres: the objects, and one with no job_files row
reset role;
insert into storage.objects (bucket_id, name) values
  ('job-files', :'print_path'), ('job-files', :'doc_path'), ('job-files', :'j' || '/orphan/left-behind.pdf');
select is((select public from storage.buckets where id = 'job-files'), false, 'the bucket is private');
select col_is_null('public', 'job_files', 'mime_type', 'a file''s type may be unknown');
select col_hasnt_default('public', 'job_files', 'mime_type', 'and an unknown type is stored as null, not as empty text');

-- as T: Review Focus 5
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select results_eq('select file_name from job_files', $$values ('plan.pdf')$$, 'a tech sees crew files, never office files');
select results_eq($$select name from storage.objects where bucket_id = 'job-files'$$, format($$values (%L)$$, :'print_path'),
                  'and can open only that object');
select throws_ok(format($$insert into job_files (job_id, kind, file_name, storage_path) values (%L, 'print', 'x.pdf', 'J/x/x.pdf')$$, :'j'), '42501');
select throws_ok($$insert into storage.objects (bucket_id, name) values ('job-files', 'J/x/x.pdf')$$, '42501');
select throws_ok($$update job_files set kind = 'print'$$, '42501');   -- nobody can change a file's kind
delete from job_files;   -- zero rows

-- as T2
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000c","role":"authenticated"}';
select is_empty('select * from job_files');
select is_empty($$select * from storage.objects where bucket_id = 'job-files'$$);

-- as O
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select is((select count(*)::int from job_files), 2, 'a tech deleted nothing');
select throws_ok($$update job_files set kind = 'print' where file_name = 'signed-proposal.pdf'$$, '42501', null,
                 'not even the office can turn an office file into a crew file');
select is((select count(*)::int from storage.objects where bucket_id = 'job-files'), 3, 'office sees every object, orphans included');
select throws_ok(format($$insert into job_files (job_id, kind, file_name, storage_path) values (%L, 'photo', 'p.jpg', 'J/p')$$, :'j'),
                 '23514');   -- a photo needs a report
select throws_ok(format($$insert into job_files (job_id, kind, file_name, storage_path) values (%L, 'office', 'dup', %L)$$, :'j', :'print_path'),
                 '23505');
delete from task_assignees where user_id = '00000000-0000-0000-0000-00000000000b';

-- as T, unassigned
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select is_empty('select * from job_files', 'off the job, the prints are gone');
select is_empty($$select * from storage.objects where bucket_id = 'job-files'$$);

-- as O: back on the job, then the job is cancelled
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
insert into task_assignees (task_id, job_id, user_id) values (:'t1', :'j', '00000000-0000-0000-0000-00000000000b');
update jobs set status = 'cancelled' where id = :'j';

-- as T
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select is_empty('select * from job_files', 'a cancelled job''s prints are gone too');
select is_empty($$select * from storage.objects where bucket_id = 'job-files'$$);

-- as anon
set local role anon;
select throws_ok('select * from job_files', '42501');
select is_empty($$select * from storage.objects where bucket_id = 'job-files'$$);

reset role;
select * from finish();
rollback;
