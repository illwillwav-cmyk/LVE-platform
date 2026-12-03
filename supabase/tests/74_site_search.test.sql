begin;
create extension if not exists pgtap with schema extensions;
select plan(20);

-- O = office; T on J1 at P1; T2 on J2 at P2 (same customer). P1 has a note, a Jobber job note, a camera,
-- a crew PDF and an office PDF; the customer has a Jobber customer note.
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'o@example.test'),
  ('00000000-0000-0000-0000-00000000000b', 't@example.test'),
  ('00000000-0000-0000-0000-00000000000c', 't2@example.test');
insert into profiles (id, full_name, role) values
  ('00000000-0000-0000-0000-00000000000a', 'O', 'office'),
  ('00000000-0000-0000-0000-00000000000b', 'T', 'tech'),
  ('00000000-0000-0000-0000-00000000000c', 'T2', 'tech');
insert into customers (id, name) values ('00000000-0000-0000-0000-0000000000c1', 'Cust');
insert into properties (id, customer_id, street1, city) values
  ('00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-0000000000c1', '1 Main St', 'Mesa'),
  ('00000000-0000-0000-0000-0000000000f2', '00000000-0000-0000-0000-0000000000c1', '2 Side St', 'Mesa');
insert into jobs (id, job_number, customer_id, property_id, title) values
  ('00000000-0000-0000-0000-000000001001', 97401, '00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000f1', 'J1'),
  ('00000000-0000-0000-0000-000000001002', 97402, '00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000f2', 'J2');
insert into tasks (id, job_id, title) values
  ('00000000-0000-0000-0000-000000002001', '00000000-0000-0000-0000-000000001001', 'General'),
  ('00000000-0000-0000-0000-000000002002', '00000000-0000-0000-0000-000000001002', 'General');
insert into task_assignees (task_id, job_id, user_id) values
  ('00000000-0000-0000-0000-000000002001', '00000000-0000-0000-0000-000000001001', '00000000-0000-0000-0000-00000000000b'),
  ('00000000-0000-0000-0000-000000002002', '00000000-0000-0000-0000-000000001002', '00000000-0000-0000-0000-00000000000c');
insert into jobber_jobs (jobber_id, job_number, customer_id, property_id, title)
  values ('JJ1', 5501, '00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000f1', 'Old job');
insert into jobber_notes (jobber_id, kind, customer_id, property_id, jobber_job_id, job_number, body, created_at) values
  ('JN1', 'job', '00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000f1', 'JJ1', 5501, 'Ladder is in the pumphouse', now()),
  ('JN2', 'customer', '00000000-0000-0000-0000-0000000000c1', null, null, null, 'Ask for Rosa about the pumphouse key', now());
-- the stamp triggers take the author from the claims
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
insert into site_notes (id, property_id, author_id, body) values
  ('00000000-0000-0000-0000-000000006001', '00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-00000000000a', 'Gate code is 4471, the IDF is behind the kitchen'),
  ('00000000-0000-0000-0000-000000006002', '00000000-0000-0000-0000-0000000000f2', '00000000-0000-0000-0000-00000000000a', 'Other site IDF in the attic');
insert into devices (id, property_id, device_type, label, location, ip, serial, mac, installed_by) values
  ('00000000-0000-0000-0000-000000005001', '00000000-0000-0000-0000-0000000000f1', 'camera', 'CAM-01', 'Lobby', '10.20.0.31', 'ACCC8E0001', '00:40:8c:00:00:01', '00000000-0000-0000-0000-00000000000a');
insert into storage.objects (bucket_id, name) values ('job-files', 'sites/f1/7001/rack.pdf'), ('job-files', 'sites/f1/7002/contract.pdf');
insert into site_files (id, property_id, kind, file_name, storage_path) values
  ('00000000-0000-0000-0000-000000007001', '00000000-0000-0000-0000-0000000000f1', 'crew', 'rack.pdf', 'sites/f1/7001/rack.pdf'),
  ('00000000-0000-0000-0000-000000007002', '00000000-0000-0000-0000-0000000000f1', 'office', 'contract.pdf', 'sites/f1/7002/contract.pdf');
insert into site_file_texts (file_id, body) values
  ('00000000-0000-0000-0000-000000007001', 'The IDF key hangs in the zebracorn lockbox'),
  ('00000000-0000-0000-0000-000000007002', 'Zebracorn contract terms');

-- shape and grants
select has_table('public', 'site_file_texts', 'site_file_texts exists');
select is((select relrowsecurity from pg_class where oid = 'public.site_file_texts'::regclass), true, 'RLS is on');
select is_empty($$select privilege_type from information_schema.role_table_grants where table_schema = 'public'
  and table_name = 'site_file_texts' and grantee = 'authenticated' and privilege_type <> 'SELECT'$$, 'signed-in people only read file text');
select is((select prosecdef from pg_proc where oid = 'public.search_site(uuid, uuid, text)'::regprocedure), false, 'search_site runs as the caller');
select is(has_function_privilege('anon', 'public.search_site(uuid, uuid, text)', 'execute'), false, 'anon cannot search');

-- as T, on J1 at P1
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select results_eq($$select file_id from site_file_texts$$, $$values ('00000000-0000-0000-0000-000000007001'::uuid)$$,
  'a tech reads the text of their site''s crew file, never the office file''s');
select throws_ok($$insert into site_file_texts (file_id, body) values ('00000000-0000-0000-0000-000000007002', 'x')$$, '42501', null, 'a tech cannot write file text');
select results_eq($$select kind, id from search_site('00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-0000000000c1', 'IDF') order by kind$$,
  $$values ('file', '00000000-0000-0000-0000-000000007001'::uuid), ('note', '00000000-0000-0000-0000-000000006001'::uuid)$$,
  'IDF finds the site note and the crew PDF by a word inside it, not the other site''s note');
select results_eq($$select kind from search_site('00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-0000000000c1', 'zebracorn')$$,
  $$values ('file')$$, 'the office file stays hidden from a tech');
select results_eq($$select kind, id from search_site('00000000-0000-0000-0000-0000000000f1', null, '10.20.0.31')$$,
  $$values ('device', '00000000-0000-0000-0000-000000005001'::uuid)$$, 'a device is found by its IP');
select is((select count(*)::int from search_site('00000000-0000-0000-0000-0000000000f1', null, '10.20.0')), 1, 'and by part of it');
select is((select count(*)::int from search_site('00000000-0000-0000-0000-0000000000f1', null, 'accc8e0001')), 1, 'and by its serial, any case');
select is((select count(*)::int from search_site('00000000-0000-0000-0000-0000000000f1', null, '00:40:8C:00:00:01')), 1, 'and by its MAC');
select is((select count(*)::int from search_site('00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-0000000000c1', 'pumphouse')), 2,
  'Jobber job and customer notes come back under their own rule');
select is((select count(*)::int from search_site('00000000-0000-0000-0000-0000000000f1', null, 'I')), 0, 'a one-letter search finds nothing');
select is((select count(*)::int from search_site('00000000-0000-0000-0000-0000000000f1', null, '100%_')), 0, 'LIKE wildcards are only characters');
select is((select count(*)::int from search_site('00000000-0000-0000-0000-0000000000f1', null, 'snippet') where storage_path is not null and kind <> 'file'), 0, 'only files carry a path');

-- as T2, on J2 at P2: nothing at P1
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000c","role":"authenticated"}';
select is((select count(*)::int from search_site('00000000-0000-0000-0000-0000000000f1', null, 'IDF')), 0, 'a tech on another site finds nothing at P1');
select is((select count(*)::int from site_file_texts), 0, 'and reads no file text there');

-- as O: everything, office file included
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select is((select count(*)::int from search_site('00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-0000000000c1', 'zebracorn')), 2, 'the office finds the office file too');

reset role;
select * from finish();
rollback;
