-- 20261209120000_trash.sql: the office sends estimates, jobs, customers, sites, walks, meeting reports and POs to the
-- Trash and back. A trashed record, and what belongs to it, drops out of every read; restore brings it all back.
-- O = office, S = supervisor, T = tech.
begin;
create extension if not exists pgtap with schema extensions;
select plan(30);

\set o '00000000-0000-0000-0000-00000000000a'
\set s '00000000-0000-0000-0000-00000000000f'
\set t '00000000-0000-0000-0000-00000000000b'
\set c '00000000-0000-0000-0000-0000000000c1'
\set p '00000000-0000-0000-0000-0000000000f1'
\set e '00000000-0000-0000-0000-0000000000e1'
\set j '00000000-0000-0000-0000-0000000000a1'

insert into auth.users (id, email) values (:'o', 'o@example.test'), (:'s', 's@example.test'), (:'t', 't@example.test');
insert into profiles (id, full_name, role) values (:'o', 'Olive Office', 'office'), (:'s', 'Sam Super', 'supervisor'), (:'t', 'Ana Tech', 'tech');
insert into customers (id, name) values (:'c', 'Cust');
insert into properties (id, customer_id, street1) values (:'p', :'c', '1 Main St');
insert into estimates (id, title, customer_id, property_id, estimator_id, estimate_number) values (:'e', 'Gate cameras', :'c', :'p', :'o', 9001);
insert into estimate_versions (id, estimate_id, version_no, material_markup_bp, labour_markup_bp, overhead_bp, tax_bp, cable_waste_bp, tax_labour)
  values ('00000000-0000-0000-0000-0000000000e2', :'e', 1, 0, 0, 0, 0, 0, false);
insert into jobs (id, job_number, title, customer_id, estimate_id, baseline_version_id, property_id)
  values (:'j', 9001, 'Gate cameras', :'c', :'e', '00000000-0000-0000-0000-0000000000e2', :'p');
insert into tasks (id, job_id, title) values ('00000000-0000-0000-0000-0000000000b1', :'j', 'Pull cable');
insert into task_assignees (task_id, job_id, user_id) values ('00000000-0000-0000-0000-0000000000b1', :'j', :'t');
insert into time_entries (id, job_id, user_id, started_at, ended_at)
  values ('00000000-0000-0000-0000-0000000000d1', :'j', :'t', now() - interval '3 hours', now() - interval '1 hour');

select ok(not has_function_privilege('anon', 'public.trash_record(text, uuid)', 'execute'), 'anon cannot trash');
select ok(not has_function_privilege('anon', 'public.restore_record(text, uuid)', 'execute'), 'anon cannot restore');

-- ---- techs and supervisors can't trash
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select throws_ok(format($$select trash_record('job', %L)$$, :'j'), '42501', null, 'a tech cannot trash a job');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000f","role":"authenticated"}';
select throws_ok(format($$select trash_record('job', %L)$$, :'j'), '42501', null, 'a supervisor cannot trash a job');

-- ---- the office: parents with live children are refused, with what to delete first
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select throws_ok(format($$select trash_record('customer', %L)$$, :'c'), 'P0001',
  'Cust still has 1 estimate, 1 job and 1 site. Delete those first.', 'a customer with live work is refused');
select throws_ok(format($$select trash_record('site', %L)$$, :'p'), 'P0001',
  '1 Main St still has 1 estimate and 1 job. Delete those first.', 'a site with live work is refused');
select throws_ok(format($$select trash_record('estimate', %L)$$, :'e'), 'P0001',
  'Gate cameras has job J-9001. Delete the job first.', 'an estimate with a live job is refused');
select throws_ok($$select trash_record('widget', gen_random_uuid())$$, '22023', null, 'an unknown kind is refused');
select throws_ok($$select trash_record('job', gen_random_uuid())$$, 'P0002', null, 'a missing record is refused');

-- ---- trash the job: it and what belongs to it leave every read
select lives_ok(format($$select trash_record('job', %L)$$, :'j'), 'the office trashes the job');
select is((select count(*)::int from jobs where id = :'j'), 0, 'the job is gone from jobs');
select is((select count(*)::int from tasks where job_id = :'j'), 0, 'its tasks are gone');
select is((select count(*)::int from time_entries where job_id = :'j'), 0, 'its time is gone');
select results_eq($$select kind, label, deleted_by from trash_list()$$,
  format($$values ('job'::text, 'J-9001 · Gate cameras'::text, %L::uuid)$$, :'o'), 'the Trash lists it, with who deleted it');
select throws_ok(format($$select trash_record('job', %L)$$, :'j'), 'P0002', null, 'trashing it again is refused');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select is((select count(*)::int from tasks where job_id = :'j'), 0, 'the tech no longer sees its tasks');
select throws_ok($$select clock_in_by_job_number(null, 'J-9001')$$, 'P0002', 'Job J-9001 was not found.', 'and cannot clock in to it');

-- ---- now the estimate can go, then the site and customer
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select lives_ok(format($$select trash_record('estimate', %L)$$, :'e'), 'the estimate goes once its job is in the Trash');
select is((select count(*)::int from estimates where id = :'e'), 0, 'the estimate is gone');
select lives_ok(format($$select trash_record('site', %L)$$, :'p'), 'then the site');
select is(json_array_length(site_summaries()), 0, 'the Sites list drops it');
select lives_ok(format($$select trash_record('customer', %L)$$, :'c'), 'then the customer');
select is((select count(*)::int from trash_list()), 4, 'four things in the Trash');

-- ---- restore brings it all back, children included
select throws_ok(format($$select restore_record('job', %L)$$, :'j'), 'P0001', 'Restore E-9001 · Gate cameras first.',
  'a job under a trashed estimate waits for the estimate');
select lives_ok(format($$select restore_record('customer', %L); select restore_record('site', %L); select restore_record('estimate', %L)$$, :'c', :'p', :'e'),
  'restore the customer, site and estimate');
select lives_ok(format($$select restore_record('job', %L)$$, :'j'), 'restore the job');
select is((select count(*)::int from tasks where job_id = :'j'), 1, 'its tasks are back');
select is((select count(*)::int from time_entries where job_id = :'j'), 1, 'its time is back');
select throws_ok(format($$select restore_record('job', %L)$$, :'j'), 'P0002', null, 'restoring twice is refused');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select is((select count(*)::int from trash_list()), 0, 'a tech sees nothing in the Trash');

select * from finish();
rollback;
