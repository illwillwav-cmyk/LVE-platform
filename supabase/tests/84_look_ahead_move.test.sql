begin;
create extension if not exists pgtap with schema extensions;
select plan(13);

-- Schedule Look-ahead (spec 2026-12-06-lve-schedule-look-ahead-design.md): apply_look_ahead_move applies a whole drop
-- (dates, people, task assignees) in one go. Office and a supervisor on an active job can; a tech cannot; a refused
-- write leaves nothing changed.

\set o '00000000-0000-0000-0000-00000000000a'
\set s '00000000-0000-0000-0000-00000000000d'
\set t '00000000-0000-0000-0000-00000000000b'
\set t2 '00000000-0000-0000-0000-00000000000e'
\set c1 '00000000-0000-0000-0000-0000000000c1'
\set ja '00000000-0000-0000-0000-00000000a001'
\set jb '00000000-0000-0000-0000-00000000a002'
\set ta '00000000-0000-0000-0000-00000000b001'
\set tb '00000000-0000-0000-0000-00000000b002'
\set va '00000000-0000-0000-0000-00000000c001'

insert into auth.users (id, email) values (:'o', 'o@example.test'), (:'s', 's@example.test'), (:'t', 't@example.test'), (:'t2', 't2@example.test');
insert into profiles (id, full_name, role) values (:'o', 'O', 'office'), (:'s', 'S', 'supervisor'), (:'t', 'T', 'tech'), (:'t2', 'T2', 'tech');
insert into customers (id, name) values (:'c1', 'Cust');
insert into jobs (id, job_number, customer_id, title) values (:'ja', 98101, :'c1', 'A'), (:'jb', 98102, :'c1', 'B');
insert into tasks (id, job_id, title) values (:'ta', :'ja', 'Pull cable'), (:'tb', :'jb', 'Other job');
insert into task_assignees (task_id, job_id, user_id) values (:'ta', :'ja', :'t');
insert into job_schedules (id, job_id, starts_at, ends_at) values
  (:'va', :'ja', '2026-12-08 07:00-07', '2026-12-08 15:00-07');
insert into job_schedule_assignees (schedule_id, job_id, user_id) values (:'va', :'ja', :'t');

set local role authenticated;

-- 1. the office moves A to Thursday and hands it (and its task) from T to T2
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select lives_ok(format($$select apply_look_ahead_move(%L, '2026-12-10 07:00-07', '2026-12-10 15:00-07', array[%L]::uuid[], array[%L]::uuid[],
  '[{"taskId":"%s","userId":"%s"}]', '[{"taskId":"%s","userId":"%s"}]')$$, :'va', :'t2', :'t', :'ta', :'t2', :'ta', :'t'), 'the office moves a visit');
select is((select starts_at from job_schedules where id = :'va'), '2026-12-10 07:00-07'::timestamptz, 'the dates moved');
select is(array(select user_id from job_schedule_assignees where schedule_id = :'va'), array[:'t2']::uuid[], 'T2 replaced T on the visit');
select is(array(select user_id from task_assignees where task_id = :'ta'), array[:'t2']::uuid[], 'and on its task');

-- 2. Undo: the same call turned around
select lives_ok(format($$select apply_look_ahead_move(%L, '2026-12-08 07:00-07', '2026-12-08 15:00-07', array[%L]::uuid[], array[%L]::uuid[],
  '[{"taskId":"%s","userId":"%s"}]', '[{"taskId":"%s","userId":"%s"}]')$$, :'va', :'t', :'t2', :'ta', :'t', :'ta', :'t2'), 'Undo');
select is(array(select user_id from job_schedule_assignees where schedule_id = :'va'), array[:'t']::uuid[], 'T is back on the visit');

-- 3. a refused write (a task from another job) leaves nothing changed
select throws_ok(format($$select apply_look_ahead_move(%L, '2026-12-11 07:00-07', '2026-12-11 15:00-07', array[%L]::uuid[], array[%L]::uuid[],
  '[{"taskId":"%s","userId":"%s"}]', '[]')$$, :'va', :'t2', :'t', :'tb', :'t2'), '23503', null, 'a task from another job is refused');
select is((select starts_at from job_schedules where id = :'va'), '2026-12-08 07:00-07'::timestamptz, 'and the dates did not move');
select is(array(select user_id from job_schedule_assignees where schedule_id = :'va'), array[:'t']::uuid[], 'nor the people');

-- 4. a supervisor on an active job can
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000d","role":"authenticated"}';
select lives_ok(format($$select apply_look_ahead_move(%L, '2026-12-09 07:00-07', '2026-12-09 15:00-07', array[%L]::uuid[], array[]::uuid[],
  '[{"taskId":"%s","userId":"%s"}]', '[]')$$, :'va', :'t2', :'ta', :'t2'), 'a supervisor moves a visit on an active job');
select is(array(select user_id from task_assignees where task_id = :'ta' order by user_id), array[:'t', :'t2']::uuid[], 'and adds T2 to its task');

-- 5. a tech cannot, even on their own visit
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select throws_ok(format($$select apply_look_ahead_move(%L, '2026-12-12 07:00-07', '2026-12-12 15:00-07', array[]::uuid[], array[%L]::uuid[], '[]', '[]')$$, :'va', :'t2'),
  '42501', null, 'a tech cannot move a visit');
reset role;
select is((select starts_at from job_schedules where id = :'va'), '2026-12-09 07:00-07'::timestamptz, 'and it stayed put');

select * from finish();
rollback;
