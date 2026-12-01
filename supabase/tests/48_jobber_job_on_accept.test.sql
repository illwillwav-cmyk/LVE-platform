begin;
create extension if not exists pgtap with schema extensions;
select plan(13);

-- Accepting an estimate (or a project) with a Jobber job picked: the job takes its number and link.
insert into auth.users (id, email) values ('00000000-0000-0000-0000-00000000000a', 'o@example.test');
insert into profiles (id, full_name, role) values ('00000000-0000-0000-0000-00000000000a', 'O', 'office');
insert into customers (id, name) values
  ('00000000-0000-0000-0000-0000000000c1', 'Cust'), ('00000000-0000-0000-0000-0000000000c2', 'Other');
insert into jobber_jobs (jobber_id, job_number, customer_id, title) values
  ('jj-2297', 2297, '00000000-0000-0000-0000-0000000000c1', 'A'),
  ('jj-2298', 2298, '00000000-0000-0000-0000-0000000000c1', 'B'),
  ('jj-2299', 2299, '00000000-0000-0000-0000-0000000000c1', 'C'),
  ('jj-2300', 2300, '00000000-0000-0000-0000-0000000000c2', 'D');
select '[{"section_id":"%s","material_cost_cents":0,"labour_cost_cents":0,"labour_hours":8,"overhead_cents":0,"material_sell_cents":0,"labour_sell_cents":0,"sell_cents":1000}]' as b,
       '{"estimate_id":"%s","alternate_ids":[],"value_cents":1000,"baseline":%s,"materials":[]}' as ph \gset

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select create_estimate('e1', '00000000-0000-0000-0000-0000000000c1');
select create_estimate('e2', '00000000-0000-0000-0000-0000000000c1');
select create_project('P', '00000000-0000-0000-0000-0000000000c1');
select id as "P" from estimates where title = 'P' \gset
select add_phase(:'P', 'p1');  select add_phase(:'P', 'p2');
select e.id as e1, s.id as g1 from estimates e join estimate_sections s on s.version_id = e.current_version_id where e.title = 'e1' \gset
select e.id as e2, s.id as g2 from estimates e join estimate_sections s on s.version_id = e.current_version_id where e.title = 'e2' \gset
select e.id as p1, s.id as gp1 from estimates e join estimate_sections s on s.version_id = e.current_version_id where e.title = 'p1' \gset
select e.id as p2, s.id as gp2 from estimates e join estimate_sections s on s.version_id = e.current_version_id where e.title = 'p2' \gset

select is(count(*)::int, 1, 'one accept_estimate_to_job') from pg_proc where proname = 'accept_estimate_to_job';
select is(count(*)::int, 1, 'one accept_project_to_jobs') from pg_proc where proname = 'accept_project_to_jobs';
select is(count(*)::int, 1, 'one create_job') from pg_proc where proname = 'create_job';

select throws_ok(format($$select accept_estimate_to_job(%L, '{}', 1000, %L, '[]', null, 'nope')$$, :'e1', format(:'b', :'g1')),
                 'P0001', 'no such Jobber job');
select throws_ok(format($$select accept_estimate_to_job(%L, '{}', 1000, %L, '[]', null, 'jj-2300')$$, :'e1', format(:'b', :'g1')),
                 'P0001', 'that Jobber job belongs to another customer');
select throws_ok(format($$select accept_estimate_to_job(%L, '{}', 1000, %L, '[]', 1234, 'jj-2298')$$, :'e1', format(:'b', :'g1')),
                 'P0001', 'job number does not match Jobber job #2298');
select throws_ok(format($$select accept_estimate_to_job(%L, '{}', 1000, %L, '[]', 2297)$$, :'e1', format(:'b', :'g1')),
                 'P0001', 'job number belongs to Jobber job #2297', 'a typed Jobber number without the link is refused');
select is((select status::text from estimates where id = :'e1'), 'draft', 'a refusal accepts nothing');

select lives_ok(format($$select accept_estimate_to_job(%L, '{}', 1000, %L, '[]', null, 'jj-2298')$$, :'e1', format(:'b', :'g1')));
select results_eq(format($$select job_number, jobber_job_id from jobs where estimate_id = %L$$, :'e1'), $$values (2298, 'jj-2298')$$,
                  'the job is J-2298 and linked');
select throws_ok(format($$select accept_estimate_to_job(%L, '{}', 1000, %L, '[]', null, 'jj-2298')$$, :'e2', format(:'b', :'g2')),
                 'P0001', 'that Jobber job already has an LVE job');

select lives_ok(format($$select accept_project_to_jobs(%L, %L, null, 'jj-2299')$$, :'P',
  format('[%s,%s]', format(:'ph', :'p1', format(:'b', :'gp1')), format(:'ph', :'p2', format(:'b', :'gp2')))));
select results_eq(format($$select job_number, phase_no, jobber_job_id from jobs where project_estimate_id = %L order by phase_no$$, :'P'),
                  $$values (2299, 1, 'jj-2299'), (2299, 2, null)$$, 'a project links the Jobber job to its first phase; both share the number');
select * from finish();
rollback;
