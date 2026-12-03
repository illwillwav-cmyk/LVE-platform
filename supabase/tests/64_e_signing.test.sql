begin;
create extension if not exists pgtap with schema extensions;
select plan(38);

-- fixtures, as postgres: O and O2 = office, T = tech, S = supervisor
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'o@example.test'),
  ('00000000-0000-0000-0000-0000000000a2', 'o2@example.test'),
  ('00000000-0000-0000-0000-00000000000b', 't@example.test'),
  ('00000000-0000-0000-0000-00000000000d', 's@example.test');
insert into profiles (id, full_name, role) values
  ('00000000-0000-0000-0000-00000000000a', 'O', 'office'),
  ('00000000-0000-0000-0000-0000000000a2', 'O2', 'office'),
  ('00000000-0000-0000-0000-00000000000b', 'T', 'tech'),
  ('00000000-0000-0000-0000-00000000000d', 'S', 'supervisor');
insert into customers (id, name) values ('00000000-0000-0000-0000-0000000000c1', 'Cust');
select repeat('a', 43) as tok, repeat('b', 43) as tok2, repeat('c', 43) as tok3 \gset

-- as O: E1 (base + one alternate), E2 (to be revised) and E3 (to be declined), each sent
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select create_estimate('S1', '00000000-0000-0000-0000-0000000000c1');
select create_estimate('S2', '00000000-0000-0000-0000-0000000000c1');
select create_estimate('S3', '00000000-0000-0000-0000-0000000000c1');
select id as e1, current_version_id as v1 from estimates where title = 'S1' \gset
select id as e2, current_version_id as v2 from estimates where title = 'S2' \gset
select id as e3, current_version_id as v3 from estimates where title = 'S3' \gset
select id as base1 from estimate_sections where version_id = :'v1' \gset
insert into estimate_sections (version_id, name, sort_order, is_alternate) values (:'v1', 'Option A', 2, true), (:'v2', 'Option B', 2, true);
select id as alt1 from estimate_sections where version_id = :'v1' and is_alternate \gset
select id as alt2 from estimate_sections where version_id = :'v2' and is_alternate \gset
insert into proposals (version_id) values (:'v1'), (:'v2'), (:'v3');
select publish_proposal(:'v1', :'tok', jsonb_build_object('number', 'E-1 v1', 'alternates', jsonb_build_array(jsonb_build_object('id', :'alt1'))));
select publish_proposal(:'v2', :'tok2', jsonb_build_object('number', 'E-2 v1', 'alternates', jsonb_build_array(jsonb_build_object('id', :'alt2'))));
select publish_proposal(:'v3', :'tok3', '{"number": "E-3 v1", "alternates": []}');
select revise_estimate(:'e2');
reset role;
update estimates set status = 'declined' where id = :'e3';
select id as p1 from proposals where version_id = :'v1' \gset
select id as p2 from proposals where version_id = :'v2' \gset
-- the drawn signature, stored under E1's proposal, and one stored under E2's
insert into storage.objects (bucket_id, name) values ('proposal-signatures', :'p1' || '/sig.png'), ('proposal-signatures', :'p2' || '/sig.png');
select :'p1' || '/sig.png' as path1, :'p2' || '/sig.png' as path2 \gset
-- the signed copy, rendered and stored by the route before it signs, and one stored under E2's proposal
insert into storage.objects (bucket_id, name) values ('proposal-signatures', :'p1' || '/signed.pdf'), ('proposal-signatures', :'p2' || '/signed.pdf');
select :'p1' || '/signed.pdf' as pdf1, :'p2' || '/signed.pdf' as pdf2,
  encode(sha256(convert_to(snapshot::text, 'UTF8')), 'hex') as sha1 from proposals where version_id = :'v1' \gset
-- E1's estimator is the supervisor: only office users are told
update estimates set estimator_id = '00000000-0000-0000-0000-00000000000d' where id = :'e1';

-- nobody but the service role can call it
set local role anon;
select throws_ok(format($$select sign_proposal(%L, 'Ann', '', '', '{}', true, null, '', '', now(), '', '')$$, :'tok'), '42501', null, 'anon cannot call sign_proposal');
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select throws_ok(format($$select sign_proposal(%L, 'Ann', '', '', '{}', true, null, '', '', now(), '', '')$$, :'tok'), '42501', null, 'nor the office');

set local role service_role;
set local request.jwt.claims = '{"role":"service_role"}';   -- the secret key: no user
select throws_ok($$select sign_proposal('nope-nope-nope-nope-nope-nope-nope-nope-nope', 'Ann', '', '', '{}', true, null, '', '', now(), '', '')$$, 'P0001', 'proposal not found', 'wrong token');
select throws_ok($$select sign_proposal(null, 'Ann', '', '', '{}', true, null, '', '', now(), '', '')$$, 'P0001', 'proposal not found', 'no token');
select throws_ok(format($$select sign_proposal(%L, 'Ann', '', '', '{}', true, null, '', '', now(), '', '')$$, :'tok2'), 'P0001', 'proposal was revised', 'a revised (old version) proposal');
select throws_ok(format($$select sign_proposal(%L, 'Ann', '', '', '{}', true, null, '', '', now(), '', '')$$, :'tok3'), 'P0001', 'proposal is not open', 'a declined proposal');
select throws_ok(format($$select sign_proposal(%L, '  ', '', '', '{}', true, null, '', '', now(), '', '')$$, :'tok'), 'P0001', 'name is required');
select throws_ok(format($$select sign_proposal(%L, %L, '', '', '{}', true, null, '', '', now(), '', '')$$, :'tok', repeat('n', 201)), 'P0001', 'too long', 'name over 200');
select throws_ok(format($$select sign_proposal(%L, 'Ann', %L, '', '{}', true, null, '', '', now(), '', '')$$, :'tok', repeat('t', 201)), 'P0001', 'too long', 'title over 200');
select throws_ok(format($$select sign_proposal(%L, 'Ann', '', %L, '{}', true, null, '', '', now(), '', '')$$, :'tok', repeat('c', 201)), 'P0001', 'too long', 'company over 200');
select throws_ok(format($$select sign_proposal(%L, 'Ann', '', '', %L, true, null, '', '', now(), '', '')$$, :'tok', array[:'alt2']::uuid[]), 'P0001',
  'not an alternate of this proposal', 'an alternate of another version');
select throws_ok(format($$select sign_proposal(%L, 'Ann', '', '', %L, true, null, '', '', now(), '', '')$$, :'tok', array[:'base1']::uuid[]), 'P0001',
  'not an alternate of this proposal', 'a base section');
select throws_ok(format($$select sign_proposal(%L, 'Ann', '', '', '{}', false, null, '', '', now(), '', '')$$, :'tok'), 'P0001', 'signature is required', 'drawn with no image');
select throws_ok(format($$select sign_proposal(%L, 'Ann', '', '', '{}', true, %L, '', '', now(), '', '')$$, :'tok', :'path1'), 'P0001', 'signature is required', 'typed and an image');
select throws_ok(format($$select sign_proposal(%L, 'Ann', '', '', '{}', false, %L, '', '', now(), '', '')$$, :'tok', :'p1' || '/missing.png'), 'P0001', 'signature is required', 'an image that is not stored');
select throws_ok(format($$select sign_proposal(%L, 'Ann', '', '', '{}', false, %L, '', '', now(), '', '')$$, :'tok', :'path2'), 'P0001', 'signature is required', 'another proposal''s image');
select throws_ok(format($$select sign_proposal(%L, 'Ann', '', '', '{}', true, null, '', '', now(), %L, null)$$, :'tok', :'sha1'), 'P0001',
  'the signed copy is not stored', 'no signed copy');
select throws_ok(format($$select sign_proposal(%L, 'Ann', '', '', '{}', true, null, '', '', now(), %L, %L)$$, :'tok', :'sha1', :'p1' || '/missing.pdf'), 'P0001',
  'the signed copy is not stored', 'a signed copy that is not stored');
select throws_ok(format($$select sign_proposal(%L, 'Ann', '', '', '{}', true, null, '', '', now(), %L, %L)$$, :'tok', :'sha1', :'pdf2'), 'P0001',
  'the signed copy is not stored', 'another proposal''s signed copy');
select throws_ok(format($$select sign_proposal(%L, 'Ann', '', '', '{}', false, %L, '', '', now(), %L, %L)$$, :'tok', :'path1', :'sha1', :'path1'), 'P0001',
  'the signed copy is not stored', 'the signature image as the signed copy');
select throws_ok(format($$select sign_proposal(%L, 'Ann', '', '', '{}', true, null, '', '', now(), %L, %L)$$, :'tok', repeat('0', 64), :'pdf1'), 'P0001',
  'the signed copy does not match the proposal', 'a signed copy of something else (hash)');
select throws_ok(format($$select sign_proposal(%L, 'Ann', '', '', '{}', true, null, '', '', now() - interval '10 minutes', %L, %L)$$, :'tok', :'sha1', :'pdf1'), 'P0001',
  'the signed copy does not match the proposal', 'a signed copy with a stale time');
select is((select count(*)::int from proposal_signatures), 0, 'every refusal wrote nothing');

select lives_ok(format($$select sign_proposal(%L, ' Ann Signer ', 'PM', 'Cust Co', %L, false, %L, '203.0.113.9', 'TestBrowser/1', now(), %L, %L)$$,
  :'tok', array[:'alt1', :'alt1']::uuid[], :'path1', :'sha1', :'pdf1'), 'signs with a drawn signature and one alternate');
select results_eq($$select proposal_number, signer_name, signer_title, signer_company, typed, accepted_alternate_ids, ip, user_agent, signed_pdf_path, signed_at = now() from proposal_signatures$$,
  format($$values ('E-1 v1', 'Ann Signer', 'PM', 'Cust Co', false, %L::uuid[], '203.0.113.9', 'TestBrowser/1', %L, true)$$, array[:'alt1']::uuid[], :'pdf1'),
  'the record: trimmed name, alternates once, IP, device, time and signed copy as given by the route');
select is((select snapshot_sha256 from proposal_signatures),
  (select encode(sha256(convert_to(snapshot::text, 'UTF8')), 'hex') from proposals where version_id = :'v1'), 'the hash is of the stored snapshot');
select throws_ok(format($$select sign_proposal(%L, 'Bob', '', '', '{}', true, null, '', '', now(), '', '')$$, :'tok'), 'P0001', 'proposal is already signed', 'cannot sign twice');
reset role;
select is((select status::text from estimates where id = :'e1'), 'sent', 'signing does not accept the quote');
select results_eq($$select recipient_id::text, actor_id is null from notifications where kind = 'proposal_signed' order by 1$$,
  $$values ('00000000-0000-0000-0000-00000000000a', true), ('00000000-0000-0000-0000-0000000000a2', true)$$, 'each office user is told, with no actor');

-- anon reads nothing
set local role anon;
select throws_ok('select * from proposal_signatures', '42501', null, 'anon cannot read signatures');

-- the office reads it and its notice, and can change nothing
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select is((select count(*)::int from proposal_signatures), 1, 'office reads the signature');
select is(unread_notification_count(), 1, 'and counts the notice with no actor as unread');
select throws_ok($$update proposal_signatures set signer_name = 'X'$$, '42501', null, 'office cannot edit a signature');
select throws_ok($$delete from proposal_signatures$$, '42501', null, 'or delete it');
update proposals set snapshot = '{}' where version_id = :'v1';
select isnt((select snapshot from proposals where version_id = :'v1'), '{}'::jsonb, 'the signed snapshot stays locked');

-- crew read nothing
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select is((select count(*)::int from proposal_signatures), 0, 'a tech reads no signature');
select is((select count(*)::int from notifications where kind = 'proposal_signed'), 0, 'nor its notice');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000d","role":"authenticated"}';
select is((select count(*)::int from proposal_signatures), 0, 'a supervisor reads no signature');

reset role;
select * from finish();
rollback;
