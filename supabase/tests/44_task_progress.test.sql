begin;
create extension if not exists pgtap with schema extensions;
select plan(13);

-- O = office; T on J1's task; T2 on J2's task (not on J1's task).
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'o@example.test'),
  ('00000000-0000-0000-0000-00000000000b', 't@example.test'),
  ('00000000-0000-0000-0000-00000000000c', 't2@example.test');
insert into profiles (id, full_name, role) values
  ('00000000-0000-0000-0000-00000000000a', 'O', 'office'),
  ('00000000-0000-0000-0000-00000000000b', 'T', 'tech'),
  ('00000000-0000-0000-0000-00000000000c', 'T2', 'tech');
insert into customers (id, name) values ('00000000-0000-0000-0000-0000000000c1', 'Cust');

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select create_estimate('P1', '00000000-0000-0000-0000-0000000000c1');
select create_estimate('P2', '00000000-0000-0000-0000-0000000000c1');
select accept_estimate_to_job(e.id, '{}', 1000, format('[{"section_id":"%s","material_cost_cents":0,"labour_cost_cents":0,"labour_hours":8,"overhead_cents":0,"material_sell_cents":0,"labour_sell_cents":0,"sell_cents":1000}]', s.id)::jsonb, '[]')
  from estimates e join estimate_sections s on s.version_id = e.current_version_id where e.title = 'P1';
select accept_estimate_to_job(e.id, '{}', 1000, format('[{"section_id":"%s","material_cost_cents":0,"labour_cost_cents":0,"labour_hours":8,"overhead_cents":0,"material_sell_cents":0,"labour_sell_cents":0,"sell_cents":1000}]', s.id)::jsonb, '[]')
  from estimates e join estimate_sections s on s.version_id = e.current_version_id where e.title = 'P2';
select j.id as j1, t.id as task1 from jobs j join tasks t on t.job_id = j.id join estimates e on e.id = j.estimate_id where e.title = 'P1' \gset
select j.id as j2, t.id as task2 from jobs j join tasks t on t.job_id = j.id join estimates e on e.id = j.estimate_id where e.title = 'P2' \gset
insert into task_assignees (task_id, job_id, user_id) values
  (:'task1', :'j1', '00000000-0000-0000-0000-00000000000b'),
  (:'task2', :'j2', '00000000-0000-0000-0000-00000000000c');

-- 1. T sets total=15, unit='cables', done=6 on a task with no total (moving from todo -> in_progress)
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select lives_ok(
  format($$update tasks set status = 'in_progress', progress_total = 15, progress_unit = 'cables', progress_done = 6 where id = %L$$, :'task1'),
  'tech sets total, unit and done once when total is null');
select results_eq(
  format($$select progress_done, progress_total, progress_unit from tasks where id = %L$$, :'task1'),
  $$values (6::numeric, 15::numeric, 'cables'::text)$$,
  'progress values are stored');

-- 2. T tries to change total to 20 afterwards -> 42501
select throws_ok(
  format($$update tasks set progress_total = 20 where id = %L$$, :'task1'),
  '42501', 'the office sets the total',
  'tech cannot change total once set');

-- 3. T sets done to 16 when total is 15 -> 23514 check
select throws_ok(
  format($$update tasks set progress_done = 16 where id = %L$$, :'task1'),
  '23514', null,
  'done cannot exceed total');

-- 4. T sets done to -1 -> 23514 check
select throws_ok(
  format($$update tasks set progress_done = -1 where id = %L$$, :'task1'),
  '23514', null,
  'done cannot be negative');

-- 5. T changes title along with done -> 42501
select throws_ok(
  format($$update tasks set title = 'Sneaky', progress_done = 7 where id = %L$$, :'task1'),
  '42501', null,
  'tech cannot change other task columns alongside progress');

-- 6. T2 (not on task1) updates done -> 0 rows changed (RLS)
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000c","role":"authenticated"}';
select is_empty(
  format($$update tasks set progress_done = 8 where id = %L returning id$$, :'task1'),
  'tech not assigned to the task updates zero rows');

-- 7. Office changes total -> passes
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select lives_ok(
  format($$update tasks set progress_total = 20 where id = %L$$, :'task1'),
  'office can change total');

-- 8. Office marks task done; T tries to update progress_done -> 42501
update tasks set status = 'done' where id = :'task1';
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select throws_ok(
  format($$update tasks set progress_done = 10 where id = %L$$, :'task1'),
  '42501', 'this task is done',
  'tech cannot update progress on a done task');

-- 9. A Scheduled task can be counted without changing its status
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
update tasks set status = 'scheduled', progress_unit = 'cables' where id = :'task2';
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000c","role":"authenticated"}';
select lives_ok(
  format($$update tasks set progress_done = 2 where id = %L$$, :'task2'),
  'tech counts progress on a Scheduled task');
select results_eq(
  format($$select status::text, progress_done from tasks where id = %L$$, :'task2'),
  $$values ('scheduled'::text, 2::numeric)$$,
  'the status stays Scheduled');

-- 10. A unit the office chose is locked, even with no total yet
select throws_ok(
  format($$update tasks set progress_total = 10, progress_unit = 'feet' where id = %L$$, :'task2'),
  '42501', 'the office sets the unit',
  'tech cannot replace the office''s unit');

-- 11. Status rules still apply when the status changes
select throws_ok(
  format($$update tasks set status = 'done' where id = %L$$, :'task2'),
  '42501', null,
  'tech still cannot set Done');

reset role;
select * from finish();
rollback;
