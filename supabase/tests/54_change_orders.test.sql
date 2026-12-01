begin;
create extension if not exists pgtap with schema extensions;
select plan(41);

-- O = office, S = supervisor, T = tech on J1's CO-1 task. C1 owns J1 and J2; C2 is another customer.
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'o@example.test'),
  ('00000000-0000-0000-0000-00000000000d', 's@example.test'),
  ('00000000-0000-0000-0000-00000000000b', 't@example.test');
insert into profiles (id, full_name, role) values
  ('00000000-0000-0000-0000-00000000000a', 'O', 'office'),
  ('00000000-0000-0000-0000-00000000000d', 'S', 'supervisor'),
  ('00000000-0000-0000-0000-00000000000b', 'T', 'tech');
insert into suppliers (id, name) values ('00000000-0000-0000-0000-0000000000e8', 'ADI');
insert into items (id, name, unit_cost_cents, supplier_id) values
  ('00000000-0000-0000-0000-0000000000e1', 'Dome camera', 10000, '00000000-0000-0000-0000-0000000000e8'),
  ('00000000-0000-0000-0000-0000000000e2', 'Bullet camera', 15000, '00000000-0000-0000-0000-0000000000e8');
insert into customers (id, name) values
  ('00000000-0000-0000-0000-0000000000c1', 'Cust'),
  ('00000000-0000-0000-0000-0000000000c2', 'Other');

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select create_estimate('P1', '00000000-0000-0000-0000-0000000000c1');
select create_estimate('P2', '00000000-0000-0000-0000-0000000000c1');
select accept_estimate_to_job(e.id, '{}', 1000,
  format('[{"section_id":"%s","material_cost_cents":0,"labour_cost_cents":0,"labour_hours":8,"overhead_cents":0,"material_sell_cents":0,"labour_sell_cents":0,"sell_cents":1000}]', s.id)::jsonb,
  format('[{"section_id":"%s","item_id":"00000000-0000-0000-0000-0000000000e1","description":"Dome camera","unit":"ea","quantity":4,"sort_order":1}]', s.id)::jsonb)
  from estimates e join estimate_sections s on s.version_id = e.current_version_id where e.title = 'P1';
select accept_estimate_to_job(e.id, '{}', 1000, format('[{"section_id":"%s","material_cost_cents":0,"labour_cost_cents":0,"labour_hours":8,"overhead_cents":0,"material_sell_cents":0,"labour_sell_cents":0,"sell_cents":1000}]', s.id)::jsonb, '[]')
  from estimates e join estimate_sections s on s.version_id = e.current_version_id where e.title = 'P2';
select j.id as j1 from jobs j join estimates e on e.id = j.estimate_id where e.title = 'P1' \gset
select j.id as j2 from jobs j join estimates e on e.id = j.estimate_id where e.title = 'P2' \gset
select generate_job_pos_from_bom(:'j1');

-- 1. add_change_order numbers COs per job, on the job's customer, with an E-number
select add_change_order(:'j1', 'Add cameras') as co1 \gset
select results_eq(
  format($$select change_order_no, customer_id, estimate_number is not null, change_order_job_id from estimates where id = %L$$, :'co1'),
  format($$values (1, '00000000-0000-0000-0000-0000000000c1'::uuid, true, %L::uuid)$$, :'j1'),
  'CO-1 is on the job''s customer with an E-number');
select add_change_order(:'j1', 'More cameras') as co2 \gset
select is((select change_order_no from estimates where id = :'co2'), 2, 'the second CO is CO-2');
select s.id as cosec from estimate_sections s join estimates e on e.current_version_id = s.version_id where e.id = :'co1' \gset
update estimate_sections set name = 'Lobby cameras' where id = :'cosec';
select s.id as cosec2 from estimate_sections s join estimates e on e.current_version_id = s.version_id where e.id = :'co2' \gset

-- 2. only the office adds or approves
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select throws_ok(format($$select add_change_order(%L, 'x')$$, :'j1'), '42501', null, 'a tech cannot add a CO');
select throws_ok(format($$select approve_change_order(%L, '{}', 0, '[]', '[]', 'Pat', 'email')$$, :'co1'),
  '42501', null, 'a tech cannot approve a CO');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000d","role":"authenticated"}';
select throws_ok(format($$select add_change_order(%L, 'x')$$, :'j1'), '42501', null, 'a supervisor cannot add a CO');
select throws_ok(format($$select approve_change_order(%L, '{}', 0, '[]', '[]', 'Pat', 'email')$$, :'co1'),
  '42501', null, 'a supervisor cannot approve a CO');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';

-- 4. (before 3, so CO-1 is still open) a wrong value is refused and nothing is added
select throws_ok(format($$select approve_change_order(%L, '{}', 600,
  '[{"section_id":"%s","material_cost_cents":0,"labour_cost_cents":0,"labour_hours":3,"overhead_cents":0,"material_sell_cents":0,"labour_sell_cents":0,"sell_cents":500}]',
  '[]', 'Pat Lee', 'email')$$, :'co1', :'cosec'),
  'P0001', 'baseline does not match the accepted value', 'a payload that misses the value is refused');
select is((select count(*)::int from job_baseline where job_id = :'j1'), 1, 'no baseline row was added');
select is((select count(*)::int from tasks where job_id = :'j1'), 1, 'no task was added');
select is((select status::text from estimates where id = :'co1'), 'draft', 'the CO stays a draft');

-- 5. who and how are required
select throws_ok(format($$select approve_change_order(%L, '{}', 500,
  '[{"section_id":"%s","material_cost_cents":0,"labour_cost_cents":0,"labour_hours":3,"overhead_cents":0,"material_sell_cents":0,"labour_sell_cents":0,"sell_cents":500}]',
  '[]', '  ', 'email')$$, :'co1', :'cosec'),
  'P0001', 'say who approved the change order', 'a blank approver is refused');
select throws_ok(format($$select approve_change_order(%L, '{}', 500,
  '[{"section_id":"%s","material_cost_cents":0,"labour_cost_cents":0,"labour_hours":3,"overhead_cents":0,"material_sell_cents":0,"labour_sell_cents":0,"sell_cents":500}]',
  '[]', 'Pat Lee', 'fax')$$, :'co1', :'cosec'),
  '23514', null, 'an unknown method is refused');

-- 3. approving adds the CO's section, task and material to the job
select is(approve_change_order(:'co1', '{}', 500,
  format('[{"section_id":"%s","material_cost_cents":0,"labour_cost_cents":0,"labour_hours":3,"overhead_cents":0,"material_sell_cents":0,"labour_sell_cents":0,"sell_cents":500}]', :'cosec')::jsonb,
  format('[{"section_id":"%s","item_id":"00000000-0000-0000-0000-0000000000e2","description":"Bullet camera","unit":"ea","quantity":6,"sort_order":1}]', :'cosec')::jsonb,
  'Pat Lee', 'email'), :'j1'::uuid, 'approve_change_order returns the job');
select results_eq(
  format($$select status::text, co_approved_by, co_approval_method, co_approved_at is not null, co_recorded_by from estimates where id = %L$$, :'co1'),
  $$values ('accepted', 'Pat Lee', 'email', true, '00000000-0000-0000-0000-00000000000a'::uuid)$$,
  'the CO is accepted with its approval recorded');
select results_eq(
  format($$select count(*)::int, count(change_order_id)::int, max(change_order_id::text) from job_baseline where job_id = %L$$, :'j1'),
  format($$values (2, 1, %L)$$, :'co1'),
  'J1 has the original row and one CO-1 row');
select is((select section_name from job_baseline where change_order_id = :'co1'), 'Lobby cameras', 'the CO row keeps its section name');
select ok((select b.sort_order > (select sort_order from job_baseline where job_id = :'j1' and change_order_id is null)
           from job_baseline b where b.change_order_id = :'co1'), 'the CO row sorts after the original');
select is((select count(*)::int from tasks where job_id = :'j1' and title = 'CO-1: Lobby cameras'), 1, 'a CO-1 task is added');
select is((select quantity from job_materials jm join tasks t on t.id = jm.task_id
           where t.title = 'CO-1: Lobby cameras' and jm.item_id = '00000000-0000-0000-0000-0000000000e2'), 6::numeric,
  'the CO material is on the CO task');
select is(generate_job_pos_for_new_material(:'j1'), 1, 'Generate POs for new material orders the CO material');
select is((select sum(quantity_ordered) from job_purchase_order_items
           where job_id = :'j1' and item_id = '00000000-0000-0000-0000-0000000000e2'), 6::numeric,
  'the CO cameras are on a PO');

-- 6. an approved CO is final
select throws_ok(format($$select revise_estimate(%L)$$, :'co1'), 'P0001', 'change order is approved', 'an approved CO cannot be revised');
select throws_ok(format($$update estimates set status = 'declined' where id = %L$$, :'co1'),
  'P0001', 'change order is approved', 'an approved CO cannot be declined');
select throws_ok(format($$update estimates set co_approved_by = 'X' where id = %L$$, :'co1'),
  'P0001', 'change order is approved', 'the approval record cannot be edited');
select throws_ok(format($$select approve_change_order(%L, '{}', 500, '[]', '[]', 'Pat Lee', 'email')$$, :'co1'),
  'P0001', 'change order is approved', 'an approved CO cannot be approved again');

-- 7. a CO never becomes its own job, and plain accept is refused
select throws_ok(format($$select accept_estimate_to_job(%L, '{}', 0,
  '[{"section_id":"%s","material_cost_cents":0,"labour_cost_cents":0,"labour_hours":0,"overhead_cents":0,"material_sell_cents":0,"labour_sell_cents":0,"sell_cents":0}]', '[]')$$, :'co2', :'cosec2'),
  'P0001', 'approve a change order from its job', 'accept_estimate_to_job on a CO is refused');
select throws_ok(format($$select accept_estimate(%L, '{}', 0)$$, :'co2'),
  'P0001', 'approve a change order from its job', 'plain accept_estimate on a CO is refused');
select throws_ok(format($$select create_job(%L,
  '[{"section_id":"%s","material_cost_cents":0,"labour_cost_cents":0,"labour_hours":3,"overhead_cents":0,"material_sell_cents":0,"labour_sell_cents":0,"sell_cents":500}]', '[]')$$, :'co1', :'cosec'),
  'P0001', 'a change order is approved on its job', 'create_job on an approved CO is refused');

select throws_ok(format($$update estimate_versions set locked_at = now() where id = (select current_version_id from estimates where id = %1$L);
  update estimates set status = 'accepted', accepted_at = now(), co_approved_by = 'X', co_approval_method = 'email',
  co_approved_at = now() where id = %1$L; set constraints public.estimates_change_order_baseline immediate$$, :'co2'),
  'P0001', 'approve a change order from its job', 'faking the approval columns adds nothing and is refused');
set constraints all deferred;

-- 8. the link is fixed
select throws_ok(format($$update estimates set change_order_no = 5 where id = %L$$, :'co2'),
  'P0001', 'change order links cannot change', 'a CO number cannot change');

-- 10. the CO's customer must be the job's
select add_change_order(:'j2', 'Elsewhere') as co3 \gset
update estimates set customer_id = '00000000-0000-0000-0000-0000000000c2' where id = :'co3';
select throws_ok(format($$select approve_change_order(%L, '{}', 0, '[]', '[]', 'Pat Lee', 'email')$$, :'co3'),
  'P0001', 'change order customer differs from the job', 'a CO on another customer is refused');

-- 11. job_baseline stays frozen
select throws_ok(format($$update job_baseline set sell_cents = 1 where job_id = %L$$, :'j1'), '42501', null, 'baseline rows cannot be updated');
select throws_ok(format($$delete from job_baseline where job_id = %L$$, :'j1'), '42501', null, 'baseline rows cannot be deleted');
select is((select sum(sell_cents)::bigint from job_baseline where job_id = :'j1'), 1500::bigint, 'the baseline is unchanged');

-- 12. no money leaks: T on the CO task sees its title and no estimate; S sees the CO hours
select t.id as cotask from tasks t where t.job_id = :'j1' and t.title = 'CO-1: Lobby cameras' \gset
insert into task_assignees (task_id, job_id, user_id) values (:'cotask', :'j1', '00000000-0000-0000-0000-00000000000b');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select is((select count(*)::int from estimates), 0, 'a tech reads no estimates');
select is((select title from tasks where id = :'cotask'), 'CO-1: Lobby cameras', 'a tech sees the CO task title');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000d","role":"authenticated"}';
select is((select labour_hours from job_budget(:'j1') where section_name = 'Lobby cameras'), 3::numeric,
  'the supervisor''s budget shows the CO section hours');

-- 9. a complete job takes no new or approved COs
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
insert into closeout_signoffs (job_id, kind, not_needed, note) select :'j1', k, true, 'Not needed in this test' from unnest(enum_range(null::closeout_check)) k;   -- slice 6: Complete needs a done closeout
update jobs set status = 'complete', warranty_start = current_date where id = :'j1';
select throws_ok(format($$select add_change_order(%L, 'Late')$$, :'j1'), 'P0001', 'job is not active', 'no CO on a complete job');
select throws_ok(format($$select approve_change_order(%L, '{}', 0, '[]', '[]', 'Pat Lee', 'email')$$, :'co2'),
  'P0001', 'job is not active', 'no approval on a complete job');

-- 13. signed-out visitors cannot call either function
reset role;
select ok(not has_function_privilege('anon', 'public.add_change_order(uuid,text,uuid)', 'execute'), 'anon cannot add a CO');
select ok(not has_function_privilege('anon', 'public.approve_change_order(uuid,uuid[],bigint,jsonb,jsonb,text,text,text)', 'execute'),
  'anon cannot approve a CO');

select * from finish();
rollback;
