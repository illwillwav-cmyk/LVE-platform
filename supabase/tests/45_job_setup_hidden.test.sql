begin;
create extension if not exists pgtap with schema extensions;
select plan(8);

-- O = office, S = supervisor, T = tech on J1's task.
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'o@example.test'),
  ('00000000-0000-0000-0000-00000000000c', 's@example.test'),
  ('00000000-0000-0000-0000-00000000000b', 't@example.test');
insert into profiles (id, full_name, role) values
  ('00000000-0000-0000-0000-00000000000a', 'O', 'office'),
  ('00000000-0000-0000-0000-00000000000c', 'S', 'supervisor'),
  ('00000000-0000-0000-0000-00000000000b', 'T', 'tech');
insert into customers (id, name) values ('00000000-0000-0000-0000-0000000000c1', 'Cust');

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select create_estimate('Setup test', '00000000-0000-0000-0000-0000000000c1');
select accept_estimate_to_job(e.id, '{}', 1000, format('[{"section_id":"%s","material_cost_cents":0,"labour_cost_cents":0,"labour_hours":8,"overhead_cents":0,"material_sell_cents":0,"labour_sell_cents":0,"sell_cents":1000}]', s.id)::jsonb, '[]')
  from estimates e join estimate_sections s on s.version_id = e.current_version_id where e.title = 'Setup test';
select j.id as j1, t.id as task1 from jobs j join tasks t on t.job_id = j.id join estimates e on e.id = j.estimate_id where e.title = 'Setup test' \gset
insert into task_assignees (task_id, job_id, user_id) values (:'task1', :'j1', '00000000-0000-0000-0000-00000000000b');

-- 1. Newly accepted job defaults to '{}'
select is((select setup_hidden from jobs where id = :'j1'), '{}'::text[], 'a job accepted after the migration starts with setup_hidden = {}');

-- 2. Office sets '{prints}'
with u as (update jobs set setup_hidden = '{prints}' where id = :'j1' returning setup_hidden)
select is((select count(*)::int from u), 1, 'office updates 1 row when setting setup_hidden');
select is((select setup_hidden from jobs where id = :'j1'), '{prints}'::text[], 'office reads back {prints}');

-- 3. Invalid key is refused by CHECK constraint
select throws_ok(
  format($$update jobs set setup_hidden = '{bogus}' where id = %L$$, :'j1'),
  '23514',
  null,
  'a bogus setup_hidden key is refused'
);

-- 4. Supervisor cannot update setup_hidden
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000c","role":"authenticated"}';
with u as (update jobs set setup_hidden = '{all}' where id = :'j1' returning id)
select is((select count(*)::int from u), 0, 'supervisor updates 0 rows on setup_hidden');

-- 5. Tech cannot update setup_hidden, and still reads J1
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
with u as (update jobs set setup_hidden = '{all}' where id = :'j1' returning id)
select is((select count(*)::int from u), 0, 'tech updates 0 rows on setup_hidden');
select is((select count(*)::int from jobs where id = :'j1'), 1, 'tech can still read J1');

-- Verify value is still '{prints}'
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select is((select setup_hidden from jobs where id = :'j1'), '{prints}'::text[], 'setup_hidden stayed {prints} after supervisor and tech attempts');

select * from finish();
rollback;
