begin;
create extension if not exists pgtap with schema extensions;
select plan(14);

-- A supervisor reading visits when a visit on a non-active job has people on it looped through RLS
-- (job_schedule_assignees -> can_see_job -> jobs -> is_on_job -> job_schedule_assignees ...) until the stack ran out.
-- The policies keep today's meaning for every role; only the loop is gone.

\set o '00000000-0000-0000-0000-00000000000a'
\set s '00000000-0000-0000-0000-00000000000d'
\set t '00000000-0000-0000-0000-00000000000b'
\set t2 '00000000-0000-0000-0000-00000000000e'
\set c1 '00000000-0000-0000-0000-0000000000c1'
\set ja '00000000-0000-0000-0000-00000000a001'
\set jc '00000000-0000-0000-0000-00000000a003'
\set jd '00000000-0000-0000-0000-00000000a004'
\set jx '00000000-0000-0000-0000-00000000a005'
\set va '00000000-0000-0000-0000-00000000c001'
\set vc '00000000-0000-0000-0000-00000000c003'
\set vc2 '00000000-0000-0000-0000-00000000c013'
\set vd '00000000-0000-0000-0000-00000000c004'
\set vx '00000000-0000-0000-0000-00000000c005'

insert into auth.users (id, email) values (:'o', 'o@example.test'), (:'s', 's@example.test'), (:'t', 't@example.test'), (:'t2', 't2@example.test');
insert into profiles (id, full_name, role) values (:'o', 'O', 'office'), (:'s', 'S', 'supervisor'), (:'t', 'T', 'tech'), (:'t2', 'T2', 'tech');
insert into customers (id, name) values (:'c1', 'Cust');
-- JA active; JC complete with S on it; JD complete without S; JX cancelled
insert into jobs (id, job_number, customer_id, title) values
  (:'ja', 98201, :'c1', 'A'), (:'jc', 98203, :'c1', 'C'), (:'jd', 98204, :'c1', 'D'), (:'jx', 98205, :'c1', 'X');
set local session_replication_role = replica;   -- skip the closeout guard: only the status matters here
update jobs set status = 'complete' where id in (:'jc', :'jd');
update jobs set status = 'cancelled' where id = :'jx';
set local session_replication_role = origin;
insert into job_schedules (id, job_id, starts_at, ends_at) values
  (:'va', :'ja', now(), now() + interval '1 hour'), (:'vc', :'jc', now(), now() + interval '1 hour'),
  (:'vc2', :'jc', now(), now() + interval '1 hour'), (:'vd', :'jd', now(), now() + interval '1 hour'),
  (:'vx', :'jx', now(), now() + interval '1 hour');
insert into job_schedule_assignees (schedule_id, job_id, user_id) values
  (:'va', :'ja', :'t'), (:'vc', :'jc', :'t'), (:'vc2', :'jc', :'s'), (:'vd', :'jd', :'t'), (:'vx', :'jx', :'t');

set local role authenticated;

-- the supervisor: active jobs, and non-cancelled jobs they are on; never the loop
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000d","role":"authenticated"}';
select lives_ok('select count(*) from job_schedules', 'a supervisor reads visits without looping');
select lives_ok('select count(*) from job_schedule_assignees', 'and their people');
select set_eq('select id from job_schedules', array[:'va', :'vc', :'vc2']::uuid[], 'the active job and the complete job they are on');
select set_eq('select schedule_id from job_schedule_assignees', array[:'va', :'vc', :'vc2']::uuid[], 'the same visits'' people');
select is((select count(*)::int from job_schedule_assignees where schedule_id in (:'vd', :'vx')), 0,
  'nothing of a complete job they are not on, nor a cancelled one');

-- the office: everything
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select is((select count(*)::int from job_schedules), 5, 'the office reads every visit');
select is((select count(*)::int from job_schedule_assignees), 5, 'and every visit''s people');

-- a tech: the visits they are on and their own rows
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select set_eq('select id from job_schedules', array[:'va', :'vc', :'vd', :'vx']::uuid[], 'a tech reads the visits they are on');
select set_eq('select schedule_id from job_schedule_assignees', array[:'va', :'vc', :'vd', :'vx']::uuid[], 'and only their own rows');
select is((select count(*)::int from job_schedule_assignees where user_id <> :'t'), 0, 'never someone else''s');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000e","role":"authenticated"}';
select is((select count(*)::int from job_schedules), 0, 'a tech on nothing reads no visits');
select is((select count(*)::int from job_schedule_assignees), 0, 'and no people');

-- writes keep their rules: the supervisor adds someone on the active job, not on a complete job they are not on
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000d","role":"authenticated"}';
select lives_ok(format($$insert into job_schedule_assignees (schedule_id, job_id, user_id) values (%L, %L, %L)$$, :'va', :'ja', :'t2'),
  'a supervisor adds a person on an active job');
select throws_ok(format($$insert into job_schedule_assignees (schedule_id, job_id, user_id) values (%L, %L, %L)$$, :'vd', :'jd', :'t2'),
  '42501', null, 'not on a complete job they are not on');

select * from finish();
rollback;
