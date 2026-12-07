begin;
create extension if not exists pgtap with schema extensions;
select plan(106);

-- fixtures, as postgres: O and O2 = office, T and T2 = tech. Generated ids are captured with \gset.
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'o@example.test'),
  ('00000000-0000-0000-0000-00000000000d', 'o2@example.test'),
  ('00000000-0000-0000-0000-00000000000b', 't@example.test'),
  ('00000000-0000-0000-0000-00000000000c', 't2@example.test');
insert into profiles (id, full_name, role) values
  ('00000000-0000-0000-0000-00000000000a', 'O', 'office'),
  ('00000000-0000-0000-0000-00000000000d', 'O2', 'office'),
  ('00000000-0000-0000-0000-00000000000b', 'T', 'tech'),
  ('00000000-0000-0000-0000-00000000000c', 'T2', 'tech');
insert into customers (id, name, company_name) values ('00000000-0000-0000-0000-0000000000c1', 'Cust', 'Cust Co');
insert into properties (id, customer_id, street1, city)
  values ('00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-0000000000c1', '1 Main St', 'Austin');
insert into items (id, name, manufacturer, part_number)
  values ('00000000-0000-0000-0000-0000000000e1', 'Dome camera', 'Axis', 'P3265');
-- B(section, sell) and M(section): format(:'b', section, sell) is a one-section baseline, format(:'m', section) one material
select '[{"section_id":"%s","material_cost_cents":0,"labour_cost_cents":0,"labour_hours":8,"overhead_cents":0,"material_sell_cents":0,"labour_sell_cents":0,"sell_cents":%s}]' as b,
       '[{"section_id":"%s","item_id":"00000000-0000-0000-0000-0000000000e1","description":"Dome camera","unit":"ea","quantity":12,"sort_order":1}]' as m \gset

-- as O
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select create_estimate('J1', '00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000f1');
select create_estimate('J2', '00000000-0000-0000-0000-0000000000c1');
select create_estimate('J3', '00000000-0000-0000-0000-0000000000c1');
select create_estimate('J4', '00000000-0000-0000-0000-0000000000c1');
select create_estimate('J5', '00000000-0000-0000-0000-0000000000c1');
select create_estimate('J6', '00000000-0000-0000-0000-0000000000c1');
select create_estimate('J7', '00000000-0000-0000-0000-0000000000c1');
select create_estimate('J8', '00000000-0000-0000-0000-0000000000c1');
select create_estimate('J9', '00000000-0000-0000-0000-0000000000c1');
insert into estimate_sections (version_id, name, sort_order, is_alternate)
  select current_version_id, 'Alt', 2, true from estimates where title in ('J1', 'J3');
select e.id as e1, e.current_version_id as v1, s.id as gen1 from estimates e
  join estimate_sections s on s.version_id = e.current_version_id and not s.is_alternate where e.title = 'J1' \gset
select e.id as e2, e.current_version_id as v2, s.id as gen2 from estimates e
  join estimate_sections s on s.version_id = e.current_version_id where e.title = 'J2' \gset
select e.id as e3, s.id as gen3 from estimates e
  join estimate_sections s on s.version_id = e.current_version_id and not s.is_alternate where e.title = 'J3' \gset
select s.id as alt3 from estimates e
  join estimate_sections s on s.version_id = e.current_version_id and s.is_alternate where e.title = 'J3' \gset
select e.id as e4, s.id as gen4 from estimates e join estimate_sections s on s.version_id = e.current_version_id where e.title = 'J4' \gset
select e.id as e5, s.id as gen5 from estimates e join estimate_sections s on s.version_id = e.current_version_id where e.title = 'J5' \gset
select e.id as e6, s.id as gen6 from estimates e join estimate_sections s on s.version_id = e.current_version_id where e.title = 'J6' \gset
select e.id as e7, s.id as gen7 from estimates e join estimate_sections s on s.version_id = e.current_version_id where e.title = 'J7' \gset
select e.id as e8, s.id as gen8 from estimates e join estimate_sections s on s.version_id = e.current_version_id where e.title = 'J8' \gset
select e.id as e9, s.id as gen9 from estimates e join estimate_sections s on s.version_id = e.current_version_id where e.title = 'J9' \gset
insert into estimate_lines (version_id, section_id, sort_order, description, quantity)
  values (:'v1', :'gen1', 1, 'Dome camera', 12);

-- as O: creation
select is(public.next_job_number(), 1001, 'with no jobs the first suggestion is 1001');
select throws_ok(format($$select create_job(%L, %L, %L)$$, :'e1', format(:'b', :'gen1', 1000), format(:'m', :'gen1')),
                 'P0001', 'estimate is not accepted');
select lives_ok(format($$select accept_estimate_to_job(%L, '{}', 1000, %L, %L)$$,
                       :'e1', format(:'b', :'gen1', 1000), format(:'m', :'gen1')));
select is((select job_number from jobs where estimate_id = :'e1'), 1001, 'with no number given the job takes the suggestion');
select id as j1 from jobs where estimate_id = :'e1' \gset
select id as t1 from tasks where job_id = :'j1' \gset
select results_eq(format($$select title, status::text, customer_name, site_address, pm_id, baseline_version_id from jobs where estimate_id = %L$$, :'e1'),
                  format($$values ('J1', 'active', 'Cust Co', '1 Main St, Austin', '00000000-0000-0000-0000-00000000000a'::uuid, %L::uuid)$$, :'v1'));
select results_eq(format($$select e.status::text, v.locked_at is not null from estimates e
                             join estimate_versions v on v.id = e.current_version_id where e.id = %L$$, :'e1'),
                  $$values ('accepted', true)$$);
select results_eq(format($$select title, status::text, section_id from tasks where job_id = %L$$, :'j1'),
                  format($$values ('General', 'todo', %L::uuid)$$, :'gen1'),
                  'one task per accepted section; the unticked alternate makes none');
select results_eq(format($$select description, manufacturer, part_number, unit, quantity, task_id from job_materials where job_id = %L$$, :'j1'),
                  format($$values ('Dome camera', 'Axis', 'P3265', 'ea', 12.0000::numeric, %L::uuid)$$, :'t1'));
select results_eq(format($$select section_name, is_alternate, sell_cents, labour_hours from job_baseline where job_id = %L$$, :'j1'),
                  $$values ('General', false, 1000::bigint, 8.0000::numeric)$$);
-- Review Focus 2: idempotent
select is(create_job(:'e1', format(:'b', :'gen1', 1000)::jsonb, format(:'m', :'gen1')::jsonb), :'j1'::uuid, 'a second call returns the same job');
select is((select count(*)::int from jobs where estimate_id = :'e1'), 1);
select is((select count(*)::int from tasks where job_id = :'j1'), 1);
-- Review Focus 2: atomic; a refused baseline accepts nothing
select throws_ok(format($$select accept_estimate_to_job(%L, '{}', 1000, %L, '[]')$$, :'e2', format(:'b', :'gen1', 1000)),
                 'P0001', 'baseline does not match the accepted sections');
select results_eq(format($$select e.status::text, v.locked_at is null from estimates e
                             join estimate_versions v on v.id = e.current_version_id where e.id = %L$$, :'e2'),
                  $$values ('draft', true)$$, 'nothing was accepted');
select throws_ok(format($$select accept_estimate_to_job(%L, '{}', 999, %L, '[]')$$, :'e2', format(:'b', :'gen2', 1000)),
                 'P0001', 'baseline does not match the accepted value');
select throws_ok(format($$select accept_estimate_to_job(%L, '{}', 1000, %L, %L)$$, :'e2', format(:'b', :'gen2', 1000), format(:'m', :'gen1')),
                 'P0001', 'material outside the accepted sections');
select throws_ok(format($$select accept_estimate_to_job(%L, array[%L::uuid], 1000, %L, '[]')$$, :'e3', :'alt3', format(:'b', :'gen3', 1000)),
                 'P0001', 'baseline does not match the accepted sections');   -- ticked alternate missing
select lives_ok(format($$select accept_estimate_to_job(%L, array[%L::uuid], 1500, %L, %L)$$, :'e3', :'alt3',
                       format(:'b', :'gen3', 1000)::jsonb || format(:'b', :'alt3', 500)::jsonb, format(:'m', :'gen3')));
select id as j3 from jobs where estimate_id = :'e3' \gset
select id as t3 from tasks where job_id = :'j3' and section_id = :'gen3' \gset
select count(*)::int as m3 from job_materials where job_id = :'j3' \gset
select is((select count(*)::int from tasks t join jobs j on j.id = t.job_id where j.estimate_id = :'e3'), 2, 'a ticked alternate becomes a task');
-- Review Focus 3: baseline frozen
select throws_ok($$update job_baseline set sell_cents = 1$$, '42501');
select throws_ok($$delete from job_baseline$$, '42501');
select throws_ok($$delete from jobs$$, '42501');
select throws_ok(format($$update jobs set job_number = 5 where id = %L$$, :'j1'), 'P0001', 'job number and baseline cannot change');
-- Review Focus 3: estimate guard
select throws_ok(format($$update estimates set status = 'draft', accepted_at = null, accepted_alternate_ids = '{}' where id = %L$$, :'e1'),
                 'P0001', 'estimate has a job');
select throws_ok(format($$select revise_estimate(%L)$$, :'e1'), 'P0001', 'estimate has a job');
insert into closeout_signoffs (job_id, kind, not_needed, note) select :'j1', k, true, 'Not needed in this test' from unnest(enum_range(null::closeout_check)) k;   -- slice 6: Complete needs a done closeout
select lives_ok(format($$update jobs set status = 'complete', warranty_start = current_date where id = %L$$, :'j1'));
select lives_ok(format($$update jobs set status = 'active' where id = %L$$, :'j1'), 'a complete job can be reopened');
select lives_ok(format($$update jobs set status = 'cancelled' where id = %L$$, :'j1'));
select lives_ok(format($$select revise_estimate(%L)$$, :'e1'), 'a cancelled job frees the estimate');
-- Review Focus 3: cancel is final (otherwise the old baseline could be reattached to the new version)
select throws_ok(format($$update jobs set status = 'active' where id = %L$$, :'j1'), 'P0001', 'a cancelled job cannot be reopened');
select throws_ok(format($$update jobs set status = 'complete' where id = %L$$, :'j1'), 'P0001', 'a cancelled job cannot be reopened');
select e.current_version_id as v1b, s.id as gen1b from estimates e
  join estimate_sections s on s.version_id = e.current_version_id and not s.is_alternate where e.id = :'e1' \gset
select lives_ok(format($$select accept_estimate_to_job(%L, '{}', 1000, %L, '[]')$$, :'e1', format(:'b', :'gen1b', 1000)));
select is((select count(*)::int from jobs where estimate_id = :'e1'), 2, 're-accepting makes a second job');
select isnt((select job_number from jobs where estimate_id = :'e1' and status <> 'cancelled'),
            (select job_number from jobs where id = :'j1'), 'with a new number');
select is((select baseline_version_id from jobs where estimate_id = :'e1' and status <> 'cancelled'), :'v1b'::uuid,
          'and its baseline is the version just accepted');
select throws_ok(format($$insert into jobs (job_number, estimate_id, baseline_version_id, customer_id)
                            values (9999, %L, %L, '00000000-0000-0000-0000-0000000000c1')$$, :'e1', :'v1b'), '23505');   -- one live job per estimate
-- Review Focus 2: job number. By now the jobs are 1001 (j1, cancelled), 1002 (e3) and 1003 (e1 again); every refused call above took nothing
select is(public.next_job_number(), 1004, 'one past the highest number; refused acceptances left no gap');
select is(public.next_job_number(), 1004, 'asking again gives the same number: a suggestion takes nothing');
select throws_ok(format($$select accept_estimate_to_job(%L, '{}', 1000, %L, '[]', 1001)$$, :'e4', format(:'b', :'gen4', 1000)),
                 'P0001', 'job number is already in use', 'a cancelled job keeps its number');
select throws_ok(format($$select accept_estimate_to_job(%L, '{}', 1000, %L, '[]', 1003)$$, :'e4', format(:'b', :'gen4', 1000)),
                 'P0001', 'job number is already in use', 'a live job''s number is refused');
select results_eq(format($$select status::text from estimates where id = %L$$, :'e4'), $$values ('draft')$$, 'a refused number accepts nothing');
select throws_ok(format($$select accept_estimate_to_job(%L, '{}', 1000, %L, '[]', 0)$$, :'e4', format(:'b', :'gen4', 1000)),
                 'P0001', 'job number must be a whole number from 1 to 999999');
select throws_ok(format($$select accept_estimate_to_job(%L, '{}', 1000, %L, '[]', -5)$$, :'e4', format(:'b', :'gen4', 1000)),
                 'P0001', 'job number must be a whole number from 1 to 999999');
select throws_ok(format($$select accept_estimate_to_job(%L, '{}', 1000, %L, '[]', 1000000)$$, :'e4', format(:'b', :'gen4', 1000)),
                 'P0001', 'job number must be a whole number from 1 to 999999');
select lives_ok(format($$select accept_estimate_to_job(%L, '{}', 1000, %L, '[]', 2500)$$, :'e4', format(:'b', :'gen4', 1000)),
                'a typed number above the run');
select is((select job_number from jobs where estimate_id = :'e4'), 2500);
select is(public.next_job_number(), 2501, 'a typed number pushes later suggestions past it');
select lives_ok(format($$select accept_estimate_to_job(%L, '{}', 1000, %L, '[]', 7)$$, :'e5', format(:'b', :'gen5', 1000)),
                'a typed number below the run (a job numbered elsewhere)');
select is(public.next_job_number(), 2501, 'a low typed number does not pull suggestions back');
-- two office users were shown the same suggestion, 2501. As O:
select lives_ok(format($$select accept_estimate_to_job(%L, '{}', 1000, %L, '[]', 2501)$$, :'e6', format(:'b', :'gen6', 1000)));
-- as O2 (the loser):
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000d","role":"authenticated"}';
select throws_ok(format($$select accept_estimate_to_job(%L, '{}', 1000, %L, '[]', 2501)$$, :'e7', format(:'b', :'gen7', 1000)),
                 'P0001', 'job number is already in use');
select results_eq(format($$select status::text from estimates where id = %L$$, :'e7'), $$values ('draft')$$, 'the loser''s estimate is not accepted');
select is(public.next_job_number(), 2502, 'and the loser is offered a fresh number');
select lives_ok(format($$select accept_estimate_to_job(%L, '{}', 1000, %L, '[]', 2502)$$, :'e7', format(:'b', :'gen7', 1000)));
-- as O: no number given, after typed ones
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select lives_ok(format($$select accept_estimate_to_job(%L, '{}', 1000, %L, '[]')$$, :'e8', format(:'b', :'gen8', 1000)));
select is((select job_number from jobs where estimate_id = :'e8'), 2503);
-- the Create job path (an estimate accepted with no job)
select accept_estimate(:'e9', '{}', 1000);
select throws_ok(format($$select create_job(%L, %L, '[]', 2500)$$, :'e9', format(:'b', :'gen9', 1000)), 'P0001', 'job number is already in use');
select is((select count(*)::int from jobs where estimate_id = :'e9'), 0);
select lives_ok(format($$select create_job(%L, %L, '[]', 3000)$$, :'e9', format(:'b', :'gen9', 1000)));
select id as j9 from jobs where estimate_id = :'e9' \gset
select is(create_job(:'e9', format(:'b', :'gen9', 1000)::jsonb, '[]', 4000), :'j9'::uuid, 'a second call returns the same job');
select is((select job_number from jobs where id = :'j9'), 3000, 'and does not renumber it');
-- in the database, not only in the function: a direct insert (e2 has no job, so only the number can be at fault)
select throws_ok(format($$insert into jobs (job_number, estimate_id, baseline_version_id, customer_id)
                            values (2500, %L, %L, '00000000-0000-0000-0000-0000000000c1')$$, :'e2', :'v2'), '23P01');
select throws_ok(format($$insert into jobs (job_number, estimate_id, baseline_version_id, customer_id)
                            values (0, %L, %L, '00000000-0000-0000-0000-0000000000c1')$$, :'e2', :'v2'), '23514');
select throws_ok(format($$insert into jobs (job_number, estimate_id, baseline_version_id, customer_id)
                            values (1000000, %L, %L, '00000000-0000-0000-0000-0000000000c1')$$, :'e2', :'v2'), '23514');
-- tasks, as O. HAND = 00000000-0000-0000-0000-0000000000d1
select throws_ok(format($$insert into tasks (job_id, title) values (%L, '  ')$$, :'j3'), '23514');
select lives_ok(format($$insert into tasks (id, job_id, title) values ('00000000-0000-0000-0000-0000000000d1', %L, 'Walkthrough')$$, :'j3'));
delete from tasks where job_id = :'j3' and section_id is not null;
select is((select count(*)::int from tasks where job_id = :'j3'), 3, 'section tasks cannot be deleted');
select lives_ok(format($$insert into task_assignees (task_id, job_id, user_id) values (%L, %L, '00000000-0000-0000-0000-00000000000b')$$, :'t3', :'j3'));
select lives_ok(format($$insert into task_assignees (task_id, job_id, user_id) values (%L, %L, '00000000-0000-0000-0000-00000000000b')
                           on conflict (task_id, user_id) do nothing$$, :'t3', :'j3'),
                'assigning twice is harmless and needs no update right');
select throws_ok(format($$insert into task_assignees (task_id, job_id, user_id) values (%L, %L, '00000000-0000-0000-0000-00000000000b')
                            on conflict (task_id, user_id) do update set job_id = excluded.job_id$$, :'t3', :'j3'),
                 '42501');   -- what a plain supabase-js upsert sends
-- T2, not T: T already holds this task, and the primary key would answer before the foreign key
select throws_ok(format($$insert into task_assignees (task_id, job_id, user_id) values (%L, %L, '00000000-0000-0000-0000-00000000000c')$$, :'t3', :'j1'),
                 '23503');   -- task and job must match

-- as T (assigned to one of j3's three tasks)
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select results_eq('select id from jobs', format($$values (%L::uuid)$$, :'j3'), 'a tech sees only jobs they have a task on');
-- every task of that job (job plans show every task pin; 20261201260000), none of another job's
select results_eq('select job_id, count(*)::int from tasks group by job_id', format($$values (%L::uuid, 3)$$, :'j3'), 'and only that job''s tasks');
select is((select count(*)::int from job_materials), :m3, 'a tech sees the materials of their job and no other');
select is_empty('select * from job_baseline');
select is_empty('select * from estimates');
select is_empty('select * from estimate_lines');
select is_empty('select * from estimate_sections');
select throws_ok(format($$insert into tasks (job_id, title) values (%L, 'x')$$, :'j3'), '42501');
select throws_ok(format($$insert into task_assignees (task_id, job_id, user_id)
                            values ('00000000-0000-0000-0000-0000000000d1', %L, '00000000-0000-0000-0000-00000000000b')$$, :'j3'), '42501');
select throws_ok(format($$update tasks set title = 'x' where id = %L$$, :'t3'), '42501', 'techs can only change a task''s status');
select lives_ok(format($$update tasks set status = 'in_progress' where id = %L$$, :'t3'));
select throws_ok(format($$update tasks set status = 'done' where id = %L$$, :'t3'),
                 '42501', 'techs can only set In progress, Blocked or Ready for review');
update tasks set status = 'blocked' where id = '00000000-0000-0000-0000-0000000000d1';   -- not assigned: zero rows
update jobs set title = 'x';                                                             -- zero rows
select throws_ok(format($$select create_job(%L, %L, '[]')$$, :'e2', format(:'b', :'gen2', 1000)), '42501');
select throws_ok(format($$select accept_estimate_to_job(%L, '{}', 1000, %L, '[]')$$, :'e2', format(:'b', :'gen2', 1000)), '42501');
select throws_ok('select public.next_job_number()', '42501', 'office only');

-- as O
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select is((select status::text from tasks where id = '00000000-0000-0000-0000-0000000000d1'), 'todo', 'a tech cannot touch a task that is not theirs');
select is((select title from jobs where id = :'j3'), 'J3');
update tasks set status = 'done' where id = :'t3';

-- as T
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select throws_ok(format($$update tasks set status = 'in_progress' where id = %L$$, :'t3'), '42501', 'this task is done');

-- as T2 (assigned to nothing)
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000c","role":"authenticated"}';
select is_empty('select * from jobs');
select is_empty('select * from tasks');
select is_empty('select * from job_materials');
select is_empty('select * from task_assignees');

-- Review Focus 5: as O, unassign T; as T
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
delete from task_assignees where user_id = '00000000-0000-0000-0000-00000000000b';
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select is_empty('select * from jobs', 'unassigning removes access at once');
select is_empty('select * from job_materials');
-- Review Focus 5: as O, assign T again; as T
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
insert into task_assignees (task_id, job_id, user_id) values (:'t3', :'j3', '00000000-0000-0000-0000-00000000000b');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select isnt_empty('select * from jobs');
-- as O: cancel the job; as T
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
update jobs set status = 'cancelled' where id = :'j3';
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select is_empty('select * from jobs', 'a cancelled job disappears from the crew');
select is_empty('select * from job_materials');
select is_empty('select * from tasks', 'and so do its tasks');
-- t3 is done, so a visible t3 would throw 'this task is done': living proves zero rows; proved by value as O below
select lives_ok(format($$update tasks set status = 'in_progress' where id = %L$$, :'t3'), 'a cancelled job''s task cannot be changed');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select is((select status::text from tasks where id = :'t3'), 'done');

-- as anon
set local role anon;
select throws_ok('select * from jobs', '42501');
select throws_ok('select * from tasks', '42501');
select throws_ok('select * from job_materials', '42501');
select throws_ok('select * from job_baseline', '42501');
select throws_ok('select public.next_job_number()', '42501');

select * from finish();
rollback;
