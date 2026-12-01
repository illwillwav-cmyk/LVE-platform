begin;
create extension if not exists pgtap with schema extensions;
select plan(14);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'o@example.test'),
  ('00000000-0000-0000-0000-00000000000b', 't@example.test');
insert into profiles (id, full_name, role) values
  ('00000000-0000-0000-0000-00000000000a', 'O', 'office'),
  ('00000000-0000-0000-0000-00000000000b', 'T', 'tech');
update jobber_connection set access_token = 'secret-a', refresh_token = 'secret-r';

-- as O
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select throws_ok('select * from jobber_connection', '42501', null, 'office cannot read the tokens');
select throws_ok($$update jobber_connection set needs_reauth = true$$, '42501', null, 'office cannot write the connection');
select throws_ok('select claim_jobber_refresh()', '42501', null, 'office cannot take the refresh lease');

-- as T
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select throws_ok('select * from jobber_connection', '42501', null, 'tech cannot read the tokens');
select throws_ok('select claim_jobber_refresh()', '42501', null, 'tech cannot take the refresh lease');

-- as anon
reset role;
set local role anon;
select throws_ok('select * from jobber_connection', '42501', null, 'anon cannot read the tokens');
select throws_ok('select claim_jobber_refresh()', '42501', null, 'anon cannot take the refresh lease');

-- as postgres
reset role;
select is((select count(*)::int from jobber_connection), 1, 'the single connection row exists');
select throws_ok('insert into jobber_connection default values', '23505', null, 'there is only ever one row');
select is_empty($$select policyname from pg_policies where schemaname = 'public' and tablename = 'jobber_connection'$$,
                'no policies: nobody but service_role reaches it');
select ok(has_table_privilege('service_role', 'public.jobber_connection', 'select, insert, update'), 'service_role can read and write it');

-- the refresh lease, through the same function supabaseTokenStore.claimRefresh calls
set local role service_role;
select is(claim_jobber_refresh(), true, 'service_role takes the free lease');
select is(claim_jobber_refresh(), false, 'a second claim inside 30 s is refused');
reset role;
update jobber_connection set refresh_started_at = now() - interval '31 seconds';
set local role service_role;
select is(claim_jobber_refresh(), true, 'a lease older than 30 s can be taken over');

select * from finish();
rollback;
