begin;
create extension if not exists pgtap with schema extensions;
select plan(10);

-- O = office, S = supervisor (lead of J1), T = tech assigned on J1's task.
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
select accept_estimate_to_job(e.id, '{}', 1000,
  format('[{"section_id":"%s","material_cost_cents":0,"labour_cost_cents":0,"labour_hours":8,"overhead_cents":0,"material_sell_cents":0,"labour_sell_cents":0,"sell_cents":1000}]', s.id)::jsonb, '[]')
  from estimates e join estimate_sections s on s.version_id = e.current_version_id where e.title = 'P1';
select j.id as j1 from jobs j join estimates e on e.id = j.estimate_id where e.title = 'P1' \gset
select id as task1 from tasks where job_id = :'j1' \gset
insert into task_assignees (task_id, job_id, user_id) values (:'task1', :'j1', '00000000-0000-0000-0000-00000000000b');

-- 1. the office sets and moves a milestone's targets
insert into job_milestones (job_id, title, target_start, target_end) values (:'j1', 'Rough-in', '2026-12-07', '2026-12-11') returning id as m1 \gset
select is((select target_end from job_milestones where id = :'m1'), '2026-12-11'::date, 'the office adds a milestone with targets');
update job_milestones set target_end = '2026-12-15' where id = :'m1';
select is((select target_end from job_milestones where id = :'m1'), '2026-12-15'::date, 'the office moves the target end');
select throws_ok(format($$update job_milestones set target_end = '2026-12-01' where id = %L$$, :'m1'), '23514', null,
  'a target end before the target start is refused');

-- 2. the supervisor reads the targets and still edits the milestone, but cannot set or move a target
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000d","role":"authenticated"}';
select is((select target_start from job_milestones where id = :'m1'), '2026-12-07'::date, 'a supervisor reads the targets');
select lives_ok(format($$update job_milestones set title = 'Rough-in A', sort_order = 2 where id = %L$$, :'m1'), 'a supervisor renames and reorders');
select throws_ok(format($$update job_milestones set target_end = '2026-12-20' where id = %L$$, :'m1'), '42501', null,
  'a supervisor cannot move a target');
select throws_ok(format($$update job_milestones set target_start = null where id = %L$$, :'m1'), '42501', null,
  'a supervisor cannot clear a target');
select throws_ok(format($$insert into job_milestones (job_id, title, target_end) values (%L, 'Trim', '2026-12-20')$$, :'j1'), '42501', null,
  'a supervisor cannot add a milestone with a target');
select lives_ok(format($$insert into job_milestones (job_id, title) values (%L, 'Trim')$$, :'j1'), 'a supervisor adds a milestone without targets');

-- 3. a tech reads no milestones, so no targets
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select is((select count(*)::int from job_milestones), 0, 'a tech reads no milestones or targets');

select * from finish();
rollback;
