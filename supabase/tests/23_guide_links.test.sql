begin;
create extension if not exists pgtap with schema extensions;
select plan(15);

-- Guides on tasks: the leads link a published guide to catalogue items and assemblies, and a task made from an estimate
-- section gets it; a tech reads the guides on their own tasks and records "I've read it", and never reads a link.

-- fixtures, as postgres: O = office, T and T2 = techs, S = supervisor; the library (item e1, assembly a2 holding e1, item e2)
\set o '00000000-0000-0000-0000-00000000000a'
\set t '00000000-0000-0000-0000-00000000000b'
\set t2 '00000000-0000-0000-0000-00000000000c'
\set s '00000000-0000-0000-0000-00000000000d'
\set e1 '00000000-0000-0000-0000-0000000000e1'
\set e2 '00000000-0000-0000-0000-0000000000e2'
\set a2 '00000000-0000-0000-0000-0000000000a2'
insert into auth.users (id, email) values
  (:'o', 'o@example.test'), (:'t', 't@example.test'), (:'t2', 't2@example.test'), (:'s', 's@example.test');
insert into profiles (id, full_name, role) values
  (:'o', 'O', 'office'), (:'t', 'T', 'tech'), (:'t2', 'T2', 'tech'), (:'s', 'S', 'supervisor');
insert into items (id, name, unit_cost_cents) values (:'e1', 'Dome camera', 18950), (:'e2', 'Cat6 jack', 450);
insert into assemblies (id, name) values (:'a2', 'Camera drop');
insert into assembly_items (assembly_id, item_id, quantity) values (:'a2', :'e1', 1);
insert into customers (id, name) values ('00000000-0000-0000-0000-0000000000c1', 'Cust');

-- as O: four published guides' worth of fixtures (G4 has only a draft)
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select start_guide('Mounting a dome', 'cameras') as r1 \gset
select start_guide('Building a camera drop', 'cameras') as r2 \gset
select start_guide('Terminating Cat6', 'cabling') as r3 \gset
select start_guide('Not ready', 'company') as r4 \gset
select publish_guide_revision(:'r1');
select publish_guide_revision(:'r2');
select publish_guide_revision(:'r3');
select guide_id as g1 from guide_revisions where id = :'r1' \gset
select guide_id as g2 from guide_revisions where id = :'r2' \gset
select guide_id as g3 from guide_revisions where id = :'r3' \gset
select guide_id as g4 from guide_revisions where id = :'r4' \gset
insert into guide_links (guide_id, item_id) values (:'g1', :'e1');
insert into guide_links (guide_id, assembly_id) values (:'g2', :'a2');

-- as O: W1's sections: s1 (an e1 line and an a2 line), s2 (only the a2 line), s3 and s4 (an e2 line each); accepted into J
select create_estimate('W1', '00000000-0000-0000-0000-0000000000c1') as w1 \gset
select current_version_id as v1 from estimates where id = :'w1' \gset
select id as sec1 from estimate_sections where version_id = :'v1' \gset
insert into estimate_sections (id, version_id, name, sort_order) values
  ('00000000-0000-0000-0000-000000000052', :'v1', 'Drops', 2),
  ('00000000-0000-0000-0000-000000000053', :'v1', 'Jacks done', 3),
  ('00000000-0000-0000-0000-000000000054', :'v1', 'Jacks open', 4);
insert into estimate_lines (id, version_id, section_id, sort_order, item_id, description, quantity) values
  ('00000000-0000-0000-0000-0000000000b1', :'v1', :'sec1', 1, :'e1', 'Dome camera', 2),
  ('00000000-0000-0000-0000-0000000000b3', :'v1', '00000000-0000-0000-0000-000000000053', 1, :'e2', 'Cat6 jack', 4),
  ('00000000-0000-0000-0000-0000000000b4', :'v1', '00000000-0000-0000-0000-000000000054', 1, :'e2', 'Cat6 jack', 4);
insert into estimate_lines (id, version_id, section_id, sort_order, assembly_id, description, quantity) values
  ('00000000-0000-0000-0000-0000000000b2', :'v1', :'sec1', 2, :'a2', 'Camera drop', 1),
  ('00000000-0000-0000-0000-0000000000b5', :'v1', '00000000-0000-0000-0000-000000000052', 1, :'a2', 'Camera drop', 1);
insert into estimate_line_components (line_id, item_id, description, quantity_per, unit_cost_cents, labour_hours_per_unit) values
  ('00000000-0000-0000-0000-0000000000b2', :'e1', 'Dome camera', 1, 18950, 1),
  ('00000000-0000-0000-0000-0000000000b5', :'e1', 'Dome camera', 1, 18950, 1);
select accept_estimate_to_job(:'w1', '{}', 1000, (select jsonb_agg(jsonb_build_object('section_id', id, 'material_cost_cents', 0,
  'labour_cost_cents', 0, 'labour_hours', 0, 'overhead_cents', 0, 'material_sell_cents', 0, 'labour_sell_cents', 0, 'sell_cents', 250))
  from estimate_sections where version_id = :'v1'), '[]') as j \gset
select id as task1 from tasks where job_id = :'j' and section_id = :'sec1' \gset
select id as task2 from tasks where job_id = :'j' and section_id = '00000000-0000-0000-0000-000000000052' \gset
select id as task3 from tasks where job_id = :'j' and section_id = '00000000-0000-0000-0000-000000000053' \gset
select id as task4 from tasks where job_id = :'j' and section_id = '00000000-0000-0000-0000-000000000054' \gset
-- W2: one e2 line, its job cancelled. On J: T on task1, T2 on task4; task3 is Done
select create_estimate('W2', '00000000-0000-0000-0000-0000000000c1') as w2 \gset
select e.current_version_id as v2, s.id as sec5 from estimates e join estimate_sections s on s.version_id = e.current_version_id
  where e.id = :'w2' \gset
insert into estimate_lines (version_id, section_id, sort_order, item_id, description, quantity) values (:'v2', :'sec5', 1, :'e2', 'Cat6 jack', 1);
select accept_estimate_to_job(:'w2', '{}', 250, (select jsonb_agg(jsonb_build_object('section_id', id, 'material_cost_cents', 0,
  'labour_cost_cents', 0, 'labour_hours', 0, 'overhead_cents', 0, 'material_sell_cents', 0, 'labour_sell_cents', 0, 'sell_cents', 250))
  from estimate_sections where version_id = :'v2'), '[]') as j2 \gset
update jobs set status = 'cancelled' where id = :'j2';
insert into task_assignees (task_id, job_id, user_id) values (:'task1', :'j', :'t'), (:'task4', :'j', :'t2');
update tasks set status = 'done' where id = :'task3';

select results_eq(format($$select guide_id from task_guides where task_id = %L order by 1$$, :'task1'),
  format($$select unnest(array[%L, %L]::uuid[]) order by 1$$, :'g1', :'g2'),
  'a task made from a section gets the guides of its items and assemblies');
select ok(exists(select 1 from task_guides where task_id = :'task2' and guide_id = :'g1'), 'an item inside an assembly counts');

-- as S: link G3 to e2 now that the jobs exist
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000d","role":"authenticated"}';
insert into guide_links (guide_id, item_id) values (:'g3', :'e2');
reset role;
select results_eq(format($$select task_id from task_guides where guide_id = %L$$, :'g3'), format($$values (%L::uuid)$$, :'task4'),
  'a guide linked later reaches open tasks on active jobs only');
set local role authenticated;
select lives_ok(format($$update task_guides set must_read = true where task_id = %L and guide_id = %L$$, :'task1', :'g1'),
  'a supervisor marks a guide must-read');
select is((select must_read from task_guides where task_id = :'task1' and guide_id = :'g1'), true, 'and it is marked');
select throws_ok(format($$insert into guide_links (guide_id, item_id) values (%L, %L)$$, :'g4', :'e1'), '42501', null,
  'only a published guide is linked');
select throws_ok(format($$insert into task_guides (task_id, job_id, guide_id) values (%L, %L, %L)$$, :'task1', :'j', :'g4'), '42501', null,
  'or put on a task');

-- as T (on task1)
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select start_guide('My own draft', 'company') as r_t \gset
select is((select count(*)::int from task_guides), 2, 'a tech reads the guides on their own tasks');
select is((select count(*)::int from guide_links), 0, 'a tech reads no catalogue link');
select is_empty($$update task_guides set must_read = false returning task_id$$, 'a tech cannot change must-read');
select lives_ok(format($$insert into guide_reads (revision_id, guide_id) values (%L, %L)$$, :'r1', :'g1'), 'a tech records I''ve read it');
select throws_ok(format($$insert into guide_reads (revision_id, guide_id, user_id) values (%L, %L, %L)$$, :'r2', :'g2', :'t2'), '42501', null,
  'only for themselves');
select guide_id as g_t from guide_revisions where id = :'r_t' \gset
select throws_ok(format($$insert into guide_reads (revision_id, guide_id) values (%L, %L)$$, :'r_t', :'g_t'), '42501', null,
  'only a published version');

-- as T2 (on task4, not on task1)
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000c","role":"authenticated"}';
select is((select count(*)::int from task_guides where task_id = :'task1'), 0, 'not the guides of someone else''s task');
select is((select count(*)::int from task_guides), 1, 'only the guide on their own task');

reset role;
select * from finish();
rollback;
