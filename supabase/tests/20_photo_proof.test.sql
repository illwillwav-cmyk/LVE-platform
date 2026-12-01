begin;
create extension if not exists pgtap with schema extensions;
select plan(13);

-- Photo proof (Review Focus 4): a tech cannot send a photo-required task for review until an uploaded photo is on
-- that task; a photo on another task, on a note, or a photo row with no file does not count; the leads close it anyway.

-- fixtures, as postgres: O = office, S = supervisor, T and T2 = techs on job J
\set o '00000000-0000-0000-0000-00000000000a'
\set t '00000000-0000-0000-0000-00000000000b'
\set t2 '00000000-0000-0000-0000-00000000000c'
\set s '00000000-0000-0000-0000-00000000000d'
\set a '00000000-0000-0000-0000-0000000001a1'
\set a2 '00000000-0000-0000-0000-0000000001a2'
\set b '00000000-0000-0000-0000-0000000001b1'
\set n1 '00000000-0000-0000-0000-0000000004a1'
insert into auth.users (id, email) values
  (:'o', 'o@example.test'), (:'t', 't@example.test'), (:'t2', 't2@example.test'), (:'s', 's@example.test');
insert into profiles (id, full_name, role) values
  (:'o', 'O', 'office'), (:'t', 'T', 'tech'), (:'t2', 'T2', 'tech'), (:'s', 'S', 'supervisor');
insert into customers (id, name, company_name) values ('00000000-0000-0000-0000-0000000000c1', 'Cust', 'Cust Co');

-- as O: job J with hand-added tasks a, a2 (T) and b (T2); a and b require a photo
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select create_estimate('P1', '00000000-0000-0000-0000-0000000000c1');
select e.id as e1, s.id as gen1 from estimates e
  join estimate_sections s on s.version_id = e.current_version_id where e.title = 'P1' \gset
select accept_estimate_to_job(:'e1', '{}', 1000,
  format('[{"section_id":"%s","material_cost_cents":0,"labour_cost_cents":0,"labour_hours":8,"overhead_cents":0,"material_sell_cents":0,"labour_sell_cents":0,"sell_cents":1000}]', :'gen1')::jsonb,
  '[]'::jsonb);
select id as j from jobs where estimate_id = :'e1' \gset
insert into tasks (id, job_id, title) values (:'a', :'j', 'Mount cameras'), (:'a2', :'j', 'Pull cable'), (:'b', :'j', 'Site walk');
insert into task_assignees (task_id, job_id, user_id) values (:'a', :'j', :'t'), (:'a2', :'j', :'t'), (:'b', :'j', :'t2');
update tasks set requires_photo = true where id in (:'a', :'b');

-- as T
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select throws_ok(format($$update tasks set status = 'review' where id = %L$$, :'a'), '23514', 'add a photo to this task first',
  'a tech cannot finish a photo task without a photo');
select throws_ok(format($$update tasks set requires_photo = false where id = %L$$, :'a'), '42501', null, 'a tech cannot untick it');
select lives_ok(format($$update tasks set status = 'in_progress' where id = %L$$, :'a'), 'In progress needs no photo');
-- a photo on a2 and a photo on a note, each with its uploaded file
insert into job_files (job_id, kind, file_name, storage_path, task_id)
  values (:'j', 'photo', 'p.jpg', :'j' || '/reports/' || :'t' || '/' || :'a2' || '/p.jpg', :'a2');
insert into job_notes (id, job_id, body) values (:'n1', :'j', 'Cameras up');
insert into job_files (job_id, kind, file_name, storage_path, job_note_id)
  values (:'j', 'photo', 'n.jpg', :'j' || '/reports/' || :'t' || '/' || :'n1' || '/n.jpg', :'n1');
reset role;
insert into storage.objects (bucket_id, name, owner) values
  ('job-files', :'j' || '/reports/' || :'t' || '/' || :'a2' || '/p.jpg', :'t'),
  ('job-files', :'j' || '/reports/' || :'t' || '/' || :'n1' || '/n.jpg', :'t');
set local role authenticated;
select throws_ok(format($$update tasks set status = 'review' where id = %L$$, :'a'), '23514', null, 'a photo on another task or a note does not count');
select throws_ok(format($$insert into job_files (job_id, kind, file_name, storage_path, task_id) values (%L, 'photo', 'p.jpg', %L, %L)$$,
  :'j', :'j' || '/reports/' || :'t' || '/' || :'b' || '/p.jpg', :'b'), '42501', null, 'a tech adds a photo only to their own task');
select lives_ok(format($$insert into job_files (job_id, kind, file_name, storage_path, task_id) values (%L, 'photo', 'p.jpg', %L, %L)$$,
  :'j', :'j' || '/reports/' || :'t' || '/' || :'a' || '/p.jpg', :'a'), 'a photo row on the task');
select throws_ok(format($$update tasks set status = 'review' where id = %L$$, :'a'), '23514', null, 'a photo row with no file does not count');
reset role;
insert into storage.objects (bucket_id, name, owner) values ('job-files', :'j' || '/reports/' || :'t' || '/' || :'a' || '/p.jpg', :'t');
set local role authenticated;
select lives_ok(format($$update tasks set status = 'review' where id = %L$$, :'a'), 'with a photo the task can be finished');

-- as T2
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000c","role":"authenticated"}';
select is((select count(*)::int from job_files where task_id = :'a'::uuid), 0, 'a task''s photos are not shown to another tech');

-- as O, then S
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select lives_ok(format($$update tasks set status = 'done' where id = %L$$, :'b'), 'the office closes it without a photo');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000d","role":"authenticated"}';
select lives_ok(format($$update tasks set requires_photo = true, status = 'review' where id = %L$$, :'a2'), 'a supervisor moves it on without one');
select lives_ok(format($$insert into job_files (job_id, kind, file_name, storage_path, task_id) values (%L, 'photo', 's.jpg', %L, %L)$$,
  :'j', :'j' || '/reports/' || :'s' || '/' || :'b' || '/s.jpg', :'b'), 'a supervisor adds a task photo');
select cmp_ok((select count(*)::int from job_files where task_id is not null), '>=', 3, 'and sees every task''s photos');

reset role;
select * from finish();
rollback;
