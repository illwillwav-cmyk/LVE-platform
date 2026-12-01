begin;
create extension if not exists pgtap with schema extensions;
select plan(59);

-- Site notes and files (Review Focus 1). O = office; T on job J1 at P1; T2 on job J2 at P2; T3 on job J3, which has no site.
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'o@example.test'),
  ('00000000-0000-0000-0000-00000000000b', 't@example.test'),
  ('00000000-0000-0000-0000-00000000000c', 't2@example.test'),
  ('00000000-0000-0000-0000-00000000000d', 't3@example.test'),
  ('00000000-0000-0000-0000-00000000000e', 's@example.test');
insert into profiles (id, full_name, role) values
  ('00000000-0000-0000-0000-00000000000a', 'O', 'office'),
  ('00000000-0000-0000-0000-00000000000b', 'T', 'tech'),
  ('00000000-0000-0000-0000-00000000000c', 'T2', 'tech'),
  ('00000000-0000-0000-0000-00000000000d', 'T3', 'tech'),
  ('00000000-0000-0000-0000-00000000000e', 'S', 'supervisor');
insert into customers (id, name, company_name) values ('00000000-0000-0000-0000-0000000000c1', 'Cust', 'Cust Co');
insert into properties (id, customer_id, street1) values
  ('00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-0000000000c1', '1 Main St'),
  ('00000000-0000-0000-0000-0000000000f2', '00000000-0000-0000-0000-0000000000c1', '2 Side St');
select '00000000-0000-0000-0000-00000000000a' as o, '00000000-0000-0000-0000-00000000000b' as t,
       '00000000-0000-0000-0000-00000000000c' as t2, '00000000-0000-0000-0000-00000000000d' as t3,
       '00000000-0000-0000-0000-0000000000f1' as p1, '00000000-0000-0000-0000-0000000000f2' as p2,
       '00000000-0000-0000-0000-0000000000e1' as n1, '00000000-0000-0000-0000-0000000000e2' as n2,
       '00000000-0000-0000-0000-0000000000e3' as n3,
       '00000000-0000-0000-0000-0000000000a1' as crew1, '00000000-0000-0000-0000-0000000000a2' as office1,
       '00000000-0000-0000-0000-0000000000a3' as crew2, '00000000-0000-0000-0000-0000000000a4' as f3,
       '00000000-0000-0000-0000-0000000000a9' as f9 \gset
select 'sites/' || :'p1' || '/' || :'crew1' || '/asbuilt.pdf' as crew1_path,
       'sites/' || :'p1' || '/' || :'office1' || '/contract.pdf' as office1_path,
       'sites/' || :'p2' || '/' || :'crew2' || '/rack.pdf' as crew2_path,
       'sites/' || :'p1' || '/crew/' || :'t' || '/' || :'f3' || '-panel.jpg' as f3_path \gset
-- as postgres: the objects, before their rows (a site file's row takes its size and type from its object)
insert into storage.objects (bucket_id, name, metadata) values
  ('job-files', :'crew1_path', '{"size": 2048, "mimetype": "application/pdf"}'), ('job-files', :'office1_path', null),
  ('job-files', :'crew2_path', null);
-- as O: three jobs, one tech on each; notes and files at P1 and P2
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select create_estimate('S1', '00000000-0000-0000-0000-0000000000c1', :'p1');
select create_estimate('S2', '00000000-0000-0000-0000-0000000000c1', :'p2');
select create_estimate('S3', '00000000-0000-0000-0000-0000000000c1');
select accept_estimate_to_job(e.id, '{}', 1000, format('[{"section_id":"%s","material_cost_cents":0,"labour_cost_cents":0,"labour_hours":8,"overhead_cents":0,"material_sell_cents":0,"labour_sell_cents":0,"sell_cents":1000}]', s.id)::jsonb, '[]')
  from estimates e join estimate_sections s on s.version_id = e.current_version_id where e.title = 'S1';
select accept_estimate_to_job(e.id, '{}', 1000, format('[{"section_id":"%s","material_cost_cents":0,"labour_cost_cents":0,"labour_hours":8,"overhead_cents":0,"material_sell_cents":0,"labour_sell_cents":0,"sell_cents":1000}]', s.id)::jsonb, '[]')
  from estimates e join estimate_sections s on s.version_id = e.current_version_id where e.title = 'S2';
select accept_estimate_to_job(e.id, '{}', 1000, format('[{"section_id":"%s","material_cost_cents":0,"labour_cost_cents":0,"labour_hours":8,"overhead_cents":0,"material_sell_cents":0,"labour_sell_cents":0,"sell_cents":1000}]', s.id)::jsonb, '[]')
  from estimates e join estimate_sections s on s.version_id = e.current_version_id where e.title = 'S3';
select j.id as j1, t.id as task1 from jobs j join tasks t on t.job_id = j.id join estimates e on e.id = j.estimate_id where e.title = 'S1' \gset
select j.id as j2, t.id as task2 from jobs j join tasks t on t.job_id = j.id join estimates e on e.id = j.estimate_id where e.title = 'S2' \gset
select j.id as j3, t.id as task3 from jobs j join tasks t on t.job_id = j.id join estimates e on e.id = j.estimate_id where e.title = 'S3' \gset
insert into task_assignees (task_id, job_id, user_id) values (:'task1', :'j1', :'t'), (:'task2', :'j2', :'t2'), (:'task3', :'j3', :'t3');
insert into site_notes (id, property_id, body, created_at) values (:'n1', :'p1', 'Gate code 4410', '2000-01-01'), (:'n2', :'p2', 'Ask for Sam', now());
insert into site_files (id, property_id, kind, file_name, storage_path, created_at, size_bytes, mime_type) values
  (:'crew1', :'p1', 'crew', 'asbuilt.pdf', :'crew1_path', '2000-01-01', 1, 'image/jpeg');
insert into site_files (id, property_id, kind, file_name, storage_path) values
  (:'office1', :'p1', 'office', 'contract.pdf', :'office1_path'),
  (:'crew2', :'p2', 'crew', 'rack.pdf', :'crew2_path');
select is((select created_at from site_notes where id = :'n1'), now(), 'a note''s time is the database''s, not sent');
select results_eq(format($$select created_at, size_bytes, mime_type from site_files where id = %L$$, :'crew1'),
                  $$values (now(), 2048::bigint, 'application/pdf')$$, 'a file''s time, size and type are the database''s, not sent');
select throws_ok(format($$insert into site_files (property_id, kind, file_name, storage_path) values (%L, 'office', 'x.pdf', %L)$$,
                        :'p1', 'sites/' || :'p1' || '/' || :'f9' || '/x.pdf'), '42501', null, 'a file row needs its object');
select results_eq(format($$select author_id, author_name from site_notes where id = %L$$, :'n1'), format($$values (%L::uuid, 'O')$$, :'o'),
                  'the author is stamped');
select throws_ok(format($$insert into site_notes (property_id, body) values (%L, '  ')$$, :'p1'), '23514');
select throws_ok($$update site_files set kind = 'crew' where file_name = 'contract.pdf'$$, '42501', null,
                 'nobody can turn an office file into a crew file');

-- as T: Review Focus 1
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select results_eq('select id from site_notes', format($$values (%L::uuid)$$, :'n1'), 'only their site');
select results_eq('select file_name from site_files', $$values ('asbuilt.pdf')$$, 'crew files, never office files');
select results_eq($$select name from storage.objects where bucket_id = 'job-files' and name like 'sites/%'$$,
                  format($$values (%L)$$, :'crew1_path'), 'and can open only that object');
select is_empty('select * from properties', 'the site tables open no property');
select is_empty('select * from customers', 'and no customer');
-- a tech adds at their site only (amendment of 2026-11-14)
select lives_ok(format($$insert into site_notes (id, property_id, author_id, author_name, body) values (%L, %L, %L, 'Boss', 'Panel moved to room 204')$$,
                       :'n3', :'p1', :'o'), 'a tech adds a note at their site');
select results_eq(format($$select author_id, author_name from site_notes where id = %L$$, :'n3'), format($$values (%L::uuid, 'T')$$, :'t'),
                  'the author is stamped, not sent');
select throws_ok(format($$insert into site_notes (property_id, body) values (%L, 'x')$$, :'p2'), '42501', null,
                 'not at a site where they have no job');
select throws_ok(format($$insert into site_notes (property_id, body) values (%L, ' ')$$, :'p1'), '23514');
select lives_ok(format($$insert into storage.objects (bucket_id, name) values ('job-files', %L)$$, :'f3_path'), 'the photo''s object goes in their folder');
select lives_ok(format($$insert into site_files (id, property_id, kind, file_name, storage_path, size_bytes, created_at) values (%L, %L, 'crew', 'panel.jpg', %L, 999999, '2000-01-01')$$,
                       :'f3', :'p1', :'f3_path'), 'and a site photo, as a crew file in their own folder');
select is((select size_bytes from site_files where id = :'f3'), 0::bigint, 'the size is the object''s, not sent');
select is((select created_at from site_files where id = :'f3'), now(), 'and the time the database''s');
select throws_ok(format($$insert into site_files (property_id, kind, file_name, storage_path) values (%L, 'crew', 'b.jpg', %L)$$,
                        :'p1', 'sites/' || :'p1' || '/crew/' || :'t' || '/no-object.jpg'), '42501', null, 'never a row for a photo not uploaded');
select lives_ok(format($$insert into site_notes (property_id, body, created_at) values (%L, 'Old news', '2000-01-01')$$, :'p1'));
select is((select created_at from site_notes where body = 'Old news'), now(), 'a tech cannot back-date a note');
select throws_ok(format($$insert into site_files (property_id, kind, file_name, storage_path) values (%L, 'office', 'a.jpg', %L)$$,
                        :'p1', 'sites/' || :'p1' || '/crew/' || :'t' || '/x-a.jpg'), '42501', null, 'a tech never adds an office file');
select throws_ok(format($$insert into site_files (property_id, kind, file_name, storage_path) values (%L, 'crew', 'a.jpg', %L)$$,
                        :'p1', 'sites/' || :'p1' || '/crew/' || :'t2' || '/x-a.jpg'), '42501', null, 'not into another tech''s folder');
select throws_ok(format($$insert into site_files (property_id, kind, file_name, storage_path) values (%L, 'crew', 'a.jpg', %L)$$,
                        :'p1', 'sites/' || :'p1' || '/' || :'f9' || '/a.jpg'), '42501', null, 'not on the office''s path');
select throws_ok(format($$insert into site_files (property_id, kind, file_name, storage_path) values (%L, 'crew', 'a.jpg', %L)$$,
                        :'p2', 'sites/' || :'p2' || '/crew/' || :'t' || '/x-a.jpg'), '42501', null, 'not at another site');
select throws_ok(format($$insert into storage.objects (bucket_id, name) values ('job-files', %L)$$, 'sites/' || :'p2' || '/crew/' || :'t' || '/x.jpg'), '42501');
select throws_ok(format($$insert into storage.objects (bucket_id, name) values ('job-files', %L)$$, 'sites/' || :'p1' || '/crew/' || :'t2' || '/x.jpg'), '42501');
select throws_ok(format($$insert into storage.objects (bucket_id, name) values ('job-files', %L)$$, 'sites/' || :'p1' || '/' || :'f9' || '/contract.pdf'), '42501');
select throws_ok(format($$insert into storage.objects (bucket_id, name) values ('job-files', %L)$$, 'sites/not-a-uuid/crew/' || :'t' || '/x.jpg'), '42501');
-- zero rows each (row-level security), their own note and photo included; checked below as O
update site_notes set body = 'edited';
delete from site_notes;
delete from site_files;

-- as T2
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000c","role":"authenticated"}';
select results_eq('select id from site_notes', format($$values (%L::uuid)$$, :'n2'), 'T2 reads only their site''s notes');
select results_eq('select file_name from site_files', $$values ('rack.pdf')$$, 'and its crew files');

-- as T3 (a job with no site)
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000d","role":"authenticated"}';
select is_empty('select * from site_notes', 'a job with no site shows no site notes');
select is_empty('select * from site_files', 'and no site files');
select throws_ok(format($$insert into site_notes (property_id, body) values (%L, 'x')$$, :'p1'), '42501');

-- as O
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select is((select count(*)::int from site_notes where body <> 'edited'), 4, 'a tech changed and deleted nothing');
select is((select count(*)::int from site_files), 4, 'three of the office''s files and the tech''s photo');
select lives_ok(format($$update site_notes set body = 'Panel moved to room 204 (IDF-2)' where id = %L$$, :'n3'), 'the office can correct a tech''s site note');
select is((select body from site_notes where id = :'n3'), 'Panel moved to room 204 (IDF-2)');
select lives_ok(format($$delete from site_files where id = %L$$, :'f3'), 'and remove a tech''s site photo');
select lives_ok(format($$update site_notes set body = 'Gate code 4411' where id = %L$$, :'n1'));
select lives_ok(format($$delete from site_files where id = %L$$, :'office1'));
select is((select count(*)::int from site_files), 2, 'the office''s deletes took');
insert into closeout_signoffs (job_id, kind, not_needed, note) select :'j1', k, true, 'Not needed in this test' from unnest(enum_range(null::closeout_check)) k;   -- slice 6: Complete needs a done closeout
update jobs set status = 'complete', warranty_start = current_date where id = :'j1';

-- as T: Review item 2, a complete job closes the site to the crew
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select is_empty('select * from site_notes', 'a complete job no longer shows its site');
select is_empty('select * from site_files', 'nor its files');
select throws_ok(format($$insert into site_notes (property_id, body) values (%L, 'x')$$, :'p1'), '42501', null, 'nor takes a note');
select throws_ok(format($$insert into storage.objects (bucket_id, name) values ('job-files', %L)$$, 'sites/' || :'p1' || '/crew/' || :'t' || '/z.jpg'), '42501',
                 null, 'nor a photo');

-- as S: the sites of active jobs only
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000e","role":"authenticated"}';
select results_eq('select id from site_notes', format($$values (%L::uuid)$$, :'n2'), 'a supervisor reads the site of an active job only');
select is((select count(*)::int from jobs), 2, 'and still lists the active jobs while a complete one has a tech on it (no RLS loop)');

-- as O: T off the job
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
delete from task_assignees where user_id = :'t';

-- as T
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select is_empty('select * from site_notes', 'unassigning removes it');
select is_empty('select * from site_files', 'and the files');
select throws_ok(format($$insert into site_notes (property_id, body) values (%L, 'x')$$, :'p1'), '42501', null, 'and the right to add');
select throws_ok(format($$insert into storage.objects (bucket_id, name) values ('job-files', %L)$$, 'sites/' || :'p1' || '/crew/' || :'t' || '/y.jpg'), '42501');
select is_empty($$select * from storage.objects where bucket_id = 'job-files' and name like 'sites/%'$$, 'and the objects');

-- as O: T back on the job, then the job is cancelled
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
insert into task_assignees (task_id, job_id, user_id) values (:'task1', :'j1', :'t');
update jobs set status = 'cancelled' where id = :'j1';

-- as T
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select is_empty('select * from site_notes', 'a cancelled job removes it');
select is_empty('select * from site_files', 'and the files');
select throws_ok(format($$insert into site_notes (property_id, body) values (%L, 'x')$$, :'p1'), '42501');

-- as anon
set local role anon;
select throws_ok('select * from site_notes', '42501');
select throws_ok('select * from site_files', '42501');

reset role;
select * from finish();
rollback;
