begin;
create extension if not exists pgtap with schema extensions;
select plan(66);

-- Roadblocks (Review Focus 3): a reason tied to a task Blocks it; nobody forges what the task goes back to; only the
-- leads resolve, with a note; delivered or declined material clears its own roadblock; who reads which kind.

-- fixtures, as postgres: O = office, S = supervisor, T and T2 = techs on job J, T3 = a tech on nothing
\set o '00000000-0000-0000-0000-00000000000a'
\set t '00000000-0000-0000-0000-00000000000b'
\set t2 '00000000-0000-0000-0000-00000000000c'
\set s '00000000-0000-0000-0000-00000000000d'
\set t3 '00000000-0000-0000-0000-00000000000e'
\set a '00000000-0000-0000-0000-0000000001a1'
\set a2 '00000000-0000-0000-0000-0000000001a2'
\set a3 '00000000-0000-0000-0000-0000000001a3'
\set a4 '00000000-0000-0000-0000-0000000001a4'
\set a5 '00000000-0000-0000-0000-0000000001a5'
\set a6 '00000000-0000-0000-0000-0000000001a6'
\set r6 '00000000-0000-0000-0000-0000000002a6'
\set r7 '00000000-0000-0000-0000-0000000002a7'
\set c '00000000-0000-0000-0000-0000000001c1'
\set b '00000000-0000-0000-0000-0000000001b1'
\set r1 '00000000-0000-0000-0000-0000000002a1'
\set r2 '00000000-0000-0000-0000-0000000002a2'
\set r3 '00000000-0000-0000-0000-0000000002a3'
\set r4 '00000000-0000-0000-0000-0000000002a4'
\set r5 '00000000-0000-0000-0000-0000000002a5'
\set m1 '00000000-0000-0000-0000-0000000003a1'
\set m2 '00000000-0000-0000-0000-0000000003a2'
\set m3 '00000000-0000-0000-0000-0000000003a3'
insert into auth.users (id, email) values
  (:'o', 'o@example.test'), (:'t', 't@example.test'), (:'t2', 't2@example.test'),
  (:'s', 's@example.test'), (:'t3', 't3@example.test');
insert into profiles (id, full_name, role) values
  (:'o', 'O', 'office'), (:'t', 'T', 'tech'), (:'t2', 'T2', 'tech'), (:'s', 'S', 'supervisor'), (:'t3', 'T3', 'tech');
insert into customers (id, name, company_name) values ('00000000-0000-0000-0000-0000000000c1', 'Cust', 'Cust Co');

-- as O: job J with hand-added tasks a, a2, a3, a4, a5 (T), b (T2) and c (nobody)
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select create_estimate('R1', '00000000-0000-0000-0000-0000000000c1');
select e.id as e1, s.id as gen1 from estimates e
  join estimate_sections s on s.version_id = e.current_version_id where e.title = 'R1' \gset
select accept_estimate_to_job(:'e1', '{}', 1000,
  format('[{"section_id":"%s","material_cost_cents":0,"labour_cost_cents":0,"labour_hours":8,"overhead_cents":0,"material_sell_cents":0,"labour_sell_cents":0,"sell_cents":1000}]', :'gen1')::jsonb,
  '[]'::jsonb);
select id as j from jobs where estimate_id = :'e1' \gset
insert into tasks (id, job_id, title) values
  (:'a', :'j', 'Head end'), (:'a2', :'j', 'Pull cable'), (:'a3', :'j', 'Terminate'), (:'a4', :'j', 'Label'), (:'a5', :'j', 'Test'), (:'b', :'j', 'Site walk'),
  (:'c', :'j', 'Clean up');
insert into task_assignees (task_id, job_id, user_id) values
  (:'a', :'j', :'t'), (:'a2', :'j', :'t'), (:'a3', :'j', :'t'), (:'a4', :'j', :'t'), (:'a5', :'j', :'t'), (:'b', :'j', :'t2');

-- as T
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
update tasks set status = 'in_progress' where id = :'a';
select lives_ok(format($$select report_roadblock(%L, %L, 'No power at the head end', %L)$$, :'r1', :'j', :'a'), 'a tech reports a problem on their task');
select results_eq(format($$select status::text from tasks where id = %L$$, :'a'), $$values ('blocked')$$, 'and the task is Blocked');
select results_eq(format($$select author_id, status::text, task_status_before::text from roadblocks where id = %L$$, :'r1'),
  format($$values (%L::uuid, 'open', 'in_progress')$$, :'t'), 'it remembers what the task was');
select throws_ok(format($$select report_roadblock(gen_random_uuid(), %L, '   ', %L)$$, :'j', :'a2'), '23514', null, 'a reason is required');
select throws_ok(format($$select report_roadblock(gen_random_uuid(), %L, 'x', %L)$$, :'j', :'b'), '42501', null, 'not on someone else''s task');
select throws_ok(format($$select report_roadblock(%L, %L, 'again', %L)$$, :'r1', :'j', :'a'), '23505', null, 'a retry with the same id');
select is((select count(*)::int from roadblocks), 1, 'is one roadblock');
select lives_ok(format($$insert into roadblocks (id, job_id, task_id, reason, task_status_before, status) values (%L, %L, %L, 'ladder', 'done', 'resolved')$$, :'r2', :'j', :'a2'));
select results_eq(format($$select task_status_before::text, status::text from roadblocks where id = %L$$, :'r2'), $$values ('todo', 'open')$$, 'a forged earlier status is ignored');
select lives_ok(format($$select report_roadblock(gen_random_uuid(), %L, 'Ceiling tiles missing')$$, :'j'), 'a problem need not block a task');
select is_empty(format($$update roadblocks set status = 'resolved', resolution_note = 'fixed it' where id = %L returning id$$, :'r1'), 'a tech cannot resolve');

-- as T2 (same job), then T3 (not on it)
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000c","role":"authenticated"}';
select is((select count(*)::int from roadblocks where kind = 'problem'), 3, 'everyone on the job sees problem reports');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000e","role":"authenticated"}';
select is((select count(*)::int from roadblocks), 0, 'a tech who is not on the job sees none');

-- as S
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000d","role":"authenticated"}';
select throws_ok(format($$update roadblocks set status = 'resolved' where id = %L$$, :'r1'), '23514', null, 'resolving needs a note');
select throws_ok(format($$update roadblocks set reason = 'x' where id = %L$$, :'r1'), '42501', 'a roadblock is not edited; it is resolved', 'the rest of a roadblock is frozen');
-- as T: a second open roadblock on a
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select lives_ok(format($$select report_roadblock(%L, %L, 'Rack not delivered', %L)$$, :'r3', :'j', :'a'));
select results_eq(format($$select task_status_before::text from roadblocks where id = %L$$, :'r3'), $$values ('in_progress')$$,
  'a second roadblock on a Blocked task remembers what it was before the first');
-- as S
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000d","role":"authenticated"}';
select lives_ok(format($$update roadblocks set status = 'resolved', resolution_note = 'Breaker reset' where id = %L$$, :'r1'), 'a supervisor resolves with a note');
select results_eq(format($$select status::text from tasks where id = %L$$, :'a'), $$values ('blocked')$$, 'the task stays Blocked while another roadblock is open');
select lives_ok(format($$update roadblocks set status = 'resolved', resolution_note = 'Done' where id = %L$$, :'r3'));
select results_eq(format($$select status::text from tasks where id = %L$$, :'a'), $$values ('in_progress')$$, 'the last one resolved puts the task back to what it was');
select results_eq(format($$select resolved_by_name, resolved_at is not null from roadblocks where id = %L$$, :'r1'), $$values ('S', true)$$, 'who and when are stamped');
select throws_ok(format($$update roadblocks set resolution_note = 'more' where id = %L$$, :'r1'), '42501', 'a resolved roadblock is not changed', 'a resolved roadblock is not changed');

-- material: T asks for m1 and m3, T2 for m2
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000c","role":"authenticated"}';
insert into material_requests (id, job_id, description, quantity) values (:'m2', :'j', 'Zip ties', 1);
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
insert into material_requests (id, job_id, description, quantity) values (:'m1', :'j', 'Blue painter''s tape', 1), (:'m3', :'j', 'RJ45 jacks', 12);
select throws_ok(format($$select report_roadblock(gen_random_uuid(), %L, 'Waiting for material: tape', null, %L)$$, :'j', :'m1'), '22023', null, 'material needed blocks a task: pick which one');
select throws_ok(format($$select report_roadblock(gen_random_uuid(), %L, 'x', %L, %L)$$, :'j', :'a3', :'m2'), '42501', null, 'only your own request');
select lives_ok(format($$select report_roadblock(%L, %L, 'Waiting for material: tape', %L, %L)$$, :'r4', :'j', :'a3', :'m1'), 'material needed that blocks a task');
select results_eq(format($$select kind::text, material_request_id from roadblocks where id = %L$$, :'r4'), format($$values ('material', %L::uuid)$$, :'m1'),
  'it is a material roadblock tied to the request');
select lives_ok(format($$select report_roadblock(%L, %L, 'Waiting for material: 12 ea RJ45 jacks', %L, %L)$$, :'r5', :'j', :'a4', :'m3'));
-- as O
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select lives_ok(format($$update material_requests set status = 'ordered' where id = %L$$, :'m1'));
select results_eq(format($$select status::text from roadblocks where id = %L$$, :'r4'), $$values ('open')$$, 'ordered is not delivered');
select lives_ok(format($$update material_requests set status = 'delivered' where id = %L$$, :'m1'));
select results_eq(format($$select status::text, resolution_note from roadblocks where id = %L$$, :'r4'), $$values ('resolved', 'Material delivered')$$, 'delivered material clears its roadblock');
select results_eq(format($$select status::text from tasks where id = %L$$, :'a3'), $$values ('todo')$$, 'and its task goes back');
select lives_ok(format($$update material_requests set status = 'declined', status_note = 'Use the spare jacks in the van' where id = %L$$, :'m3'));
select results_eq(format($$select status::text, resolution_note from roadblocks where id = %L$$, :'r5'),
  $$values ('resolved', 'Declined: Use the spare jacks in the van')$$, 'declined material clears its roadblock with the reason');
select results_eq(format($$select status::text from tasks where id = %L$$, :'a4'), $$values ('todo')$$, 'and its task goes back too');
select lives_ok(format($$update material_requests set status = 'requested', status_note = '' where id = %L$$, :'m3'));
select results_eq(format($$select status::text from roadblocks where id = %L$$, :'r5'), $$values ('resolved')$$, 'setting it back to Requested does not reopen it');

-- who reads a material roadblock
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000c","role":"authenticated"}';
select is((select count(*)::int from roadblocks where kind = 'material'), 0, 'a material roadblock is seen by the tech who asked and the leads only');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select is((select count(*)::int from roadblocks where kind = 'material'), 2, 'the tech who asked sees theirs');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000d","role":"authenticated"}';
select is((select count(*)::int from roadblocks where kind = 'material'), 2, 'and so does a supervisor');

-- photos: T on r1, then T2 and T3 look
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select lives_ok(format($$insert into job_files (job_id, kind, file_name, storage_path, roadblock_id) values (%L, 'photo', 'p.jpg', %L, %L)$$,
  :'j', :'j' || '/reports/' || :'t' || '/' || :'r1' || '/p.jpg', :'r1'), 'a photo on a roadblock');
select throws_ok(format($$insert into job_files (job_id, kind, file_name, storage_path, roadblock_id) values (%L, 'photo', 'q.jpg', %L, %L)$$,
  :'j', :'j' || '/reports/' || :'t' || '/' || :'r2' || '/q.jpg', :'r1'), '42501', null, 'in that roadblock''s own folder');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000c","role":"authenticated"}';
select is((select count(*)::int from job_files where roadblock_id is not null), 1, 'the crew sees a roadblock''s photos');
select throws_ok(format($$insert into job_files (job_id, kind, file_name, storage_path, roadblock_id) values (%L, 'photo', 'z.jpg', %L, %L)$$,
  :'j', :'j' || '/reports/' || :'t2' || '/' || :'r1' || '/z.jpg', :'r1'), '42501', null, 'only its author adds photos to a roadblock');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000e","role":"authenticated"}';
select is((select count(*)::int from job_files where roadblock_id is not null), 0, 'nobody off the job does');

-- blocked needs a reason: no screen and no role moves a task to Blocked without an open roadblock
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select throws_ok(format($$update tasks set status = 'blocked' where id = %L$$, :'a5'), '23514', 'say what is blocking this task: report a roadblock', 'blocking needs a reason');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select throws_ok(format($$update tasks set status = 'blocked' where id = %L$$, :'c'), '23514', null, 'for the office too');
select throws_ok(format($$insert into tasks (job_id, title, status) values (%L, 'x', 'blocked')$$, :'j'), '23514', null, 'no task is made Blocked');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select lives_ok(format($$select report_roadblock(gen_random_uuid(), %L, 'Lift is booked elsewhere', %L)$$, :'j', :'a5'), 'report_roadblock still blocks it');

-- the office blocks too, with a reason
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select lives_ok(format($$select report_roadblock(gen_random_uuid(), %L, 'Client asked to wait', %L)$$, :'j', :'b'), 'the office blocks a task with a reason');
select results_eq(format($$select status::text from tasks where id = %L$$, :'b'), $$values ('blocked')$$, 'and it is Blocked');

-- only the leads take a task out of Blocked; resolving the last roadblock puts back the newest status, not the oldest
insert into tasks (id, job_id, title, status) values (:'a6', :'j', 'Mount rack', 'in_progress');
insert into task_assignees (task_id, job_id, user_id) values (:'a6', :'j', :'t');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select lives_ok(format($$select report_roadblock(%L, %L, 'No cable', %L)$$, :'r6', :'j', :'a6'));
select throws_ok(format($$update tasks set status = 'in_progress' where id = %L$$, :'a6'), '42501',
  'the office or a supervisor takes a task out of Blocked', 'a tech cannot Start a Blocked task');
select throws_ok(format($$update tasks set status = 'review' where id = %L$$, :'a6'), '42501', null, 'nor send it for review');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000d","role":"authenticated"}';
select lives_ok(format($$update tasks set status = 'review' where id = %L$$, :'a6'), 'a supervisor moves a Blocked task on by hand');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select lives_ok(format($$select report_roadblock(%L, %L, 'Ladder missing', %L)$$, :'r7', :'j', :'a6'), 'and it is blocked again');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000d","role":"authenticated"}';
update roadblocks set status = 'resolved', resolution_note = 'Ladder found' where id = :'r7';
select results_eq(format($$select status::text from tasks where id = %L$$, :'a6'), $$values ('blocked')$$, 'the older one still blocks it');
update roadblocks set status = 'resolved', resolution_note = 'Cable came' where id = :'r6';
select results_eq(format($$select status::text from tasks where id = %L$$, :'a6'), $$values ('review')$$,
  'the last one resolved puts back what the task was when it was last blocked');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';

-- deleting a task keeps its roadblocks, open (b) or resolved (a: r1, r3), off any task; a lead still cannot detach one
select throws_ok(format($$update roadblocks set task_id = null where id = %L$$, :'r1'), '42501', null, 'a roadblock is not moved off a live task');
select lives_ok(format($$delete from tasks where id = %L$$, :'b'), 'the office deletes a task with an open roadblock');
select lives_ok(format($$delete from tasks where id = %L$$, :'a'), 'and one with resolved roadblocks');
select is((select count(*)::int from roadblocks where id = :'r1' and task_id is null and status = 'resolved'), 1, 'the resolved one stays, on no task');
select is((select count(*)::int from roadblocks where reason = 'Client asked to wait' and task_id is null and status = 'open'), 1, 'the open one stays, on no task');

-- after a cancel (as O, then T)
update jobs set status = 'cancelled' where id = :'j';
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select is((select count(*)::int from roadblocks), 0, 'a cancelled job''s roadblocks leave the crew');
select is((select count(*)::int from job_files where roadblock_id is not null), 0, 'and so do their photos, the uploader''s own included');

reset role;
select * from finish();
rollback;
