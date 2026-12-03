begin;
create extension if not exists pgtap with schema extensions;
select plan(46);

-- O = office, S = supervisor, T = tech. C1 has sites P1 (install job J1, complete, with camera D1) and P2; C2 has P3.
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'o@example.test'),
  ('00000000-0000-0000-0000-00000000000b', 't@example.test'),
  ('00000000-0000-0000-0000-00000000000d', 's@example.test');
insert into profiles (id, full_name, role) values
  ('00000000-0000-0000-0000-00000000000a', 'O', 'office'),
  ('00000000-0000-0000-0000-00000000000b', 'T', 'tech'),
  ('00000000-0000-0000-0000-00000000000d', 'S', 'supervisor');
insert into customers (id, name) values ('00000000-0000-0000-0000-0000000000c1', 'Cust'), ('00000000-0000-0000-0000-0000000000c2', 'Other');
insert into properties (id, customer_id, street1, city) values
  ('00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-0000000000c1', '1 Main St', 'Mesa'),
  ('00000000-0000-0000-0000-0000000000f2', '00000000-0000-0000-0000-0000000000c1', '2 Side St', 'Mesa'),
  ('00000000-0000-0000-0000-0000000000f3', '00000000-0000-0000-0000-0000000000c2', '3 Far St', 'Mesa');
insert into jobs (id, job_number, customer_id, property_id, title) values
  ('00000000-0000-0000-0000-000000001001', 97001, '00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000f1', 'J1 install'),
  ('00000000-0000-0000-0000-000000001002', 97002, '00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000f2', 'J2 install, active');
-- J1 is complete: skip the closeout guard, as postgres, for the fixture only
set local session_replication_role = replica;
update jobs set status = 'complete', warranty_start = current_date - 30 where id = '00000000-0000-0000-0000-000000001001';
set local session_replication_role = origin;
insert into devices (id, property_id, job_id, location, label, warranty_ends, installed_by) values
  ('00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-000000001001',
   'Lobby', 'CAM-01', current_date + 31, '00000000-0000-0000-0000-00000000000a'),
  ('00000000-0000-0000-0000-0000000000d3', '00000000-0000-0000-0000-0000000000f3', null, 'Gate', 'CAM-09', null, '00000000-0000-0000-0000-00000000000a');

set local role authenticated;

-- as O
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select ok((service_call_site('00000000-0000-0000-0000-0000000000f1') -> 'devices' -> 0 ->> 'install_job_id')::uuid = '00000000-0000-0000-0000-000000001001',
  'the site read gives the device and its install job');
select is(jsonb_array_length(service_call_site('00000000-0000-0000-0000-0000000000f1') -> 'install_jobs'), 1, 'and the site''s install job');
select create_service_call('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000f1', 'Camera 4 offline', 'Lobby dome, Sam called',
  '00000000-0000-0000-0000-0000000000d1', true, '00000000-0000-0000-0000-000000001001') as sc \gset
select results_eq(format($$select kind::text, service_billing, estimate_id is null, details, device_id, warranty_of_job_id, pm_id from jobs where id = %L$$, :'sc'),
  $$values ('service', 'warranty', true, 'Lobby dome, Sam called', '00000000-0000-0000-0000-0000000000d1'::uuid,
            '00000000-0000-0000-0000-000000001001'::uuid, '00000000-0000-0000-0000-00000000000a'::uuid)$$,
  'the office takes a warranty call about a device: a service job with no estimate');
select cmp_ok((select job_number from jobs where id = :'sc'), '>', 97002, 'it takes the next job number');
select create_service_call('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000f2', 'Gate reader dead', '', null, false,
  '00000000-0000-0000-0000-000000001001') as sc2 \gset
select results_eq(format($$select service_billing, warranty_of_job_id from jobs where id = %L$$, :'sc2'),
  $$values ('to_invoice', null::uuid)$$, 'an unticked call is To invoice and names no warranty job');
select throws_ok($$select create_service_call('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000f3', 'x')$$,
  '23514', 'that site is not this customer''s', 'a site of another customer is refused');
select throws_ok($$select create_service_call('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000f1', '  ')$$,
  '23514', 'say what the call is about', 'a blank call is refused');
select throws_ok($$select create_service_call(gen_random_uuid(), '00000000-0000-0000-0000-0000000000f1', 'x')$$,
  '23514', null, 'a customer that does not exist is refused');
select throws_ok($$select create_service_call('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000f1', 'x', '',
  '00000000-0000-0000-0000-0000000000d3')$$, '23514', 'that device is not at this site', 'a device at another site is refused');
select throws_ok($$select create_service_call('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000f2', 'x', '', null, true,
  '00000000-0000-0000-0000-000000001001')$$, '23514', 'that install job is not at this site', 'a warranty job at another site is refused');
select throws_ok(format($$update jobs set device_id = '00000000-0000-0000-0000-0000000000d3' where id = %L$$, :'sc'),
  '23503', null, 'the office cannot point a call at a device at another site');
select throws_ok(format($$update jobs set warranty_of_job_id = %L where id = %L$$, :'sc2', :'sc'),
  '23514', 'that install job is not at this site', 'a warranty job must be an install job');
select throws_ok($$update jobs set service_billing = 'to_invoice' where id = '00000000-0000-0000-0000-000000001002'$$,
  '23514', null, 'an install job has no billing word');
select throws_ok($$update jobs set device_id = '00000000-0000-0000-0000-0000000000d1' where id = '00000000-0000-0000-0000-000000001001'$$,
  '23514', null, 'an install job is never about a device');
select throws_ok(format($$update jobs set kind = 'install', service_billing = null, device_id = null, warranty_of_job_id = null where id = %L$$, :'sc'),
  'P0001', 'a job cannot change between install and service', 'a job never changes kind');
select throws_ok(format($$update jobs set service_billing = 'free' where id = %L$$, :'sc'), '23514', null, 'only the five billing words');
select lives_ok(format($$update jobs set service_billing = 'no_charge' where id = %L$$, :'sc2'), 'the office sets No charge');
select lives_ok(format($$update jobs set service_billing = 'to_invoice' where id = %L$$, :'sc2'), 'and back');

-- install jobs: the closeout guard is unchanged
select throws_ok($$update jobs set status = 'complete' where id = '00000000-0000-0000-0000-000000001002'$$,
  'P0001', 'set the warranty start first', 'an install job still needs its warranty start');
select throws_ok($$update jobs set status = 'complete', warranty_start = current_date where id = '00000000-0000-0000-0000-000000001002'$$,
  'P0001', 'finish the closeout checklist first', 'and its closeout checklist');
select create_job_from_site('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000f2', 'Add-on', '') as addon \gset
select is((select kind::text from jobs where id = :'addon'), 'install', 'a job made from a site is still an install job');

-- T on the call's visit
insert into job_schedules (id, job_id, starts_at, ends_at)
  values ('00000000-0000-0000-0000-000000005001', :'sc', now() + interval '1 hour', now() + interval '3 hours');
insert into job_schedule_assignees (schedule_id, job_id, user_id) values ('00000000-0000-0000-0000-000000005001', :'sc', '00000000-0000-0000-0000-00000000000b');

-- as T
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select results_eq(format($$select details, device_id from jobs where id = %L$$, :'sc'),
  $$values ('Lobby dome, Sam called', '00000000-0000-0000-0000-0000000000d1'::uuid)$$, 'the tech on the visit reads the call and its device');
select is((select count(*)::int from devices where id = '00000000-0000-0000-0000-0000000000d1'), 1, 'and the device itself');
select is((select count(*)::int from notifications where kind = 'call_assigned' and job_id = :'sc'), 1, 'the tech''s bell says Call assigned to you');
select is((select count(*)::int from job_budget(:'sc')), 0, 'job_budget gives a tech nothing');
select lives_ok(format($$insert into time_entries (job_id, user_id, started_at) values (%L, '00000000-0000-0000-0000-00000000000b', now())$$, :'sc'),
  'the tech checks in on the call');
select throws_ok($$select create_service_call('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000f1', 'x')$$,
  '42501', null, 'a tech cannot take a call');
select throws_ok($$select service_call_site('00000000-0000-0000-0000-0000000000f1')$$, '42501', null, 'nor read the site''s warranty dates');
select is((select count(*)::int from jobs where id = '00000000-0000-0000-0000-000000001001'), 0, 'and still cannot read the complete install job');

-- as S
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000d","role":"authenticated"}';
select is(jsonb_array_length(service_call_site('00000000-0000-0000-0000-0000000000f1') -> 'devices'), 1,
  'a supervisor reads the site''s devices for the dialog');
select create_service_call('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000f1', 'Door 2 not unlocking') as ss \gset
select results_eq(format($$select kind::text, service_billing, pm_id from jobs where id = %L$$, :'ss'),
  $$values ('service', 'to_invoice', null::uuid)$$, 'a supervisor takes a call');
select is((select count(*)::int from job_budget(:'ss')), 1, 'and opens it on the field job page (one row, no estimate)');
select throws_ok($$insert into jobs (job_number, title, customer_id, kind, service_billing) values (99999, 'x', '00000000-0000-0000-0000-0000000000c1', 'service', 'to_invoice')$$,
  '42501', null, 'jobs_insert stays office-only');
select is((select count(*)::int from (select 1 from jobs where id = :'ss') x), 1, 'the supervisor sees the active call');
update jobs set service_billing = 'no_charge' where id = :'ss';
select is((select service_billing from jobs where id = :'ss'), 'to_invoice', 'and cannot change it (the update matches no row)');

-- as O: complete the calls
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select lives_ok(format($$update jobs set status = 'complete' where id = %L$$, :'sc'), 'a service job completes with no warranty start and no checklist');
select results_eq(format($$select completed_by from jobs where id = %L$$, :'sc'), $$values ('00000000-0000-0000-0000-00000000000a'::uuid)$$, 'and is stamped');
select results_eq(format($$select kind::text, job_id, body from device_events where device_id = '00000000-0000-0000-0000-0000000000d1'$$),
  format($$values ('serviced', %L::uuid, 'Service call J-' || %s || ': Camera 4 offline')$$, :'sc', (select job_number from jobs where id = :'sc')),
  'completing the call writes Serviced into the device''s history');
select lives_ok(format($$update jobs set status = 'active' where id = %L$$, :'sc'), 'reopen');
select lives_ok(format($$update jobs set status = 'complete' where id = %L$$, :'sc'), 'complete again');
select is((select count(*)::int from device_events where device_id = '00000000-0000-0000-0000-0000000000d1'), 2, 'a second completion is a second Serviced');
select lives_ok(format($$update jobs set status = 'complete' where id = %L$$, :'sc2'), 'a call with no device completes');
select is((select count(*)::int from device_events), 2, 'and writes no history');

-- Two calls taken at once: a test trigger inserts a job with the call's number just before the call's own row,
-- as the other call would. A sequence counts the clashes (it is not rolled back with the failed insert).
reset role;
create sequence public.test_clashes;
create table public.test_clash_limit (n int);
insert into public.test_clash_limit values (1);
create function public.test_clash() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.kind = 'service' and nextval('public.test_clashes') <= (select n from public.test_clash_limit) then
    insert into public.jobs (job_number, title, customer_id) values (new.job_number, 'the other call', '00000000-0000-0000-0000-0000000000c2');
  end if;
  return new;
end $$;
create trigger test_clash before insert on public.jobs for each row execute function public.test_clash();
set local role authenticated;
select lives_ok($$select create_service_call('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000f1', 'Clash once')$$,
  'a number taken by another call at the same moment is retried once, by itself');
select is((select count(*)::int from jobs where title = 'Clash once'), 1, 'and the call is taken');
reset role;
select setval('public.test_clashes', 1, false);
update public.test_clash_limit set n = 99;
set local role authenticated;
select throws_ok($$select create_service_call('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000f1', 'Clash twice')$$,
  '23P01', 'Another call took that number just now. Try again.', 'a second clash says so in words');

select * from finish();
rollback;
