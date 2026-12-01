begin;
create extension if not exists pgtap with schema extensions;
select plan(57);

-- fixtures, as postgres: O and O2 = office, T = tech. Generated ids are captured with \gset.
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'o@example.test'),
  ('00000000-0000-0000-0000-00000000000d', 'o2@example.test'),
  ('00000000-0000-0000-0000-00000000000b', 't@example.test');
insert into profiles (id, full_name, role) values
  ('00000000-0000-0000-0000-00000000000a', 'O', 'office'),
  ('00000000-0000-0000-0000-00000000000d', 'O2', 'office'),
  ('00000000-0000-0000-0000-00000000000b', 'T', 'tech');
insert into customers (id, name) values
  ('00000000-0000-0000-0000-0000000000c1', 'Cust'),
  ('00000000-0000-0000-0000-0000000000c2', 'Other');
insert into properties (id, customer_id, street1)
  values ('00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-0000000000c1', '1 Main St');
insert into items (id, name) values ('00000000-0000-0000-0000-0000000000e1', 'Dome camera');
-- B(section, sell), M(section) as in 10_jobs; PH(est, sell, baseline) and PHM(est, sell, baseline, materials) are one phase of p_phases
select '[{"section_id":"%s","material_cost_cents":0,"labour_cost_cents":0,"labour_hours":8,"overhead_cents":0,"material_sell_cents":0,"labour_sell_cents":0,"sell_cents":%s}]' as b,
       '[{"section_id":"%s","item_id":"00000000-0000-0000-0000-0000000000e1","description":"Dome camera","unit":"ea","quantity":12,"sort_order":1}]' as m,
       '{"estimate_id":"%s","alternate_ids":[],"value_cents":%s,"baseline":%s,"materials":[]}' as ph,
       '{"estimate_id":"%s","alternate_ids":[],"value_cents":%s,"baseline":%s,"materials":%s}' as phm \gset

-- as O
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select create_project('P', '00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000f1');
select create_project('Q', '00000000-0000-0000-0000-0000000000c1');
select create_project('R', '00000000-0000-0000-0000-0000000000c1');
select create_project('U', '00000000-0000-0000-0000-0000000000c1');
select create_project('V', '00000000-0000-0000-0000-0000000000c1');
select create_project('W', '00000000-0000-0000-0000-0000000000c1');
select create_project('X', '00000000-0000-0000-0000-0000000000c1');
select id as "P" from estimates where title = 'P' \gset
select id as "Q" from estimates where title = 'Q' \gset
select id as "R" from estimates where title = 'R' \gset
select id as "U" from estimates where title = 'U' \gset
select id as "V" from estimates where title = 'V' \gset
select id as "W" from estimates where title = 'W' \gset
select id as "X" from estimates where title = 'X' \gset
select add_phase(:'P', 'p1');  select add_phase(:'P', 'p2');  select add_phase(:'P', 'p3');
select add_phase(:'Q', 'q1');  select add_phase(:'Q', 'q2');
select add_phase(:'R', 'r1');
select add_phase(:'U', 'u1');  select add_phase(:'U', 'u2');
select add_phase(:'V', 'v1');
select add_phase(:'W', 'w1');  select add_phase(:'W', 'w2');
select add_phase(:'X', 'x1');
select create_estimate('s1', '00000000-0000-0000-0000-0000000000c1');
select create_estimate('s2', '00000000-0000-0000-0000-0000000000c1');
update estimates set status = 'declined' where title in ('w1', 'x1');
insert into estimate_sections (version_id, name, sort_order, is_alternate)
  select current_version_id, 'Alt', 2, true from estimates where title = 'v1';
select e.id as p1, s.id as g_p1 from estimates e join estimate_sections s on s.version_id = e.current_version_id where e.title = 'p1' \gset
select e.id as p2, s.id as g_p2 from estimates e join estimate_sections s on s.version_id = e.current_version_id where e.title = 'p2' \gset
select e.id as p3, e.current_version_id as vp3 from estimates e where e.title = 'p3' \gset
select e.id as q1, s.id as g_q1 from estimates e join estimate_sections s on s.version_id = e.current_version_id where e.title = 'q1' \gset
select e.id as q2, s.id as g_q2 from estimates e join estimate_sections s on s.version_id = e.current_version_id where e.title = 'q2' \gset
select e.id as r1, s.id as g_r1 from estimates e join estimate_sections s on s.version_id = e.current_version_id where e.title = 'r1' \gset
select e.id as u1, s.id as g_u1 from estimates e join estimate_sections s on s.version_id = e.current_version_id where e.title = 'u1' \gset
select e.id as u2, s.id as g_u2 from estimates e join estimate_sections s on s.version_id = e.current_version_id where e.title = 'u2' \gset
select e.id as v1, s.id as g_v1 from estimates e
  join estimate_sections s on s.version_id = e.current_version_id and not s.is_alternate where e.title = 'v1' \gset
select s.id as alt_v1 from estimates e
  join estimate_sections s on s.version_id = e.current_version_id and s.is_alternate where e.title = 'v1' \gset
select e.id as w1 from estimates e where e.title = 'w1' \gset
select e.id as w2, s.id as g_w2 from estimates e join estimate_sections s on s.version_id = e.current_version_id where e.title = 'w2' \gset
select e.id as s1, s.id as g_s1 from estimates e join estimate_sections s on s.version_id = e.current_version_id where e.title = 's1' \gset
select e.id as s2, e.current_version_id as vs2 from estimates e where e.title = 's2' \gset
-- the two-phase payloads used more than once
select format('[%s,%s]', format(:'ph', :'q1', 1000, format(:'b', :'g_q1', 1000)), format(:'ph', :'q2', 1000, format(:'b', :'g_q2', 1000))) as q_both,
       format('[%s,%s]', format(:'ph', :'u1', 1000, format(:'b', :'g_u1', 1000)), format(:'ph', :'u2', 1000, format(:'b', :'g_u2', 1000))) as u_both \gset

-- Review Focus 2: number
select lives_ok(format($$select accept_estimate_to_job(%L, '{}', 1000, %L, %L, 1500)$$, :'p2', format(:'b', :'g_p2', 1000), format(:'m', :'g_p2')),
                'phase 2 is accepted first, with a typed number');
select results_eq(format($$select job_number, phase_no, project_estimate_id from jobs where estimate_id = %L$$, :'p2'),
                  format($$values (1500, 2, %L::uuid)$$, :'P'), 'it is J-1500-2: the phase number, not the order of acceptance');
select lives_ok(format($$select accept_estimate_to_job(%L, '{}', 1000, %L, '[]')$$, :'p1', format(:'b', :'g_p1', 1000)));
select results_eq(format($$select job_number, phase_no from jobs where estimate_id = %L$$, :'p1'), $$values (1500, 1)$$,
                  'a later phase reuses the project''s number without being told it');
select throws_ok(format($$select accept_estimate_to_job(%L, '{}', 1000, %L, '[]', 1600)$$, :'p3',
                        format(:'b', (select id from estimate_sections where version_id = :'vp3'), 1000)),
                 'P0001', 'this project already has a job number');
select results_eq(format($$select status::text from estimates where id = %L$$, :'p3'), $$values ('draft')$$, 'and nothing was accepted');
select throws_ok(format($$select accept_estimate_to_job(%L, '{}', 1000, %L, '[]', 1500)$$, :'s1', format(:'b', :'g_s1', 1000)),
                 'P0001', 'job number is already in use', 'a stand-alone job cannot take a project''s number');
select throws_ok(format($$select accept_estimate_to_job(%L, '{}', 1000, %L, '[]', 1500)$$, :'q1', format(:'b', :'g_q1', 1000)),
                 'P0001', 'job number is already in use', 'nor can another project');
select is(public.next_job_number(), 1501, 'the suggestion is still one past the highest number');
select lives_ok(format($$select accept_estimate_to_job(%L, '{}', 1000, %L, '[]')$$, :'s1', format(:'b', :'g_s1', 1000)));   -- takes 1501
select results_eq(format($$select job_number, phase_no, project_estimate_id from jobs where estimate_id = %L$$, :'s1'),
                  $$values (1501, null::int, null::uuid)$$, 'a single job stays plain J-1501');
select throws_ok(format($$select accept_estimate_to_job(%L, '{}', 1000, %L, '[]', 1501)$$, :'q1', format(:'b', :'g_q1', 1000)),
                 'P0001', 'job number is already in use', 'a project cannot take a stand-alone job''s number');
-- in the table, not only in the function
select throws_ok(format($$insert into jobs (job_number, estimate_id, baseline_version_id, customer_id)
                            values (1500, %L, %L, '00000000-0000-0000-0000-0000000000c1')$$, :'s2', :'vs2'), '23P01');
-- the stamp: these two inserts fail on the exclusion constraints only because the trigger set the project columns from the estimate
select throws_ok(format($$insert into jobs (job_number, estimate_id, baseline_version_id, customer_id)
                            values (1777, %L, %L, '00000000-0000-0000-0000-0000000000c1')$$, :'p3', :'vp3'), '23P01', null,
                 'a phase''s job belongs to its project even when the insert does not say so: a project cannot hold two numbers');
select throws_ok(format($$insert into jobs (job_number, estimate_id, baseline_version_id, customer_id, project_estimate_id, phase_no)
                            values (1500, %L, %L, '00000000-0000-0000-0000-0000000000c1', %L, 2)$$, :'s2', :'vs2', :'P'), '23P01', null,
                 'typed project columns are ignored: s2 is stand-alone, so it cannot ride on P''s number');   -- unstamped, this would be 23505 (phase 2 is live)
-- the stamp, positively (nothing else can fail here: (1500, 3) is free and p3 has no job)
select lives_ok(format($$insert into jobs (job_number, estimate_id, baseline_version_id, customer_id, phase_no)
                           values (1500, %L, %L, '00000000-0000-0000-0000-0000000000c1', 9)$$, :'p3', :'vp3'));
select results_eq(format($$select job_number, phase_no, project_estimate_id from jobs where estimate_id = %L$$, :'p3'),
                  format($$values (1500, 3, %L::uuid)$$, :'P'), 'a direct insert for phase 3 becomes J-1500-3 whatever it typed');
update jobs set status = 'cancelled' where estimate_id = :'p3';   -- tidy up; p3 is not used again
select throws_ok(format($$update jobs set phase_no = 9 where estimate_id = %L$$, :'p1'), 'P0001', 'job number and baseline cannot change');

-- Review Focus 4: phases are independent
select lives_ok(format($$update jobs set status = 'cancelled' where estimate_id = %L$$, :'p2'));
select results_eq(format($$select status::text, (select count(*)::int from tasks t where t.job_id = j.id),
                                  (select count(*)::int from job_baseline b where b.job_id = j.id) from jobs j where estimate_id = %L$$, :'p1'),
                  $$values ('active', 1, 1)$$, 'cancelling phase 2 leaves phase 1''s job, task and baseline alone');
select throws_ok(format($$select revise_estimate(%L)$$, :'p1'), 'P0001', 'estimate has a job');
select lives_ok(format($$select revise_estimate(%L)$$, :'p2'), 'the cancelled phase can be revised');
select s.id as g_p2b from estimates e join estimate_sections s on s.version_id = e.current_version_id where e.id = :'p2' \gset
select lives_ok(format($$select accept_estimate_to_job(%L, '{}', 1000, %L, '[]')$$, :'p2', format(:'b', :'g_p2b', 1000)));
-- created_at is the transaction's start for every row here, so the cancelled one is put first by status
select results_eq(format($$select job_number, phase_no, status::text from jobs where estimate_id = %L order by status = 'active'$$, :'p2'),
                  $$values (1500, 2, 'cancelled'), (1500, 2, 'active')$$, 'the re-accepted phase is J-1500-2 again');
select throws_ok(format($$update jobs set status = 'active' where estimate_id = %L and status = 'cancelled'$$, :'p2'),
                 'P0001', 'a cancelled job cannot be reopened');
-- a project keeps its number when its only job is cancelled
select lives_ok(format($$select accept_estimate_to_job(%L, '{}', 1000, %L, '[]', 1800)$$, :'r1', format(:'b', :'g_r1', 1000)));
update jobs set status = 'cancelled' where estimate_id = :'r1';
select lives_ok(format($$select revise_estimate(%L)$$, :'r1'));
select s.id as g_r1b from estimates e join estimate_sections s on s.version_id = e.current_version_id where e.id = :'r1' \gset
select throws_ok(format($$select accept_estimate_to_job(%L, '{}', 1000, %L, '[]', 1900)$$, :'r1', format(:'b', :'g_r1b', 1000)),
                 'P0001', 'this project already has a job number');
select lives_ok(format($$select accept_estimate_to_job(%L, '{}', 1000, %L, '[]')$$, :'r1', format(:'b', :'g_r1b', 1000)));
select is((select job_number from jobs where estimate_id = :'r1' and status = 'active'), 1800);

-- Review Focus 3: whole project, all-or-nothing
select throws_ok(format($$select accept_project_to_jobs(%L, %L, 1700)$$, :'Q',
                        format('[%s]', format(:'ph', :'q1', 1000, format(:'b', :'g_q1', 1000)))),
                 'P0001', 'phases do not match the project''s open phases');
select throws_ok(format($$select accept_project_to_jobs(%L, %L, 1700)$$, :'Q',
                        format('[%s,%s]', format(:'ph', :'q1', 1000, format(:'b', :'g_q1', 1000)), format(:'ph', :'q2', 999, format(:'b', :'g_q2', 1000)))),
                 'P0001', 'baseline does not match the accepted value');
select results_eq(format($$select status::text from estimates where parent_estimate_id = %L order by phase_no$$, :'Q'),
                  $$values ('draft'), ('draft')$$, 'phase 2 failed, so phase 1 was not accepted either');
select is((select count(*)::int from jobs where project_estimate_id = :'Q'), 0, 'and no job exists');
select throws_ok(format($$select accept_project_to_jobs(%L, %L, 1500)$$, :'U', :'u_both'), 'P0001', 'job number is already in use');
select is((select count(*)::int from estimates where parent_estimate_id = :'U' and status = 'accepted'), 0);
select is(array_length(accept_project_to_jobs(:'Q',
            format('[%s,%s]', format(:'phm', :'q2', 500, format(:'b', :'g_q2', 500), format(:'m', :'g_q2')),
                              format(:'ph', :'q1', 1000, format(:'b', :'g_q1', 1000)))::jsonb, 1700), 1),
          2, 'the payload may come in any order');
select results_eq(format($$select job_number, phase_no from jobs where project_estimate_id = %L order by phase_no$$, :'Q'),
                  $$values (1700, 1), (1700, 2)$$);
select results_eq(format($$select status::text, value_cents from estimates where parent_estimate_id = %L order by phase_no$$, :'Q'),
                  $$values ('accepted', 1000::bigint), ('accepted', 500::bigint)$$);
select results_eq(format($$select j.job_number, j.phase_no, (select sum(sell_cents)::bigint from job_baseline b where b.job_id = j.id),
                                  (select count(*)::int from tasks t where t.job_id = j.id),
                                  (select count(*)::int from job_materials m where m.job_id = j.id)
                           from jobs j where j.project_estimate_id = %L order by j.phase_no$$, :'Q'),
                  $$values (1700, 1, 1000::bigint, 1, 0), (1700, 2, 500::bigint, 1, 1)$$,
                  'each phase has its own frozen baseline, task and material list, on its own job');
-- alternates travel per phase through the jsonb payload
select lives_ok(format($$select accept_project_to_jobs(%L, %L)$$, :'V',
                       format('[{"estimate_id":"%s","alternate_ids":["%s"],"value_cents":1500,"baseline":%s,"materials":[]}]', :'v1', :'alt_v1',
                              (format(:'b', :'g_v1', 1000)::jsonb || format(:'b', :'alt_v1', 500)::jsonb)::text)));
select results_eq(format($$select accepted_alternate_ids from estimates where id = %L$$, :'v1'),
                  format($$values (array[%L::uuid])$$, :'alt_v1'), 'the ticked alternate is recorded on its phase');
select results_eq(format($$select is_alternate, sell_cents from job_baseline b join jobs j on j.id = b.job_id
                           where j.estimate_id = %L order by is_alternate$$, :'v1'),
                  $$values (false, 1000::bigint), (true, 500::bigint)$$, 'and is in that phase job''s baseline');
select throws_ok(format($$select accept_project_to_jobs(%L, '[]')$$, :'Q'), 'P0001', 'project has no open phase');
select lives_ok(format($$select accept_project_to_jobs(%L, %L)$$, :'W', format('[%s]', format(:'ph', :'w2', 1000, format(:'b', :'g_w2', 1000)))),
                'a declined phase is left out; no number given takes the suggestion');
select results_eq(format($$select status::text from estimates where id = %L$$, :'w1'), $$values ('declined')$$);
select throws_ok(format($$select accept_project_to_jobs(%L, '[]')$$, :'X'), 'P0001', 'project has no open phase');
select throws_ok(format($$select accept_project_to_jobs(%L, '[]')$$, :'s2'), 'P0001', 'project not found');
select throws_ok(format($$update estimates set customer_id = '00000000-0000-0000-0000-0000000000c2' where id = %L$$, :'u2'),
                 'P0001', 'a phase takes its customer and site from its project');
-- two office users, two first phases of one project at once (played in order, as in 10_jobs): as O u1 with 2100, then as O2
select lives_ok(format($$select accept_estimate_to_job(%L, '{}', 1000, %L, '[]', 2100)$$, :'u1', format(:'b', :'g_u1', 1000)));
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000d","role":"authenticated"}';
select throws_ok(format($$select accept_estimate_to_job(%L, '{}', 1000, %L, '[]', 2200)$$, :'u2', format(:'b', :'g_u2', 1000)),
                 'P0001', 'this project already has a job number');
select lives_ok(format($$select accept_estimate_to_job(%L, '{}', 1000, %L, '[]', 2100)$$, :'u2', format(:'b', :'g_u2', 1000)),
                'sending the project''s own number is fine');

-- as O: assign T to the task of Q's phase 2 job
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
insert into task_assignees (task_id, job_id, user_id)
  select t.id, j.id, '00000000-0000-0000-0000-00000000000b' from jobs j join tasks t on t.job_id = j.id
  where j.project_estimate_id = :'Q' and j.phase_no = 2;
-- as T
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select results_eq('select job_number, phase_no from jobs', $$values (1700, 2)$$, 'a tech sees the phase job they are on and no other phase');
select is_empty('select * from job_baseline');
select is_empty('select * from estimates');
select throws_ok(format($$select accept_project_to_jobs(%L, '[]')$$, :'Q'), '42501');
-- as anon
set local role anon;
select throws_ok(format($$select accept_project_to_jobs(%L, '[]')$$, :'Q'), '42501');

select * from finish();
rollback;
