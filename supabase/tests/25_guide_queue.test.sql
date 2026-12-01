begin;
create extension if not exists pgtap with schema extensions;
select plan(18);

-- From the field: what the crew learns waits for the leads. A tech reads none of it and adds only their own team note
-- (through their report); an item is decided, never rewritten.

-- fixtures, as postgres: O = office, T and T2 = techs on job J, S = supervisor
\set o '00000000-0000-0000-0000-00000000000a'
\set t '00000000-0000-0000-0000-00000000000b'
\set t2 '00000000-0000-0000-0000-00000000000c'
\set s '00000000-0000-0000-0000-00000000000d'
\set a '00000000-0000-0000-0000-0000000001a1'
\set b '00000000-0000-0000-0000-0000000001b1'
\set r '00000000-0000-0000-0000-0000000002a1'
\set n '00000000-0000-0000-0000-0000000004a1'
\set rep2 '00000000-0000-0000-0000-0000000005a1'
\set tip '00000000-0000-0000-0000-0000000006a1'
\set tip2 '00000000-0000-0000-0000-0000000006a2'
insert into auth.users (id, email) values
  (:'o', 'o@example.test'), (:'t', 't@example.test'), (:'t2', 't2@example.test'), (:'s', 's@example.test');
insert into profiles (id, full_name, role) values
  (:'o', 'O', 'office'), (:'t', 'T', 'tech'), (:'t2', 'T2', 'tech'), (:'s', 'S', 'supervisor');
insert into customers (id, name, company_name) values ('00000000-0000-0000-0000-0000000000c1', 'Cust', 'Cust Co');

-- as O: job J with task a (T) and b (T2); guide G published
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select create_estimate('Q1', '00000000-0000-0000-0000-0000000000c1');
select e.id as e1, s.id as gen1 from estimates e
  join estimate_sections s on s.version_id = e.current_version_id where e.title = 'Q1' \gset
select accept_estimate_to_job(:'e1', '{}', 1000,
  format('[{"section_id":"%s","material_cost_cents":0,"labour_cost_cents":0,"labour_hours":8,"overhead_cents":0,"material_sell_cents":0,"labour_sell_cents":0,"sell_cents":1000}]', :'gen1')::jsonb,
  '[]'::jsonb);
select id as j from jobs where estimate_id = :'e1' \gset
insert into tasks (id, job_id, title) values (:'a', :'j', 'Gate reader'), (:'b', :'j', 'Site walk');
insert into task_assignees (task_id, job_id, user_id) values (:'a', :'j', :'t'), (:'b', :'j', :'t2');
select start_guide('Gate readers', 'access_control') as live \gset
select publish_guide_revision(:'live');
select guide_id as g from guide_revisions where id = :'live' \gset

-- as T2: a report with no team note
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000c","role":"authenticated"}';
insert into daily_reports (id, job_id, report_date, hours, work_done) values (:'rep2', :'j', current_date, 4, 'Walked the site');

-- as T: a note, a problem on task a, two tips
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
insert into job_notes (id, job_id, body) values (:'n', :'j', 'Panel is behind the ice machine');
select report_roadblock(:'r', :'j', 'Reader has no power', :'a');
insert into guide_comments (id, guide_id, body) values (:'tip', :'g', 'Check the strike voltage first'), (:'tip2', :'g', 'Label the home run');
select lives_ok(format($$insert into daily_reports (job_id, report_date, hours, work_done, team_note)
  values (%L, current_date, 6, 'Pulled drops', 'Gate code changed to 7788')$$, :'j'), 'a tech files a report with a team note');
select is((select count(*)::int from guide_queue), 0, 'a tech reads nothing in the queue');
select throws_ok(format($$insert into guide_queue (source, job_note_id) values ('note', %L)$$, :'n'), '42501', null, 'a tech cannot fill the queue');
select throws_ok(format($$insert into guide_queue (source, daily_report_id) values ('report', %L)$$, :'rep2'), '42501', null,
  'nor with someone else''s report');

-- as O
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select is((select count(*)::int from guide_queue where source = 'report'), 1, 'a team note goes to From the field');
update roadblocks set status = 'resolved', resolution_note = 'Reset the breaker' where id = :'r';
select lives_ok(format($$insert into guide_queue (source, roadblock_id) values ('roadblock', %L)$$, :'r'), 'a lead marks a roadblock useful');
select throws_ok(format($$insert into guide_queue (source, roadblock_id) values ('roadblock', %L)$$, :'r'), '23505', null, 'once');
select throws_ok(format($$insert into guide_queue (source, job_note_id) values ('roadblock', %L)$$, :'n'), '23514', null,
  'the source matches what it points at');
select lives_ok(format($$update roadblocks set category = 'access_control', guide_id = %L where id = %L$$, :'g', :'r'),
  'a lead files a resolved roadblock under a category and a guide');
select throws_ok(format($$update roadblocks set reason = 'x' where id = %L$$, :'r'), '42501', null, 'and changes nothing else');

-- as S: send a tip to the guide
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000d","role":"authenticated"}';
update guide_comments set promoted_at = now() where id = :'tip';
select is((select count(*)::int from guide_queue where source = 'comment'), 1, 'a tip sent to the guide is in the queue');
select is((select added_by_name from guide_queue where guide_comment_id = :'tip'), 'S', 'with who sent it');
select lives_ok(format($$update guide_queue set status = 'used', guide_id = %L where guide_comment_id = %L$$, :'g', :'tip'),
  'a lead uses it for a guide');
select isnt((select decided_at from guide_queue where guide_comment_id = :'tip'), null, 'and when it was used is kept');
select throws_ok(format($$update guide_queue set source = 'note' where guide_comment_id = %L$$, :'tip'), '42501', null,
  'a queue item is not rewritten');

-- the backfill's path, as postgres with nobody signed in: the stamp keeps what was given
reset role;
set local request.jwt.claims = '';
select lives_ok(format($$insert into guide_queue (source, guide_comment_id, added_by, added_by_name) values ('comment', %L, null, 'S')$$, :'tip2'),
  'a row with no signed-in user keeps its given maker');
select is((select added_by from guide_queue where guide_comment_id = :'tip2'), null, 'no maker');
select is((select added_by_name from guide_queue where guide_comment_id = :'tip2'), 'S', 'and the given name');

select * from finish();
rollback;
