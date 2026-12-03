begin;
create extension if not exists pgtap with schema extensions;
select plan(36);

-- 20261201120000_credential_vault.sql: no signed-in browser reads or writes the vault tables, whatever its role; only
-- the server (service role) saves; the office reads activity through two definer functions that return no ciphertext.
-- O = office, T = tech. Values are made up; the "ciphertext" here is just bytes.
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'o@example.test'),
  ('00000000-0000-0000-0000-00000000000b', 't@example.test');
insert into profiles (id, full_name, role) values
  ('00000000-0000-0000-0000-00000000000a', 'O', 'office'),
  ('00000000-0000-0000-0000-00000000000b', 'T', 'tech');
insert into customers (id, name) values ('00000000-0000-0000-0000-0000000000c1', 'Cust');
insert into properties (id, customer_id, street1, city) values ('00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-0000000000c1', '1 Main St', 'Phoenix');
set local session_replication_role = replica;  -- the author stamp reads auth.uid(), empty here
insert into site_notes (id, property_id, author_id, body) values
  ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-00000000000a', e'Park in back\nGate code 0000');
set local session_replication_role = origin;
select '00000000-0000-0000-0000-0000000000f1' as prop, '00000000-0000-0000-0000-0000000000d1' as login,
       '00000000-0000-0000-0000-00000000000a' as o, '00000000-0000-0000-0000-00000000000b' as t \gset

-- the server saves (service role)
set local role service_role;
select lives_ok($$select vault_save_login('00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-00000000000a',
  '00000000-0000-0000-0000-0000000000f1', null, 'camera', 'NVR', 'admin', '10.0.0.5', '\x0102'::bytea, '\x000000000000000000000000'::bytea,
  null, null, '1', null, 'password', 'Mac', '', '')$$, 'the server saves a login');
select is((select action from credential_events order by id desc limit 1), 'create', 'and logs it as Added');
insert into credential_events (at, user_id, action, credential_id, property_id) values (now() - interval '1 minute', :'t', 'reveal', :'login', :'prop');
select lives_ok($$select vault_save_login('00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-00000000000a',
  '00000000-0000-0000-0000-0000000000f1', null, 'camera', 'NVR', 'admin', '10.0.0.5', '\x0304'::bytea, '\x000000000000000000000001'::bytea,
  null, null, '1', null, 'password', 'Mac', '', '')$$, 'a change');
select is((select count(*)::int from site_credential_versions), 1, 'keeps the old value');
select is((select secret_ciphertext from site_credential_versions), '\x0102'::bytea, 'the old ciphertext, as it was');
select is((select action from credential_events order by id desc limit 1), 'update_secret', 'logged as a new password');
select throws_ok($$select vault_save_login('00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-00000000000a',
  '00000000-0000-0000-0000-0000000000f2', null, 'camera', 'NVR', '', '', '\x01'::bytea, '\x000000000000000000000000'::bytea,
  null, null, '1', null, 'password', '', '', '')$$, '22023', null, 'a login cannot be moved to another site by a save');
select throws_ok($$select vault_save_login(gen_random_uuid(), '00000000-0000-0000-0000-00000000000a',
  '00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-0000000000e9', 'camera', 'X', '', '', '\x01'::bytea,
  '\x000000000000000000000000'::bytea, null, null, '1', null, 'password', '', '', '')$$, '23503', null, 'nor linked to a device that is not at its site');
select throws_ok($$select vault_move_note('site', '00000000-0000-0000-0000-0000000000a1', 'not the body', 'x', repeat('a', 64),
  '\x01'::bytea, '\x000000000000000000000000'::bytea, '1', gen_random_uuid(), '00000000-0000-0000-0000-00000000000a',
  '00000000-0000-0000-0000-0000000000f1', 'alarm', 'Gate code', '', '', '\x01'::bytea, '\x000000000000000000000000'::bytea,
  null, null, '1', null, 'password', '', '', '')$$, '40001', null, 'a move refuses a note that changed since the office looked');
select lives_ok($$select vault_move_note('site', '00000000-0000-0000-0000-0000000000a1', e'Park in back\nGate code 0000', 'Park in back',
  repeat('a', 64), '\x01'::bytea, '\x000000000000000000000000'::bytea, '1', '00000000-0000-0000-0000-0000000000d2',
  '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000000f1', 'alarm', 'Gate code', '', '', '\x01'::bytea,
  '\x000000000000000000000000'::bytea, null, null, '1', null, 'password', '', '', '')$$, 'Move to vault');
select is((select body from site_notes where id = '00000000-0000-0000-0000-0000000000a1'), 'Park in back', 'takes the moved line out of the note');
select is((select status from vault_note_reviews), 'moved', 'records the move with the original kept encrypted');
select is((select action from credential_events where credential_id = '00000000-0000-0000-0000-0000000000d2'), 'move_from_note', 'logged as Moved from a note');

-- no client reads or writes the tables, office or tech
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select throws_ok('select * from site_credentials', '42501', null, 'office cannot read logins');
select throws_ok('select * from site_credential_versions', '42501', null, 'nor old values');
select throws_ok('select * from credential_events', '42501', null, 'nor the raw log');
select throws_ok('select * from webauthn_credentials', '42501', null, 'nor passkeys');
select throws_ok('select * from vault_note_reviews', '42501', null, 'nor note reviews');
select throws_ok($$insert into credential_events (user_id, action) values ('00000000-0000-0000-0000-00000000000a', 'reveal')$$, '42501', null, 'nor write the log');
select throws_ok($$update site_credentials set name = 'x'$$, '42501', null, 'nor change a login');
select throws_ok($$delete from credential_events$$, '42501', null, 'nor delete from the log');
select throws_ok($$select vault_save_login(gen_random_uuid(), '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000000f1',
  null, 'camera', 'X', '', '', '\x01'::bytea, '\x000000000000000000000000'::bytea, null, null, '1', null, 'password', '', '', '')$$,
  '42501', null, 'nor call the server''s save');
select throws_ok($$select vault_move_note('site', gen_random_uuid(), '', '', '', null, null, null, gen_random_uuid(), gen_random_uuid(),
  gen_random_uuid(), '', '', '', '', null, null, null, null, '', null, '', '', '', '')$$, '42501', null, 'nor the server''s move');

-- the office reads activity through the definer, with names and no secret
select is((select count(*)::int from vault_events()), 4, 'office reads every event');
select is((select array_agg(action order by action) from vault_events()), array['create', 'move_from_note', 'reveal', 'update_secret'], 'with each action');
select ok((select bool_and(user_name = 'O' or user_name = 'T') from vault_events()), 'and who');
select is((select count(*)::int from vault_events(p_user => '00000000-0000-0000-0000-00000000000b')), 1, 'filtered by person');
select is((select changed_since from vault_revealed_by('00000000-0000-0000-0000-00000000000b')), true,
  'a login the leaver revealed and the office changed since counts as changed');
select is((select count(*)::int from vault_revealed_by('00000000-0000-0000-0000-00000000000a')), 2,
  'the office knows the two it set: the new password it saved and the code it moved in');
select ok(pg_get_function_result('public.vault_events(uuid,uuid,int,text,bigint)'::regprocedure) !~ 'bytea', 'vault_events returns no ciphertext column');
select ok(pg_get_function_result('public.vault_revealed_by(uuid)'::regprocedure) !~ 'bytea', 'nor does vault_revealed_by');

set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select throws_ok('select * from site_credentials', '42501', null, 'a tech cannot read logins');
select throws_ok('select * from vault_events()', '42501', null, 'nor the activity log');
select throws_ok($$select * from vault_revealed_by('00000000-0000-0000-0000-00000000000b')$$, '42501', null, 'nor the leaver list');

reset role;
set local role anon;
select throws_ok('select * from vault_events()', '42501', null, 'a signed-out visitor cannot call the activity log');
reset role;
select is((select count(*)::int from pg_policies where schemaname = 'public'
  and tablename in ('site_credentials','site_credential_versions','credential_events','webauthn_credentials','vault_note_reviews')), 0,
  'no client policy on any vault table');

select * from finish();
rollback;
