begin;
create extension if not exists pgtap with schema extensions;
select plan(38);

-- Material requests (Review Focus 7): no price, own requests only, and only the office moves a status.
-- fixtures, as postgres: O = office; T and T2 = techs on job J1; T3 = tech on nothing; J2 = a job with no tech.
-- M1 / M9 = a material-list row of J1 / J2; Q1, Q2 = T's requests; N1 = a note of T's.
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'o@example.test'),
  ('00000000-0000-0000-0000-00000000000b', 't@example.test'),
  ('00000000-0000-0000-0000-00000000000c', 't2@example.test'),
  ('00000000-0000-0000-0000-00000000000d', 't3@example.test');
insert into profiles (id, full_name, role) values
  ('00000000-0000-0000-0000-00000000000a', 'O', 'office'),
  ('00000000-0000-0000-0000-00000000000b', 'T', 'tech'),
  ('00000000-0000-0000-0000-00000000000c', 'T2', 'tech'),
  ('00000000-0000-0000-0000-00000000000d', 'T3', 'tech');
insert into customers (id, name, company_name) values ('00000000-0000-0000-0000-0000000000c1', 'Cust', 'Cust Co');
select '00000000-0000-0000-0000-00000000000a' as o, '00000000-0000-0000-0000-00000000000b' as t,
       '00000000-0000-0000-0000-00000000000c' as t2,
       '00000000-0000-0000-0000-0000000000d1' as q1, '00000000-0000-0000-0000-0000000000d2' as q2,
       '00000000-0000-0000-0000-0000000000e1' as n1 \gset

-- as O: jobs J1 and J2 through accept_estimate_to_job, one material row each; T and T2 on J1's task
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select create_estimate('M1', '00000000-0000-0000-0000-0000000000c1');
select create_estimate('M2', '00000000-0000-0000-0000-0000000000c1');
select e.id as e1, s.id as gen1 from estimates e
  join estimate_sections s on s.version_id = e.current_version_id where e.title = 'M1' \gset
select e.id as e2, s.id as gen2 from estimates e
  join estimate_sections s on s.version_id = e.current_version_id where e.title = 'M2' \gset
select accept_estimate_to_job(:'e1', '{}', 1000,
  format('[{"section_id":"%s","material_cost_cents":0,"labour_cost_cents":0,"labour_hours":8,"overhead_cents":0,"material_sell_cents":0,"labour_sell_cents":0,"sell_cents":1000}]', :'gen1')::jsonb,
  format('[{"section_id":"%s","item_id":null,"description":"Dome camera","unit":"ea","quantity":16,"sort_order":1}]', :'gen1')::jsonb);
select accept_estimate_to_job(:'e2', '{}', 1000,
  format('[{"section_id":"%s","material_cost_cents":0,"labour_cost_cents":0,"labour_hours":8,"overhead_cents":0,"material_sell_cents":0,"labour_sell_cents":0,"sell_cents":1000}]', :'gen2')::jsonb,
  format('[{"section_id":"%s","item_id":null,"description":"Cat6 cable","unit":"ft","quantity":500,"sort_order":1}]', :'gen2')::jsonb);
select id as j1 from jobs where estimate_id = :'e1' \gset
select id as j2 from jobs where estimate_id = :'e2' \gset
select id as m1 from job_materials where job_id = :'j1' \gset
select id as m9 from job_materials where job_id = :'j2' \gset
select id as t1 from tasks where job_id = :'j1' \gset
insert into task_assignees (task_id, job_id, user_id) values (:'t1', :'j1', :'t'), (:'t1', :'j1', :'t2');
-- photo paths: {job}/reports/{user}/{parent id}/{file}
select :'j1' || '/reports/' || :'t' || '/' || :'q2' || '/' as t_q2, :'j1' || '/reports/' || :'t' || '/' || :'n1' || '/' as t_n1,
       :'j1' || '/reports/' || :'t2' || '/' || :'q2' || '/' as t2_q2 \gset
-- REQ(job, columns, values): a request with no id given; PHOTO(path, columns, values): a photo row on J1
select 'insert into material_requests (job_id, description, quantity%s) values (%L, %L, %s%s)' as req,
       format('insert into job_files (job_id, kind, file_name, storage_path, %%s) values (%L, ''photo'', ''x.jpg'', %%L, %%s)', :'j1') as photo \gset

-- as T
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
insert into job_notes (id, job_id, body) values (:'n1', :'j1', 'Gate code 4411');
select lives_ok(format($$insert into material_requests (id, job_id, author_id, author_name, job_material_id, description, unit, quantity, needed_by, note)
                         values (%L, %L, %L, 'Boss', %L, 'Dome camera', 'ea', 2, current_date + 1, 'two more for the lobby')$$,
                       :'q1', :'j1', :'o', :'m1'), 'a request from the material list');
select results_eq(format('select author_id, author_name, status::text from material_requests where id = %L', :'q1'),
                  format($$values (%L::uuid, 'T', 'requested')$$, :'t'), 'the requester is stamped, not sent');
select lives_ok(format($$insert into material_requests (id, job_id, description, quantity) values (%L, %L, 'Blue painter''s tape', 1)$$, :'q2', :'j1'),
                'a typed request needs only what and how many');
select throws_ok(format(:'req', '', :'j1', '  ', 1, ''), '23514');
select throws_ok(format(:'req', '', :'j1', 'x', 0, ''), '23514');
select throws_ok(format(:'req', ', job_material_id', :'j1', 'x', 1, format(', %L', :'m9')), '23503', null, 'a list row from another job is refused');
-- a tech cannot set a status (Review Focus 7)
select throws_ok(format(:'req', ', status', :'j1', 'x', 1, ', ''ordered'''), '42501');
select throws_ok(format(:'req', ', status_note', :'j1', 'x', 1, ', ''approved by me'''), '42501');
select throws_ok(format(:'req', ', status_changed_by_name', :'j1', 'x', 1, ', ''Boss'''), '42501');
select throws_ok(format(:'req', ', status_changed_at', :'j1', 'x', 1, ', now()'), '42501');
select throws_ok(format(:'req', '', :'j2', 'x', 1, ''), '42501', null, 'not on a job that is not theirs');
update material_requests set status = 'delivered';   -- zero rows each (RLS); proved as O below
update material_requests set quantity = 99;
select throws_ok('delete from material_requests', '42501');   -- no delete grant for anyone
-- request photos
select lives_ok(format($$insert into job_files (job_id, kind, file_name, storage_path, material_request_id) values (%L, 'photo', 'tape.jpg', %L, %L)$$,
                       :'j1', :'t_q2' || 'f1-tape.jpg', :'q2'), 'a photo on my own request');
-- the path names the note: the policy reads the first parent given, and the check then refuses the second
select throws_ok(format(:'photo', 'material_request_id, job_note_id', :'t_n1' || 'f2-x.jpg', format('%L, %L', :'q2', :'n1')),
                 '23514', null, 'a photo hangs on exactly one thing');

-- as T2 (same job): own requests only
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000c","role":"authenticated"}';
select is_empty('select * from material_requests', 'a tech reads only their own requests');
select is_empty($$select * from job_files where material_request_id is not null$$, 'and not another tech''s request photo');
select throws_ok(format(:'photo', 'material_request_id', :'t2_q2' || 'f3-x.jpg', format('%L', :'q2')), '42501');

-- as T3 (on no job)
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000d","role":"authenticated"}';
select throws_ok(format(:'req', '', :'j1', 'x', 1, ''), '42501');

-- as O
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select results_eq('select status::text, quantity from material_requests order by description',
                  $$values ('requested', 1::numeric), ('requested', 2::numeric)$$, 'a tech changed nothing');
select throws_ok(format('update material_requests set quantity = 5 where id = %L', :'q1'),
                 '42501', 'a request is not edited; only its status changes');
select throws_ok(format('update material_requests set id = gen_random_uuid() where id = %L', :'q1'),
                 '42501', 'a request is not edited; only its status changes');
select lives_ok(format($$update material_requests set status = 'ordered' where id = %L$$, :'q1'));
select results_eq(format('select status_changed_at is not null, status_changed_by_name from material_requests where id = %L', :'q1'),
                  $$values (true, 'O')$$, 'who set the status, and when');
select throws_ok(format($$update material_requests set status = 'declined' where id = %L$$, :'q2'), '23514', null, 'declined needs a reason');
select lives_ok(format($$update material_requests set status = 'declined', status_note = 'Use what is in the van' where id = %L$$, :'q2'));
select lives_ok(format($$update material_requests set status = 'delivered' where id = %L$$, :'q1'));
select lives_ok(format($$update material_requests set status = 'requested' where id = %L$$, :'q1'), 'a slip is undone by setting it back');
select throws_ok(format(:'req', ', status, status_note', :'j1', 'Phoned in: 2 patch panels', 2, ', ''ordered'', ''on the truck'''),
                 '42501', null, 'nobody files a request with a status already set, the office included');
select is((select count(*)::int from material_requests), 2, 'the only requests are the two the tech sent');
select is((select count(*)::int from job_files where material_request_id is not null), 1, 'the office sees the request photo');

-- as T: the tech sees the change
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select results_eq(format('select status::text, status_note from material_requests where id = %L', :'q2'),
                  $$values ('declined', 'Use what is in the van')$$, 'the tech sees the status and the reason');
select is((select count(*)::int from material_requests), 2, 'and still only their own');

-- as O
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
update jobs set status = 'cancelled' where id = :'j1';

-- as T (still assigned)
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select throws_ok(format(:'req', '', :'j1', 'x', 1, ''), '42501', null, 'a cancelled job takes no request');
select throws_ok(format(:'photo', 'material_request_id', :'t_q2' || 'f4-late.jpg', format('%L', :'q2')),
                 '42501', null, 'nor a photo on an old request');
select throws_ok(format($$insert into storage.objects (bucket_id, name) values ('job-files', %L)$$, :'t_q2' || 'f4-late.jpg'),
                 '42501', null, 'nor the object in storage');
select is((select count(*)::int from material_requests), 2, 'their own old requests stay readable, like their own reports');
select is((select count(*)::int from job_files where material_request_id is not null), 1, 'and so does the photo they took for one');

-- as anon
set local role anon;
select throws_ok('select * from material_requests', '42501');

reset role;
select * from finish();
rollback;
