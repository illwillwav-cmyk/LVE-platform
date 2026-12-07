-- 20261206130000_visit_crew_names.sql: visit_crew gives a tech the first names and initials of the OTHER crew on their
-- own visits, and nothing for a visit they are not on, a cancelled visit or a cancelled job.
-- T = Ana Ruiz (the caller), U = Devon Tran, V = Luis Martinez Lopez, W = another tech, O = office.
begin;
create extension if not exists pgtap with schema extensions;
select plan(9);

\set o '00000000-0000-0000-0000-00000000000a'
\set t '00000000-0000-0000-0000-00000000000b'
\set u '00000000-0000-0000-0000-00000000000c'
\set v '00000000-0000-0000-0000-00000000000d'
\set w '00000000-0000-0000-0000-00000000000e'
\set c1 '00000000-0000-0000-0000-0000000000c1'
\set p1 '00000000-0000-0000-0000-0000000000f1'
\set j1 '00000000-0000-0000-0000-000000001001'
\set j2 '00000000-0000-0000-0000-000000001002'
\set s1 '00000000-0000-0000-0000-000000005001'
\set s2 '00000000-0000-0000-0000-000000005002'
\set s3 '00000000-0000-0000-0000-000000005003'
\set s4 '00000000-0000-0000-0000-000000005004'

insert into auth.users (id, email) values (:'o', 'o@example.test'), (:'t', 't@example.test'), (:'u', 'u@example.test'),
  (:'v', 'v@example.test'), (:'w', 'w@example.test');
insert into profiles (id, full_name, role) values (:'o', 'Olive Office', 'office'), (:'t', 'Ana Ruiz', 'tech'),
  (:'u', 'Devon Tran', 'tech'), (:'v', '  Luis Martinez Lopez ', 'tech'), (:'w', 'Wes', 'tech');
insert into customers (id, name) values (:'c1', 'Cust');
insert into properties (id, customer_id, street1, city) values (:'p1', :'c1', '1 Main St', 'Mesa');
insert into jobs (id, job_number, customer_id, property_id, title) values
  (:'j1', 97001, :'c1', :'p1', 'Gate'), (:'j2', 97002, :'c1', :'p1', 'Gone');
update jobs set status = 'cancelled' where id = :'j2';
insert into job_schedules (id, job_id, starts_at, ends_at, status) values
  (:'s1', :'j1', now(), now() + interval '8 hours', 'scheduled'),
  (:'s2', :'j1', now() + interval '1 day', now() + interval '25 hours', 'scheduled'),
  (:'s3', :'j1', now() + interval '2 days', now() + interval '49 hours', 'cancelled'),
  (:'s4', :'j2', now(), now() + interval '8 hours', 'scheduled');
insert into job_schedule_assignees (schedule_id, job_id, user_id) values
  (:'s1', :'j1', :'t'), (:'s1', :'j1', :'u'), (:'s1', :'j1', :'v'),
  (:'s2', :'j1', :'u'), (:'s2', :'j1', :'w'),
  (:'s3', :'j1', :'t'), (:'s3', :'j1', :'u'),
  (:'s4', :'j2', :'t'), (:'s4', :'j2', :'u');

select has_function('public', 'visit_crew', array['uuid[]'], 'visit_crew exists');
select is((select prosecdef from pg_proc where oid = 'public.visit_crew(uuid[])'::regprocedure), true, 'visit_crew is security definer');

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select results_eq(
  format($$select schedule_id, first_name, initials from visit_crew(array[%L]::uuid[])$$, :'s1'),
  format($$values (%L::uuid, 'Devon', 'DT'), (%L::uuid, 'Luis', 'LL')$$, :'s1', :'s1'),
  'on my own visit: the others, first name and initials only, never me');
select is((select count(*)::int from visit_crew(array[:'s2']::uuid[])), 0, 'nothing for a visit I am not on');
select is((select count(*)::int from visit_crew(array[:'s3']::uuid[])), 0, 'nothing for a cancelled visit');
select is((select count(*)::int from visit_crew(array[:'s4']::uuid[])), 0, 'nothing for a cancelled job');
select is((select count(*)::int from visit_crew(array[:'s1', :'s2', :'s3', :'s4']::uuid[])), 2, 'several ids: only my live visits answer');

set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000e","role":"authenticated"}';
select is((select count(*)::int from visit_crew(array[:'s1']::uuid[])), 0, 'another tech gets nothing for a visit they are not on');

reset role;
set local role anon;
set local request.jwt.claims = '{}';
select throws_ok(format($$select * from visit_crew(array[%L]::uuid[])$$, :'s1'), '42501', null, 'anon cannot call it');

select * from finish();
rollback;
