begin;
create extension if not exists pgtap with schema extensions;
select plan(23);

-- Stage 4 hardening after the security review: a cancelled job hides its task guides; a supervisor leads only ACTIVE
-- jobs (on a complete one they are crew like anyone assigned); a supervisor checks in and asks for material only where
-- assigned; a task's maker cannot be forged; a guide file row names only the caller's own upload (or a published file);
-- no dollar figures in a roadblock's resolution; a tech's roadblock notice matches its roadblock, once.

-- fixtures, as postgres: O = office, T and T2 = tech, S = supervisor
\set o '00000000-0000-0000-0000-00000000000a'
\set t '00000000-0000-0000-0000-00000000000b'
\set t2 '00000000-0000-0000-0000-00000000000c'
\set s '00000000-0000-0000-0000-00000000000d'
\set ja '00000000-0000-0000-0000-0000000001a1'
\set jb '00000000-0000-0000-0000-0000000001a2'
\set ma '00000000-0000-0000-0000-0000000001b1'
\set mb '00000000-0000-0000-0000-0000000001b2'
\set ka '00000000-0000-0000-0000-0000000001c1'
insert into auth.users (id, email) values
  (:'o', 'o@example.test'), (:'t', 't@example.test'), (:'t2', 't2@example.test'), (:'s', 's@example.test');
insert into profiles (id, full_name, role) values
  (:'o', 'O', 'office'), (:'t', 'T', 'tech'), (:'t2', 'T2', 'tech'), (:'s', 'S', 'supervisor');
insert into customers (id, name) values ('00000000-0000-0000-0000-0000000000c1', 'Cust');

-- as O: three estimates accepted into jobs J (stays active), M (made complete) and K (made cancelled); a published guide
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select create_estimate('W1', '00000000-0000-0000-0000-0000000000c1', null);
select create_estimate('W2', '00000000-0000-0000-0000-0000000000c1', null);
select create_estimate('W3', '00000000-0000-0000-0000-0000000000c1', null);
select e.id as e1, s.id as sec1 from estimates e join estimate_sections s on s.version_id = e.current_version_id where e.title = 'W1' \gset
select e.id as e2, s.id as sec2 from estimates e join estimate_sections s on s.version_id = e.current_version_id where e.title = 'W2' \gset
select e.id as e3, s.id as sec3 from estimates e join estimate_sections s on s.version_id = e.current_version_id where e.title = 'W3' \gset
select accept_estimate_to_job(:'e1', '{}', 0, format('[{"section_id":"%s","material_cost_cents":0,"labour_cost_cents":0,"labour_hours":0,"overhead_cents":0,"material_sell_cents":0,"labour_sell_cents":0,"sell_cents":0}]', :'sec1')::jsonb, '[]'::jsonb);
select accept_estimate_to_job(:'e2', '{}', 0, format('[{"section_id":"%s","material_cost_cents":0,"labour_cost_cents":0,"labour_hours":0,"overhead_cents":0,"material_sell_cents":0,"labour_sell_cents":0,"sell_cents":0}]', :'sec2')::jsonb, '[]'::jsonb);
select accept_estimate_to_job(:'e3', '{}', 0, format('[{"section_id":"%s","material_cost_cents":0,"labour_cost_cents":0,"labour_hours":0,"overhead_cents":0,"material_sell_cents":0,"labour_sell_cents":0,"sell_cents":0}]', :'sec3')::jsonb, '[]'::jsonb);
select id as j from jobs where estimate_id = :'e1' \gset
select id as m from jobs where estimate_id = :'e2' \gset
select id as k from jobs where estimate_id = :'e3' \gset
select start_guide('Terminating Cat6', 'cabling') as gr \gset
select guide_id as g from guide_revisions where id = :'gr' \gset
insert into guide_files (guide_id, revision_id, kind, file_name, storage_path)
  values (:'g', :'gr', 'attachment', 'spec.pdf', 'guides/' || :'g' || '/' || :'o' || '/f0-spec.pdf');
select publish_guide_revision(:'gr');
insert into tasks (id, job_id, title) values
  (:'ja', :'j', 'Pull cable'), (:'jb', :'j', 'Site walk'), (:'ma', :'m', 'Label racks'), (:'mb', :'m', 'Test drops'),
  (:'ka', :'k', 'Mount cameras');
insert into task_assignees (task_id, job_id, user_id) values
  (:'ja', :'j', :'t'), (:'ma', :'m', :'s'), (:'mb', :'m', :'t2'), (:'ka', :'k', :'t');
insert into task_guides (task_id, job_id, guide_id) values (:'ka', :'k', :'g');

-- as T2: a daily report on M while it is live; as T: a material request with its roadblock, and a problem on J
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000c","role":"authenticated"}';
insert into daily_reports (job_id, report_date, hours, work_done) values (:'m', current_date, 4, 'Tested 10 drops');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
insert into material_requests (job_id, description, quantity) values (:'j', 'Cat6 box', 2) returning id as mr \gset
insert into roadblocks (job_id, kind, material_request_id, reason) values (:'j', 'material', :'mr', 'Out of cable');
insert into roadblocks (job_id, task_id, reason) values (:'j', :'ja', 'Ceiling is asbestos') returning id as rb \gset
-- as T: a draft guide of their own, and an edit of G with a photo nobody else may read
select start_guide('My secret draft', 'cabling') as tdr \gset
select guide_id as tg from guide_revisions where id = :'tdr' \gset
select start_guide_revision(:'g') as tr \gset
insert into guide_files (guide_id, revision_id, kind, file_name, storage_path)
  values (:'g', :'tr', 'photo', 'mine.jpg', 'guides/' || :'g' || '/' || :'t' || '/f1-mine.jpg');

reset role;
insert into closeout_signoffs (job_id, kind, not_needed, note) select :'m', k, true, 'Not needed in this test' from unnest(enum_range(null::closeout_check)) k;   -- slice 6: Complete needs a done closeout
update jobs set status = 'complete', warranty_start = current_date where id = :'m';
update jobs set status = 'cancelled' where id = :'k';
set local role authenticated;

-- 1. a cancelled job hides its task guides from the tech on that task
select is((select count(*)::int from task_guides where task_id = :'ka'), 0, 'a cancelled job hides its task guides');

-- 2. as S: on complete job M, S is crew on their own task only
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000d","role":"authenticated"}';
-- crew on a job see all its tasks (job plans show every task pin; 20261201260000)
select is((select count(*)::int from tasks where id in (:'ma', :'mb')), 2,
  'on a complete job a supervisor sees its tasks as crew, the crew''s too');
select is((select count(*)::int from task_assignees where job_id = :'m'), 1, 'and only their own assignment');
select is((select count(*)::int from daily_reports where job_id = :'m'), 0, 'and not the crew''s reports');
select throws_ok(format($$insert into tasks (job_id, title) values (%L, 'x')$$, :'m'), '42501', null,
  'adds no task to a complete job');
select throws_ok(format($$insert into task_assignees (task_id, job_id, user_id) values (%L, %L, %L)$$, :'ma', :'m', :'t'),
  '42501', null, 'assigns nobody on a complete job');
select throws_ok(format($$update tasks set title = 'x' where id = %L$$, :'ma'), '42501', null,
  'and edits their own task there like a tech: status only');
select is((select count(*)::int from tasks where job_id = :'j'), 3, 'an active job still shows a supervisor every task, the section task too');

-- 3. S is on no task of J: no check-in and no material request there
select throws_ok(format($$insert into time_entries (job_id) values (%L)$$, :'j'), '42501', null,
  'a supervisor checks in only on a job they are assigned to');
select throws_ok(format($$insert into material_requests (job_id, description, quantity) values (%L, 'x', 1)$$, :'j'), '42501', null,
  'and asks for material only there');

-- 4. a task's maker is whoever made it
insert into tasks (job_id, title, created_by) values (:'j', 'Forged', :'t');
select is((select created_by from tasks where title = 'Forged'), :'s'::uuid, 'a supervisor cannot name someone else as a task''s maker');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
insert into tasks (job_id, title, created_by) values (:'j', 'Forged by office', :'t');
select is((select created_by from tasks where title = 'Forged by office'), :'o'::uuid, 'nor can the office');

-- 5. as T2: a file row names only T2's own upload or a published file
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000c","role":"authenticated"}';
select start_guide_revision(:'g') as t2r \gset
select is((select count(*)::int from guide_files where revision_id = :'t2r'), 1, 'a new edit still copies the published files');
select throws_ok(format($$insert into guide_files (guide_id, revision_id, kind, file_name, storage_path) values (%L, %L, 'photo', 'x.jpg', %L)$$,
  :'g', :'t2r', 'guides/' || :'g' || '/' || :'t' || '/f1-mine.jpg'), '42501', null, 'a file row cannot name someone else''s upload');
select lives_ok(format($$insert into guide_files (guide_id, revision_id, kind, file_name, storage_path) values (%L, %L, 'photo', 'y.jpg', %L)$$,
  :'g', :'t2r', 'guides/' || :'g' || '/' || :'t2' || '/f2-y.jpg'), 'but names one of their own');
insert into guide_reviews (guide_id, reason, body) values (:'g', 'out_of_date', 'New jacks') returning id as rv \gset
select throws_ok(format($$insert into guide_files (guide_id, review_id, kind, file_name, storage_path) values (%L, %L, 'photo', 'x.jpg', %L)$$,
  :'g', :'rv', 'guides/' || :'g' || '/' || :'t' || '/f1-mine.jpg'), '42501', null, 'nor on a review request');
insert into guide_comments (guide_id, body) values (:'g', 'Use the punch tool') returning id as tip \gset
select throws_ok(format($$insert into guide_files (guide_id, comment_id, kind, file_name, storage_path) values (%L, %L, 'photo', 'x.jpg', %L)$$,
  :'g', :'tip', 'guides/' || :'g' || '/' || :'t' || '/f1-mine.jpg'), '42501', null, 'nor on a tip');
select is((select count(*)::int from guide_files where storage_path like '%/f1-mine.jpg'), 0, 'so someone else''s draft photo stays hidden');
select throws_ok(format($$insert into guide_revisions (guide_id, title) values (%L, 'x')$$, :'tg'), '42501', null,
  'nobody opens a draft on a guide they cannot see');

-- 6. as O: no dollar figures in a resolution; a decline with one still goes through
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select throws_ok(format($$update roadblocks set status = 'resolved', resolution_note = 'Abatement cost $ 900' where id = %L$$, :'rb'),
  '23514', null, 'no prices in a roadblock''s resolution');
update material_requests set status = 'declined', status_note = 'Over the $50 budget' where id = :'mr';
select is((select resolution_note from roadblocks where material_request_id = :'mr'), 'Declined', 'a decline with a price says Declined alone');

-- 7. as T: a roadblock notice matches its roadblock, once
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select throws_ok(format($$insert into notifications (to_leads, kind, job_id, roadblock_id) values (true, 'roadblock_raised', %L, %L)$$, :'m', :'rb'),
  '42501', null, 'a roadblock notice names the roadblock''s own job');
select throws_ok(format($$insert into notifications (to_leads, kind, job_id, roadblock_id) values (true, 'roadblock_raised', %L, %L)$$, :'j', :'rb'),
  '23505', null, 'and is sent once');

select * from finish();
rollback;
