begin;
create extension if not exists pgtap with schema extensions;
select plan(12);

-- O = office. 20261130020000_baseline_integrity.sql: only create_job and approve_change_order write job_baseline,
-- a payload names each section once, and a deduct change order's negative costs and hours are kept.
insert into auth.users (id, email) values ('00000000-0000-0000-0000-00000000000a', 'o@example.test');
insert into profiles (id, full_name, role) values ('00000000-0000-0000-0000-00000000000a', 'O', 'office');
insert into customers (id, name) values ('00000000-0000-0000-0000-0000000000c1', 'Cust');

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select create_estimate('P1', '00000000-0000-0000-0000-0000000000c1');
select create_estimate('P2', '00000000-0000-0000-0000-0000000000c1');
select s.id as sec1 from estimate_sections s join estimates e on e.current_version_id = s.version_id where e.title = 'P1' \gset
select s.id as sec2 from estimate_sections s join estimates e on e.current_version_id = s.version_id where e.title = 'P2' \gset
select e.id as p1 from estimates e where e.title = 'P1' \gset
select e.id as p2 from estimates e where e.title = 'P2' \gset

-- 1. a payload naming a section twice is refused, and nothing is made
select throws_ok(format($$select accept_estimate_to_job(%L, '{}', 1000,
  '[{"section_id":"%s","material_cost_cents":0,"labour_cost_cents":0,"labour_hours":4,"overhead_cents":0,"material_sell_cents":0,"labour_sell_cents":0,"sell_cents":500},
    {"section_id":"%s","material_cost_cents":0,"labour_cost_cents":0,"labour_hours":4,"overhead_cents":0,"material_sell_cents":0,"labour_sell_cents":0,"sell_cents":500}]',
  '[]')$$, :'p1', :'sec1', :'sec1'),
  'P0001', 'each section once', 'create_job refuses a section named twice');
select is_empty(format($$select 1 from jobs where estimate_id = %L$$, :'p1'), 'no job was made');

-- 2. accepting an estimate still writes the budget
select accept_estimate_to_job(:'p1', '{}', 1000,
  format('[{"section_id":"%s","material_cost_cents":200,"labour_cost_cents":300,"labour_hours":8,"overhead_cents":0,"material_sell_cents":400,"labour_sell_cents":600,"sell_cents":1000}]', :'sec1')::jsonb,
  '[]') as j1 \gset
select results_eq(format($$select sell_cents, labour_hours from job_baseline where job_id = %L$$, :'j1'),
  $$values (1000::bigint, 8::numeric)$$, 'accepting an estimate writes its budget row');

-- 3. the office cannot insert a budget row directly, even right after accepting in the same transaction
select throws_ok(format($$insert into job_baseline (job_id, section_id, sort_order, is_alternate, material_cost_cents,
  labour_cost_cents, overhead_cents, material_sell_cents, labour_sell_cents, sell_cents, labour_hours)
  values (%L, %L, 9, false, 0, 0, 0, 0, 0, 99999, 0)$$, :'j1', :'sec2'),
  '42501', 'job budget rows come from accepting an estimate or approving a change order',
  'an office user cannot add a budget row directly');
select is((select sum(sell_cents)::bigint from job_baseline where job_id = :'j1'), 1000::bigint, 'the job value is unchanged');

-- accept_project_to_jobs reaches the budget through create_job too
select create_project('Proj', '00000000-0000-0000-0000-0000000000c1') as proj \gset
select add_phase(:'proj', 'Phase A') as ph \gset
select s.id as phsec from estimate_sections s join estimates e on e.current_version_id = s.version_id where e.id = :'ph' \gset
select accept_project_to_jobs(:'proj', format('[{"estimate_id":"%s","alternate_ids":[],"value_cents":700,
  "baseline":[{"section_id":"%s","material_cost_cents":0,"labour_cost_cents":0,"labour_hours":2,"overhead_cents":0,"material_sell_cents":0,"labour_sell_cents":0,"sell_cents":700}],
  "materials":[]}]', :'ph', :'phsec')::jsonb);
select is((select sum(b.sell_cents)::bigint from job_baseline b join jobs j on j.id = b.job_id where j.estimate_id = :'ph'),
  700::bigint, 'accepting a project writes each phase''s budget');

-- 4. change orders: a repeated section is refused; approving writes the rows; a deduct keeps its negative figures
select add_change_order(:'j1', 'Add cameras') as co1 \gset
select s.id as cosec from estimate_sections s join estimates e on e.current_version_id = s.version_id where e.id = :'co1' \gset
select throws_ok(format($$select approve_change_order(%L, '{}', 1000,
  '[{"section_id":"%s","material_cost_cents":0,"labour_cost_cents":0,"labour_hours":1,"overhead_cents":0,"material_sell_cents":0,"labour_sell_cents":0,"sell_cents":500},
    {"section_id":"%s","material_cost_cents":0,"labour_cost_cents":0,"labour_hours":1,"overhead_cents":0,"material_sell_cents":0,"labour_sell_cents":0,"sell_cents":500}]',
  '[]', 'Pat Lee', 'email')$$, :'co1', :'cosec', :'cosec'),
  'P0001', 'each section once', 'approve_change_order refuses a section named twice');
select is((select status::text from estimates where id = :'co1'), 'draft', 'the CO stays a draft');
select is(approve_change_order(:'co1', '{}', 500,
  format('[{"section_id":"%s","material_cost_cents":100,"labour_cost_cents":100,"labour_hours":3,"overhead_cents":0,"material_sell_cents":200,"labour_sell_cents":300,"sell_cents":500}]', :'cosec')::jsonb,
  '[]', 'Pat Lee', 'email'), :'j1'::uuid, 'approving a CO succeeds');
select is((select sell_cents from job_baseline where change_order_id = :'co1'), 500::bigint, 'approving a CO writes its budget row');

select add_change_order(:'j1', 'Remove a camera') as co2 \gset
select s.id as cosec2 from estimate_sections s join estimates e on e.current_version_id = s.version_id where e.id = :'co2' \gset
select approve_change_order(:'co2', '{}', -300,
  format('[{"section_id":"%s","material_cost_cents":-150,"labour_cost_cents":-50,"labour_hours":-1.5,"overhead_cents":0,"material_sell_cents":-200,"labour_sell_cents":-100,"sell_cents":-300}]', :'cosec2')::jsonb,
  '[]', 'Pat Lee', 'email');
select results_eq(format($$select material_cost_cents, labour_cost_cents, labour_hours, sell_cents from job_baseline where change_order_id = %L$$, :'co2'),
  $$values (-150::bigint, -50::bigint, -1.5::numeric, -300::bigint)$$, 'a deduct CO keeps its negative cost and hours');
select throws_ok(format($$insert into job_baseline (job_id, section_id, sort_order, is_alternate, material_cost_cents,
  labour_cost_cents, overhead_cents, material_sell_cents, labour_sell_cents, sell_cents, labour_hours)
  values (%L, %L, 9, false, 0, 0, 0, 0, 0, 99999, 0)$$, :'j1', :'sec2'),
  '42501', null, 'still refused right after approving a CO');

select * from finish();
rollback;
