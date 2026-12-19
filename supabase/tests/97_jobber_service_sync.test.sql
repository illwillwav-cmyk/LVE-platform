begin;
create extension if not exists pgtap with schema extensions;
select plan(6);

insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000b1', 't97@example.test');
insert into profiles (id, full_name, role) values ('00000000-0000-0000-0000-0000000000b1', 'T97', 'tech');

-- the scheduled Jobber sync runs with the secret key (service_role) and no signed-in person
set local role service_role;
set local request.jwt.claims = '{"role":"service_role"}';
-- an empty list gets past the office check and stops at the function's own empty-sync guard
select throws_ok($$select apply_customer_sync('[]'::jsonb, '[]'::jsonb)$$, 'empty customer sync', 'the scheduled sync may save customers');
select lives_ok($$select import_jobber_jobs('[]'::jsonb, '[]'::jsonb)$$, 'the scheduled sync may save jobs');
select lives_ok($$select import_jobber_job_details('{}'::text[], '[]'::jsonb, '[]'::jsonb, '[]'::jsonb, '[]'::jsonb, '[]'::jsonb)$$,
  'the scheduled sync may save job details');

-- a signed-in tech is still refused
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000b1","role":"authenticated"}';
select throws_ok($$select apply_customer_sync('[]'::jsonb, '[]'::jsonb)$$, '42501', 'office only', 'a tech cannot save customers');
select throws_ok($$select import_jobber_jobs('[]'::jsonb, '[]'::jsonb)$$, '42501', 'office only', 'a tech cannot save jobs');
select throws_ok($$select import_jobber_job_details('{}'::text[], '[]'::jsonb, '[]'::jsonb, '[]'::jsonb, '[]'::jsonb, '[]'::jsonb)$$,
  '42501', null, 'a tech cannot save job details');

select * from finish();
rollback;
