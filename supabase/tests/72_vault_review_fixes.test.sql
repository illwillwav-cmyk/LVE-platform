begin;
create extension if not exists pgtap with schema extensions;
select plan(36);

-- 20261201160000_vault_review_fixes.sql. O = office, T = tech. Made-up values; "ciphertext" here is just bytes.
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'o@example.test'),
  ('00000000-0000-0000-0000-00000000000b', 't@example.test');
insert into profiles (id, full_name, role) values
  ('00000000-0000-0000-0000-00000000000a', 'O', 'office'),
  ('00000000-0000-0000-0000-00000000000b', 'T', 'tech');
insert into customers (id, name) values ('00000000-0000-0000-0000-0000000000c1', 'Cust');
insert into properties (id, customer_id, street1, city) values ('00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-0000000000c1', '1 Main St', 'Phoenix');
insert into jobber_notes (id, jobber_id, kind, customer_id, body, created_at)
  values ('00000000-0000-0000-0000-0000000000b1', 'note:1', 'customer', '00000000-0000-0000-0000-0000000000c1', e'Park in back\nGate code 4321', now());
insert into webauthn_credentials (id, user_id, credential_id, public_key, device_name)
  values ('00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-00000000000b', 'made-up-credential-id-0001', '\x01', 'iPhone');

-- a little helper: one save as the server would make it
create function pg_temp.save(p_id uuid, p_actor uuid, p_changed boolean) returns uuid language sql as $$
  select vault_save_login(p_id, p_actor, '00000000-0000-0000-0000-0000000000f1', null, 'camera', 'NVR', 'admin', '', '\x01'::bytea,
    '\x000000000000000000000000'::bytea, null, null, '1', null, 'passkey', 'iPhone', '', '', null, p_changed)
$$;

set local role service_role;
-- review 1/2: the gate counts and writes under one lock; sequential here (the parallel case is e2e/vault.spec.ts)
select is((select count(*)::int from generate_series(1, 31) g
           where vault_gate('00000000-0000-0000-0000-00000000000b', 'reveal', array['reveal', 'copy'], 30, null, null, null, '', 'passkey', '', '')),
          30, 'the reveal gate lets 30 through in 10 minutes');
select is((select count(*)::int from credential_events where action = 'reveal'), 30, 'and wrote one row each, none for the refused one');
select is(vault_gate('00000000-0000-0000-0000-00000000000b', 'copy', array['reveal', 'copy'], 30, null, null, null, '', 'passkey', '', ''),
          false, 'a copy counts against the same limit');
select is((select count(*)::int from generate_series(1, 7) g
           where vault_gate('00000000-0000-0000-0000-00000000000b', 'password_attempt', array['password_attempt'], 5, null, null, null, '', 'password', '', '')),
          5, 'five password attempts, then refused, counted whether they were right or wrong');
select ok(vault_gate('00000000-0000-0000-0000-00000000000a', 'password_attempt', array['password_attempt'], 5, null, null, null, '', 'password', '', ''),
          'another person has their own count');

-- review 8: the log is append-only, even for the server and the owner
select lives_ok($$insert into credential_events (user_id, action) values ('00000000-0000-0000-0000-00000000000a', 'unlock')$$, 'the server can add to the log');
select throws_ok($$update credential_events set action = 'copy'$$, '42501', null, 'the server cannot change it');
select throws_ok($$delete from credential_events$$, '42501', null, 'nor delete from it');
select is(has_table_privilege('service_role', 'public.credential_events', 'update'), false, 'service role has no update grant');
select is(has_table_privilege('service_role', 'public.credential_events', 'delete'), false, 'nor delete');
reset role;
select throws_ok($$update credential_events set ip = 'x'$$, '42501', null, 'the trigger refuses the table owner too');
select throws_ok($$truncate credential_events$$, '42501', null, 'and a truncate');
select lives_ok($$delete from webauthn_credentials where id = '00000000-0000-0000-0000-0000000000e1'$$,
  'removing a device still works: old log rows keep its id and name');

-- review 4: only a new password counts as changed for a leaver; their own adds count as known; deleted logins stay listed
set local role service_role;
select pg_temp.save('00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-00000000000b', true);
select is((select action from credential_events where credential_id = '00000000-0000-0000-0000-0000000000d1'), 'create', 'T adds a login');
select pg_temp.save('00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-00000000000a', false);
select is((select action from credential_events where credential_id = '00000000-0000-0000-0000-0000000000d1' order by id desc limit 1),
          'update', 'an edit that kept the password is a plain update');
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select is((select changed_since from vault_revealed_by('00000000-0000-0000-0000-00000000000b') where credential_id = '00000000-0000-0000-0000-0000000000d1'),
          false, 'a login T added is on T''s leaver list, not changed by an edit that kept the password');
reset role;
set local role service_role;
-- in a later transaction moment: the new password comes after T's add
insert into credential_events (at, user_id, action, credential_id, property_id)
  values (now() + interval '1 second', '00000000-0000-0000-0000-00000000000a', 'update_secret', '00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000f1');
update site_credentials set deleted_at = now() where id = '00000000-0000-0000-0000-0000000000d1';
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select is((select changed_since from vault_revealed_by('00000000-0000-0000-0000-00000000000b') where credential_id = '00000000-0000-0000-0000-0000000000d1'),
          true, 'a new password from someone else counts as changed');
select is((select deleted from vault_revealed_by('00000000-0000-0000-0000-00000000000b') where credential_id = '00000000-0000-0000-0000-0000000000d1'),
          true, 'and a deleted login stays on the list, marked deleted');

-- review 7: filter and page
select is((select count(*)::int from vault_events(p_action => 'password_attempt')), 6, 'activity filtered by action');
select is((select count(*)::int from vault_events(p_user => '00000000-0000-0000-0000-00000000000a', p_action => 'password_attempt')), 1, 'and by person');
select is((select count(*)::int from vault_events(p_limit => 10)), 10, 'a page');
select is((select count(*)::int from vault_events(p_limit => 1000, p_before_id => (select min(id) from (select id from vault_events(p_limit => 10)) x))),
          (select count(*)::int - 10 from vault_events(p_limit => 1000)), 'the next page starts after it');

-- review 3: password unlocks are off by default for people with a device
select is((select vault_allow_password from company_settings), false, 'Allow LVE password is off by default');

-- the new tables are server-only
select throws_ok('select * from vault_note_strips', '42501', null, 'office cannot read the moved-line hashes');
select throws_ok('select * from vault_used_tokens', '42501', null, 'nor the used challenge ids');
select throws_ok($$select vault_gate('00000000-0000-0000-0000-00000000000a', 'reveal', array['reveal'], 999, null, null, null, '', null, '', '')$$,
  '42501', null, 'nor call the gate (it would let a browser write the log)');

-- review 5: a move out of a Jobber note keeps the moved lines' hashes for the import to strip again
reset role;
set local role service_role;
select lives_ok($$select vault_move_note('jobber', '00000000-0000-0000-0000-0000000000b1', e'Park in back\nGate code 4321', 'Park in back',
  repeat('a', 64), '\x01'::bytea, '\x000000000000000000000000'::bytea, '1', '00000000-0000-0000-0000-0000000000d2',
  '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000000f1', 'alarm', 'Gate code', '', '', '\x01'::bytea,
  '\x000000000000000000000000'::bytea, null, null, '1', null, 'password', '', '', '', array[repeat('b', 64)])$$, 'Move to vault from a Jobber note');
select is((select body from jobber_notes where id = '00000000-0000-0000-0000-0000000000b1'), 'Park in back', 'the line leaves the note');
select is((select array_agg(line_mac) from vault_note_strips where jobber_id = 'note:1'),
          array[repeat('b', 64)], 'and its hash is kept, by the Jobber note id, for the next import');
select ok((select bool_and(line_mac !~ '4321') from vault_note_strips), 'the hash table holds no plaintext');
select is((select count(*)::int from vault_note_strips where jobber_id = 'note:1'), 1, 'one per moved line');

-- re-review: a device added tells every other office user, as that person
select is(vault_notify_device_added('00000000-0000-0000-0000-00000000000b', 'iphone'),
          (select count(*)::int from profiles where role = 'office' and id <> '00000000-0000-0000-0000-00000000000b'), 'one notice per office user');
select is((select (actor_id, actor_name, detail, kind::text) from notifications where kind = 'vault_device_added' and recipient_id = '00000000-0000-0000-0000-00000000000a'),
          ('00000000-0000-0000-0000-00000000000b'::uuid, 'T'::text, 'iphone'::text, 'vault_device_added'::text), 'naming the person and the device');
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select is((select count(*)::int from notifications where kind = 'vault_device_added'), 1, 'the office sees it in the bell');
select throws_ok($$select vault_notify_device_added('00000000-0000-0000-0000-00000000000a', 'mac')$$, '42501', null,
  'a browser cannot send it');
select throws_ok($$insert into notifications (recipient_id, actor_id, kind, detail) values ('00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000a', 'vault_device_added', 'fake')$$,
  '42501', null, 'nor post the bell itself, even from the office');

select * from finish();
rollback;
