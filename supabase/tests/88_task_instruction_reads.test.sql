-- 20261209030000_task_special_instruction.sql: the office writes a task's special instruction; an assignee records their
-- own read of it for a task they are on; the office and the job's leads read every read, anyone else only their own.
-- O = office, S = supervisor leading J, T and U = techs on task K, V = tech not on K. L = a task on J nobody is on.
begin;
create extension if not exists pgtap with schema extensions;
select plan(18);

\set o '00000000-0000-0000-0000-00000000000a'
\set s '00000000-0000-0000-0000-00000000000f'
\set t '00000000-0000-0000-0000-00000000000b'
\set u '00000000-0000-0000-0000-00000000000c'
\set v '00000000-0000-0000-0000-00000000000d'
\set c1 '00000000-0000-0000-0000-0000000000c1'
\set p1 '00000000-0000-0000-0000-0000000000f1'
\set j '00000000-0000-0000-0000-000000001001'
\set j2 '00000000-0000-0000-0000-000000001002'
\set k '00000000-0000-0000-0000-000000002001'
\set l '00000000-0000-0000-0000-000000002002'

insert into auth.users (id, email) values (:'o', 'o@example.test'), (:'s', 's@example.test'), (:'t', 't@example.test'),
  (:'u', 'u@example.test'), (:'v', 'v@example.test');
insert into profiles (id, full_name, role) values (:'o', 'Olive Office', 'office'), (:'s', 'Sam Super', 'supervisor'),
  (:'t', 'Ana Tech', 'tech'), (:'u', 'Devon Tech', 'tech'), (:'v', 'Vic Tech', 'tech');
insert into customers (id, name) values (:'c1', 'Cust');
insert into properties (id, customer_id, street1, city) values (:'p1', :'c1', '1 Main St', 'Mesa');
insert into jobs (id, job_number, customer_id, property_id, title) values (:'j', 98001, :'c1', :'p1', 'Gate'), (:'j2', 98002, :'c1', :'p1', 'Other');
insert into tasks (id, job_id, title, special_instruction) values (:'k', :'j', 'Demo server', 'Demo the OpenEye server first'), (:'l', :'j', 'Pull cable', '');
insert into task_assignees (task_id, job_id, user_id) values (:'k', :'j', :'t'), (:'k', :'j', :'u'), (:'k', :'j', :'s');

select col_not_null('public', 'tasks', 'special_instruction', 'tasks.special_instruction is not null');
select col_default_is('public', 'tasks', 'special_instruction', '', 'and empty by default');

-- ---- tech T
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select lives_ok(format($$insert into task_instruction_reads (task_id, job_id, instruction_hash) values (%L, %L, 'abc123')$$, :'k', :'j'),
  'an assignee records their read');
select lives_ok(format($$insert into task_instruction_reads (task_id, job_id, instruction_hash, read_at) values (%L, %L, 'abc123', now() - interval '3 hours')$$, :'k', :'j'),
  'with the time it was read offline');
select ok((select bool_and(recorded_at = now()) from task_instruction_reads), 'the server stamps when each read arrived');
select throws_ok(format($$insert into task_instruction_reads (task_id, job_id, instruction_hash, read_at) values (%L, %L, 'abc123', now() + interval '1 hour')$$, :'k', :'j'),
  '42501', null, 'never in the future');
select throws_ok(format($$insert into task_instruction_reads (task_id, job_id, instruction_hash) values (%L, %L, 'abc123')$$, :'l', :'j'),
  '42501', null, 'not for a task they are not on');
select throws_ok(format($$insert into task_instruction_reads (task_id, job_id, user_id, instruction_hash) values (%L, %L, %L, 'abc123')$$, :'k', :'j', :'u'),
  '42501', null, 'not for someone else');
select throws_ok(format($$insert into task_instruction_reads (task_id, job_id, instruction_hash) values (%L, %L, 'abc123')$$, :'k', :'j2'),
  '23503', null, 'not under another job (the task is not on it)');
select throws_ok(format($$update task_instruction_reads set read_at = now() where task_id = %L$$, :'k'), '42501', null, 'no updates');
select throws_ok(format($$delete from task_instruction_reads where task_id = %L$$, :'k'), '42501', null, 'no deletes');
select throws_ok(format($$update tasks set special_instruction = '' where id = %L$$, :'k'), '42501', null, 'a tech cannot change the instruction');

-- ---- tech U reads only their own
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000c","role":"authenticated"}';
select is((select count(*)::int from task_instruction_reads), 0, 'another tech sees none of my reads');
select lives_ok(format($$insert into task_instruction_reads (task_id, job_id, instruction_hash) values (%L, %L, 'def456')$$, :'k', :'j'), 'they record their own');
select is((select count(*)::int from task_instruction_reads), 1, 'and see only it');

-- ---- tech V, not on the task
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000d","role":"authenticated"}';
select is((select count(*)::int from task_instruction_reads), 0, 'a tech off the task sees none');

-- ---- the office and the job's lead
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select is((select count(*)::int from task_instruction_reads), 3, 'the office sees every read');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000f","role":"authenticated"}';
select is((select count(*)::int from task_instruction_reads), 3, 'a supervisor leading the job sees every read on it');

select * from finish();
rollback;
