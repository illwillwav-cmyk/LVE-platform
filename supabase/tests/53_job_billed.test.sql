begin;
create extension if not exists pgtap with schema extensions;
select plan(14);

-- Slice 5 Task 6: job_billed, the office's typed "Billed to date" per job. Office only; nobody else reads or writes it.
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'o@example.test'),
  ('00000000-0000-0000-0000-00000000000b', 't@example.test'),
  ('00000000-0000-0000-0000-00000000000d', 's@example.test');
insert into profiles (id, full_name, role) values
  ('00000000-0000-0000-0000-00000000000a', 'O', 'office'),
  ('00000000-0000-0000-0000-00000000000b', 'T', 'tech'),
  ('00000000-0000-0000-0000-00000000000d', 'S', 'supervisor');
insert into customers (id, name) values ('00000000-0000-0000-0000-0000000000c1', 'Cust');
insert into properties (id, customer_id, street1) values
  ('00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-0000000000c1', '1 Main St');

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select create_job_from_site('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000f1', 'Service call', 'No bid') as j \gset
-- The tech and the supervisor are on the job, so only job_billed's own rule keeps them out.
update jobs set pm_id = '00000000-0000-0000-0000-00000000000d' where id = :'j';
insert into tasks (job_id, title) values (:'j', 'Pull cable') returning id as task \gset
insert into task_assignees (task_id, job_id, user_id) values (:'task', :'j', '00000000-0000-0000-0000-00000000000b');

-- 1-4. Office inserts, reads, updates (upsert on job_id); updated_by is the office user, updated_at moves
select lives_ok(format($$insert into job_billed (job_id, billed_cents, as_of) values ('%s', 500000, '2026-11-20')$$, :'j'), 'office records billed to date');
select is((select billed_cents from job_billed where job_id = :'j'), 500000::bigint, 'office reads it');
select lives_ok(format($$insert into job_billed (job_id, billed_cents, as_of) values ('%s', 750000, '2026-11-28')
  on conflict (job_id) do update set billed_cents = excluded.billed_cents, as_of = excluded.as_of$$, :'j'), 'office updates it on job_id');
select is((select (billed_cents, as_of, updated_by)::text from job_billed where job_id = :'j'),
  '(750000,2026-11-28,00000000-0000-0000-0000-00000000000a)', 'the update keeps one row per job, by the office user');

-- 5. Never negative
select throws_ok(format($$update job_billed set billed_cents = -1 where job_id = '%s'$$, :'j'), '23514', null, 'billed to date is never negative');

-- 6-8. Supervisor: no rows, no writes
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000d","role":"authenticated"}';
select is((select count(*)::int from job_billed), 0, 'supervisor reads 0 rows');
select throws_ok(format($$insert into job_billed (job_id, billed_cents, as_of) values ('%s', 1, '2026-11-28')$$, :'j'), '42501', null, 'supervisor cannot insert');
select is_empty(format($$update job_billed set billed_cents = 1 where job_id = '%s' returning 1$$, :'j'), 'supervisor updates nothing');

-- 9-11. Tech: no rows, no writes
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select is((select count(*)::int from job_billed), 0, 'tech reads 0 rows');
select throws_ok(format($$insert into job_billed (job_id, billed_cents, as_of) values ('%s', 1, '2026-11-28')$$, :'j'), '42501', null, 'tech cannot insert');
select is_empty(format($$delete from job_billed where job_id = '%s' returning 1$$, :'j'), 'tech deletes nothing');

-- 12-14. Signed out: no access at all; the row is still there and unchanged
reset role;
select is(has_table_privilege('anon', 'public.job_billed', 'select'), false, 'anon cannot read job_billed');
select is(has_function_privilege('anon', 'private.touch_job_billed()', 'execute'), false, 'anon cannot execute touch_job_billed');
select is((select billed_cents from job_billed where job_id = :'j'), 750000::bigint, 'nobody but the office changed it');

select * from finish();
rollback;
