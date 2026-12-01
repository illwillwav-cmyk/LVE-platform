begin;
create extension if not exists pgtap with schema extensions;
select plan(19);

-- O = office. At site P1: T on J1, T2 on J2, and J4 (cancelled). At P2: T3 on J3.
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
insert into properties (id, customer_id, street1) values
  ('00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-0000000000c1', '1 Main St'),
  ('00000000-0000-0000-0000-0000000000f2', '00000000-0000-0000-0000-0000000000c1', '2 Side St');
select '00000000-0000-0000-0000-00000000000a' as o, '00000000-0000-0000-0000-00000000000b' as t,
       '00000000-0000-0000-0000-00000000000c' as t2, '00000000-0000-0000-0000-00000000000d' as t3,
       '00000000-0000-0000-0000-0000000000f1' as p1, '00000000-0000-0000-0000-0000000000f2' as p2 \gset

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select create_estimate('S1', '00000000-0000-0000-0000-0000000000c1', :'p1');
select create_estimate('S2', '00000000-0000-0000-0000-0000000000c1', :'p1');
select create_estimate('S3', '00000000-0000-0000-0000-0000000000c1', :'p2');
select create_estimate('S4', '00000000-0000-0000-0000-0000000000c1', :'p1');
select accept_estimate_to_job(e.id, '{}', 1000, format('[{"section_id":"%s","material_cost_cents":0,"labour_cost_cents":0,"labour_hours":8,"overhead_cents":0,"material_sell_cents":0,"labour_sell_cents":0,"sell_cents":1000}]', s.id)::jsonb, '[]')
  from estimates e join estimate_sections s on s.version_id = e.current_version_id where e.title = 'S1';
select accept_estimate_to_job(e.id, '{}', 1000, format('[{"section_id":"%s","material_cost_cents":0,"labour_cost_cents":0,"labour_hours":8,"overhead_cents":0,"material_sell_cents":0,"labour_sell_cents":0,"sell_cents":1000}]', s.id)::jsonb, '[]')
  from estimates e join estimate_sections s on s.version_id = e.current_version_id where e.title = 'S2';
select accept_estimate_to_job(e.id, '{}', 1000, format('[{"section_id":"%s","material_cost_cents":0,"labour_cost_cents":0,"labour_hours":8,"overhead_cents":0,"material_sell_cents":0,"labour_sell_cents":0,"sell_cents":1000}]', s.id)::jsonb, '[]')
  from estimates e join estimate_sections s on s.version_id = e.current_version_id where e.title = 'S3';
select accept_estimate_to_job(e.id, '{}', 1000, format('[{"section_id":"%s","material_cost_cents":0,"labour_cost_cents":0,"labour_hours":8,"overhead_cents":0,"material_sell_cents":0,"labour_sell_cents":0,"sell_cents":1000}]', s.id)::jsonb, '[]')
  from estimates e join estimate_sections s on s.version_id = e.current_version_id where e.title = 'S4';
select j.id as j1, t.id as task1 from jobs j join tasks t on t.job_id = j.id join estimates e on e.id = j.estimate_id where e.title = 'S1' \gset
select j.id as j2, t.id as task2 from jobs j join tasks t on t.job_id = j.id join estimates e on e.id = j.estimate_id where e.title = 'S2' \gset
select j.id as j3, t.id as task3 from jobs j join tasks t on t.job_id = j.id join estimates e on e.id = j.estimate_id where e.title = 'S3' \gset
select j.id as j4 from jobs j join estimates e on e.id = j.estimate_id where e.title = 'S4' \gset
insert into task_assignees (task_id, job_id, user_id) values (:'task1', :'j1', :'t'), (:'task2', :'j2', :'t2'), (:'task3', :'j3', :'t3');
-- a print on each job, an office file on J2, a note on J4 before it is cancelled
insert into job_files (job_id, kind, file_name, storage_path) values
  (:'j1', 'print', 'j1.pdf', 'p/j1.pdf'), (:'j2', 'print', 'j2.pdf', 'p/j2.pdf'), (:'j3', 'print', 'j3.pdf', 'p/j3.pdf'),
  (:'j4', 'print', 'j4.pdf', 'p/j4.pdf'), (:'j2', 'office', 'j2-contract.pdf', 'p/j2-contract.pdf');
insert into job_notes (job_id, body) values (:'j4', 'Old job note');
update jobs set status = 'cancelled' where id = :'j4';

-- T2 writes on J2: a note and a daily report; T3 on J3
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000c","role":"authenticated"}';
insert into job_notes (job_id, body) values (:'j2', 'Panel is in the back closet');
insert into daily_reports (job_id, report_date, hours, work_done) values (:'j2', current_date, 6, 'Pulled 12 drops');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000d","role":"authenticated"}';
insert into job_notes (job_id, body) values (:'j3', 'Other site note');
insert into daily_reports (job_id, report_date, hours, work_done) values (:'j3', current_date, 4, 'Other site work');

-- as T, on J1 at P1
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select is_empty('select 1 from jobs where id = ' || quote_literal(:'j2'), 'T still cannot read J2 itself');
select results_eq('select body from job_notes order by body', $$values ('Panel is in the back closet')$$,
  'T reads the note from J2, at the same site, and not the other site''s or the cancelled job''s');
select results_eq('select work_done from daily_reports', $$values ('Pulled 12 drops')$$, 'and J2''s daily report');
select results_eq('select file_name from job_files order by file_name', $$values ('j1.pdf'), ('j2.pdf')$$,
  'and J2''s print beside J1''s, never its office file, P2''s or the cancelled job''s');
select results_eq(format('select job_number from site_other_jobs(%L)', :'j1'), $$values (1002)$$,
  'site_other_jobs lists J2 only: not J1 itself, not the cancelled J4, not P2''s J3');
select is_empty(format('select * from site_other_jobs(%L)', :'j3'), 'and nothing for a job T cannot see');
select throws_ok(format($$insert into job_notes (job_id, body) values (%L, 'x')$$, :'j2'), '42501', null, 'reading is all: T cannot write on J2');

-- as T3, at P2: none of P1
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000d","role":"authenticated"}';
select results_eq('select body from job_notes', $$values ('Other site note')$$, 'T3 reads only P2''s notes');
select results_eq('select file_name from job_files', $$values ('j3.pdf')$$, 'and only J3''s print');

-- T moves to P2 (the office changes J1's site): T now shares P2, not P1
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
update jobs set property_id = :'p2' where id = :'j1';
select is((select property_id from jobs where id = :'j1'), :'p2'::uuid, 'the office can change a job''s site');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select results_eq('select body from job_notes', $$values ('Other site note')$$, 'T now reads J3''s note at the new site');
select results_eq('select work_done from daily_reports', $$values ('Other site work')$$, 'and its daily report');

-- off the job: T sees nothing of the site's jobs
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
delete from task_assignees where user_id = :'t';
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select is_empty('select * from job_notes', 'off every job, T reads no notes');
select is_empty('select * from daily_reports where author_id <> auth.uid()', 'and no one else''s reports');
select is_empty('select * from job_files', 'and no prints');

-- private.job_site gives a bare uuid only, and nothing for a cancelled job
reset role;
select is(private.job_site(:'j4'), null, 'a cancelled job has no shared site');
select is(private.job_site(:'j2'), :'p1'::uuid, 'job_site gives the site id');
select is((select prosecdef from pg_proc where proname = 'shares_site'), false, 'shares_site runs as the caller');
select is((select has_function_privilege('anon', 'public.site_other_jobs(uuid)', 'execute')), false, 'signed-out visitors cannot list a site''s jobs');

select * from finish();
rollback;
