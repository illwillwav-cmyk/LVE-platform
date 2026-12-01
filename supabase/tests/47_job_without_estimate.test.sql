begin;
create extension if not exists pgtap with schema extensions;
select plan(24);

-- Jobs made from a customer and a site, with no estimate. O = office, S = supervisor, T = tech.
-- C1 has sites P1 and P2; C2 has P3. Jobber job 2298 is C1's at P2.
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'o@example.test'),
  ('00000000-0000-0000-0000-00000000000b', 't@example.test'),
  ('00000000-0000-0000-0000-00000000000d', 's@example.test');
insert into profiles (id, full_name, role) values
  ('00000000-0000-0000-0000-00000000000a', 'O', 'office'),
  ('00000000-0000-0000-0000-00000000000b', 'T', 'tech'),
  ('00000000-0000-0000-0000-00000000000d', 'S', 'supervisor');
insert into customers (id, jobber_id, name, company_name) values
  ('00000000-0000-0000-0000-0000000000c1', 'c1', 'Cust', 'AZ Foods'),
  ('00000000-0000-0000-0000-0000000000c2', 'c2', 'Other', '');
insert into properties (id, jobber_id, customer_id, street1, city) values
  ('00000000-0000-0000-0000-0000000000f1', 'p1', '00000000-0000-0000-0000-0000000000c1', '1 Main St', 'Mesa'),
  ('00000000-0000-0000-0000-0000000000f2', 'p2', '00000000-0000-0000-0000-0000000000c1', '2 Side St', ''),
  ('00000000-0000-0000-0000-0000000000f3', 'p3', '00000000-0000-0000-0000-0000000000c2', '3 Far Rd', '');
select '00000000-0000-0000-0000-00000000000a' as o, '00000000-0000-0000-0000-00000000000b' as t,
       '00000000-0000-0000-0000-00000000000d' as s, '00000000-0000-0000-0000-0000000000c1' as c1,
       '00000000-0000-0000-0000-0000000000c2' as c2, '00000000-0000-0000-0000-0000000000f1' as p1,
       '00000000-0000-0000-0000-0000000000f2' as p2, '00000000-0000-0000-0000-0000000000f3' as p3 \gset

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select import_jobber_jobs($$[
  {"jobber_id":"jj-2298","job_number":2298,"client_jobber_id":"c1","property_jobber_id":"p2","title":"Low Light Issue","status":"active",
   "start_at":null,"end_at":null,"completed_at":null,"total_cents":0,"instructions":"",
   "jobber_url":"","jobber_updated_at":"2026-02-01T00:00:00Z"},
  {"jobber_id":"jj-2400","job_number":2400,"client_jobber_id":"c2","property_jobber_id":"p3","title":"Far job","status":"active",
   "start_at":null,"end_at":null,"completed_at":null,"total_cents":0,"instructions":"",
   "jobber_url":"","jobber_updated_at":"2026-02-01T00:00:00Z"}]$$::jsonb, '[]');

-- the office makes one with the next number
select create_job_from_site(:'c1', :'p1', 'Service call', 'Replace the NVR') as j1 \gset
select results_eq(format($$select job_number, estimate_id, baseline_version_id, customer_name, site_address, scope_of_work, title, pm_id
                           from jobs where id = %L$$, :'j1'),
  format($$values (2401, null::uuid, null::uuid, 'AZ Foods', '1 Main St, Mesa', 'Replace the NVR', 'Service call', %L::uuid)$$, :'o'),
  'a job from a site: next number past every Jobber number, no estimate, the site''s name and address, the scope kept');
select is((select count(*)::int from tasks where job_id = :'j1'), 0, 'and no tasks: they are added by hand');
select is((select property_id from jobs where id = :'j1'), :'p1'::uuid, 'it sits on its site');

-- a typed number
select create_job_from_site(:'c1', :'p1', 'Typed', '', 5000) as j5000 \gset
select is((select job_number from jobs where id = :'j5000'), 5000, 'a typed number is used');
-- a Jobber job: its number, and the link
select create_job_from_site(:'c1', :'p2', 'From Jobber', '', null, 'jj-2298') as j2 \gset
select results_eq(format($$select job_number, jobber_job_id from jobs where id = %L$$, :'j2'), $$values (2298, 'jj-2298')$$,
  'a linked job takes the Jobber number and stores the link');
select throws_ok(format($$select create_job_from_site(%L, %L, 'Again', '', null, 'jj-2298')$$, :'c1', :'p2'),
  'that Jobber job already has an LVE job',
  'a Jobber job links to one LVE job only');
select throws_ok(format($$select create_job_from_site(%L, %L, 'Wrong', '', 2299, 'jj-2400')$$, :'c2', :'p3'),
  'job number does not match Jobber job #2400', 'a typed number must match the linked Jobber job');
select throws_ok(format($$select create_job_from_site(%L, %L, 'Other', '', null, 'jj-2400')$$, :'c1', :'p1'),
  'that Jobber job belongs to another customer', 'a Jobber job of another customer is refused');
select throws_ok(format($$select create_job_from_site(%L, %L, 'Clash', '', 2400)$$, :'c1', :'p1'),
  'job number belongs to Jobber job #2400', 'an unlinked number held by a Jobber job is refused');
select throws_ok(format($$select create_job_from_site(%L, %L, 'Taken', '', 5000)$$, :'c1', :'p1'),
  'job number is already in use', 'a number in use is refused');

-- refusals
select throws_ok(format($$select create_job_from_site(%L, %L, 'Elsewhere', '')$$, :'c1', :'p3'),
  'site does not belong to that customer', 'a site of another customer is refused');
select throws_ok(format($$select create_job_from_site(%L, %L, '  ', '')$$, :'c1', :'p1'),
  'a job needs a title', 'a blank title is refused');
select throws_ok(format($$select create_job_from_site(%L, null, 'No site', '')$$, :'c1'),
  'site does not belong to that customer', 'a site is required');

-- the pair check: estimate and baseline are both set or both null
select create_estimate('E1', :'c1', :'p1') as e1 \gset
select throws_ok(format($$insert into jobs (job_number, estimate_id, title, customer_id) values (6000, %L, 'Half', %L)$$, :'e1', :'c1'),
  '23514', null, 'an estimate with no baseline is refused');
select throws_ok(format($$insert into jobs (job_number, baseline_version_id, title, customer_id)
                          select 6001, current_version_id, 'Half', %L from estimates where id = %L$$, :'c1', :'e1'),
  '23514', null, 'a baseline with no estimate is refused');
select throws_ok(format($$update jobs set estimate_id = %L where id = %L$$, :'e1', :'j1'),
  'job number and baseline cannot change', 'a job with no estimate cannot be given one later');

-- the budget still has a row for it (left joins), with nothing in it
select results_eq(format($$select estimate_number, version_no, section_id from job_budget(%L)$$, :'j1'),
  $$values (null::int, null::int, null::uuid)$$, 'job_budget gives a job with no estimate one empty row');

-- a tech on it sees it like any job
insert into tasks (job_id, title) values (:'j1', 'Swap NVR') returning id as task1 \gset
insert into task_assignees (task_id, job_id, user_id) values (:'task1', :'j1', :'t');

-- the supervisor
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000d","role":"authenticated"}';
select ok(exists (select 1 from job_budget() where job_id = :'j1'), 'a supervisor''s list of active jobs has it');
select ok(exists (select 1 from jobs where id = :'j1'), 'a supervisor reads it');
select throws_ok(format($$select create_job_from_site(%L, %L, 'Sup', '')$$, :'c1', :'p1'), '42501', null,
  'a supervisor cannot make one');

-- the tech
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select throws_ok(format($$select create_job_from_site(%L, %L, 'Tech', '')$$, :'c1', :'p1'), '42501', null,
  'a tech cannot make one');
select ok(exists (select 1 from jobs where id = :'j1'), 'the assigned tech reads the job');
select is((select count(*)::int from tasks where job_id = :'j1'), 1, 'and its hand-made task');
select ok(not exists (select 1 from job_budget(:'j1')), 'and no budget');

select * from finish();
rollback;
