begin;
create extension if not exists pgtap with schema extensions;
select plan(18);

-- O = office, S = supervisor, T = tech assigned on J1's task. J2 is complete.
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'o@example.test'),
  ('00000000-0000-0000-0000-00000000000d', 's@example.test'),
  ('00000000-0000-0000-0000-00000000000b', 't@example.test');
insert into profiles (id, full_name, role) values
  ('00000000-0000-0000-0000-00000000000a', 'O', 'office'),
  ('00000000-0000-0000-0000-00000000000d', 'S', 'supervisor'),
  ('00000000-0000-0000-0000-00000000000b', 'T', 'tech');
insert into customers (id, name) values ('00000000-0000-0000-0000-0000000000c1', 'Cust');

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select create_estimate('P1', '00000000-0000-0000-0000-0000000000c1');
select create_estimate('P2', '00000000-0000-0000-0000-0000000000c1');
select accept_estimate_to_job(e.id, '{}', 1000,
  format('[{"section_id":"%s","material_cost_cents":0,"labour_cost_cents":0,"labour_hours":8,"overhead_cents":0,"material_sell_cents":0,"labour_sell_cents":0,"sell_cents":1000}]', s.id)::jsonb, '[]')
  from estimates e join estimate_sections s on s.version_id = e.current_version_id where e.title in ('P1', 'P2');
select j.id as j1 from jobs j join estimates e on e.id = j.estimate_id where e.title = 'P1' \gset
select j.id as j2 from jobs j join estimates e on e.id = j.estimate_id where e.title = 'P2' \gset
select id as task1 from tasks where job_id = :'j1' \gset
select id as task2 from tasks where job_id = :'j2' \gset
insert into task_assignees (task_id, job_id, user_id) values (:'task1', :'j1', '00000000-0000-0000-0000-00000000000b');
insert into job_schedules (job_id, starts_at, ends_at) values (:'j1', now() + interval '1 day', now() + interval '1 day 4 hours')
  returning id as v1 \gset
insert into job_schedule_assignees (schedule_id, job_id, user_id) values (:'v1', :'j1', '00000000-0000-0000-0000-00000000000b');
insert into closeout_signoffs (job_id, kind, not_needed, note) select :'j2', k, true, 'Not needed in this test' from unnest(enum_range(null::closeout_check)) k;   -- slice 6: Complete needs a done closeout
update jobs set status = 'complete', warranty_start = current_date where id = :'j2';

-- 1. the office adds a milestone and marks it reached
insert into job_milestones (job_id, title, due_date) values (:'j1', 'Rough-in', current_date) returning id as m1 \gset
update job_milestones set reached_on = current_date where id = :'m1';
select is((select reached_on from job_milestones where id = :'m1'), current_date, 'the office marks a milestone reached');
select throws_ok(format($$insert into job_milestones (job_id, title) values (%L, '  ')$$, :'j1'), '23514', null, 'a blank title is refused');

-- 2. a supervisor on an active job does the same; not on a complete one
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000d","role":"authenticated"}';
insert into job_milestones (job_id, title) values (:'j1', 'Trim') returning id as m2 \gset
select lives_ok(format($$update job_milestones set reached_on = current_date where id = %L$$, :'m2'), 'a supervisor updates a milestone');
select is((select reached_on from job_milestones where id = :'m2'), current_date, 'and it is reached');
select throws_ok(format($$insert into job_milestones (job_id, title) values (%L, 'Late')$$, :'j2'), '42501', null,
  'a supervisor cannot add a milestone on a complete job');

-- 3. a tech reads neither table and writes neither
reset role;
insert into job_schedule_tasks (schedule_id, task_id, job_id) values (:'v1', :'task1', :'j1');
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select is((select count(*)::int from job_milestones), 0, 'a tech reads no milestones');
select is((select count(*)::int from job_schedule_tasks), 0, 'a tech reads no visit-task links');
select throws_ok(format($$insert into job_milestones (job_id, title) values (%L, 'Mine')$$, :'j1'), '42501', null, 'a tech cannot add a milestone');
select throws_ok(format($$insert into job_schedule_tasks (schedule_id, task_id, job_id) values (%L, %L, %L)$$, :'v1', :'task1', :'j1'),
  '42501', null, 'a tech cannot link a task to a visit');

-- 4. a tech cannot move their task to a milestone; a supervisor can
select throws_ok(format($$update tasks set milestone_id = %L where id = %L$$, :'m1', :'task1'), '42501', null,
  'a tech cannot change a task''s milestone');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000d","role":"authenticated"}';
update tasks set milestone_id = :'m1' where id = :'task1';
select is((select milestone_id from tasks where id = :'task1'), :'m1'::uuid, 'a supervisor moves a task to a milestone');

-- 5. a task cannot point at another job's milestone
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
insert into job_milestones (job_id, title) values (:'j2', 'Closeout') returning id as m3 \gset
select throws_ok(format($$update tasks set milestone_id = %L where id = %L$$, :'m3', :'task1'), '23503', null,
  'a task cannot join another job''s milestone');

-- 6. deleting a milestone leaves its task with no milestone
delete from job_milestones where id = :'m1';
select is((select milestone_id from tasks where id = :'task1'), null, 'the task has no milestone once it is deleted');
select is((select count(*)::int from tasks where id = :'task1'), 1, 'and the task still exists');

-- 7. links stay within one job
delete from job_schedule_tasks;
select lives_ok(format($$insert into job_schedule_tasks (schedule_id, task_id, job_id) values (%L, %L, %L)$$, :'v1', :'task1', :'j1'),
  'the office links a task to a visit on its job');
select throws_ok(format($$insert into job_schedule_tasks (schedule_id, task_id, job_id) values (%L, %L, %L)$$, :'v1', :'task2', :'j1'),
  '23503', null, 'another job''s task cannot be linked to the visit');

-- 8. deleting the visit removes the link and leaves the task's status alone
update tasks set status = 'in_progress' where id = :'task1';
delete from job_schedules where id = :'v1';
select is((select count(*)::int from job_schedule_tasks), 0, 'deleting a visit removes its task links');
select is((select status::text from tasks where id = :'task1'), 'in_progress', 'and the task keeps its status');

reset role;
select * from finish();
rollback;
