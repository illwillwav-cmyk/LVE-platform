begin;
create extension if not exists pgtap with schema extensions;
select plan(14);

-- O = office, S = supervisor, T = tech on J1.
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'o@example.test'),
  ('00000000-0000-0000-0000-00000000000d', 's@example.test'),
  ('00000000-0000-0000-0000-00000000000b', 't@example.test');
insert into profiles (id, full_name, role) values
  ('00000000-0000-0000-0000-00000000000a', 'O', 'office'),
  ('00000000-0000-0000-0000-00000000000d', 'S', 'supervisor'),
  ('00000000-0000-0000-0000-00000000000b', 'T', 'tech');
insert into suppliers (id, name) values
  ('00000000-0000-0000-0000-0000000000e8', 'ADI'),
  ('00000000-0000-0000-0000-0000000000e9', 'Wesco');
insert into items (id, name, unit_cost_cents, supplier_id) values
  ('00000000-0000-0000-0000-0000000000e1', 'Dome camera', 10000, '00000000-0000-0000-0000-0000000000e8'),
  ('00000000-0000-0000-0000-0000000000e2', 'Bullet camera', 15000, '00000000-0000-0000-0000-0000000000e8'),
  ('00000000-0000-0000-0000-0000000000e3', 'Cat6 box', 20000, '00000000-0000-0000-0000-0000000000e9');
insert into customers (id, name) values ('00000000-0000-0000-0000-0000000000c1', 'Cust');

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select create_estimate('New mat test', '00000000-0000-0000-0000-0000000000c1');
select e.id as e1, s.id as sec1 from estimates e join estimate_sections s on s.version_id = e.current_version_id where e.title = 'New mat test' \gset
select accept_estimate_to_job(:'e1', '{}', 1000,
  format('[{"section_id":"%s","material_cost_cents":0,"labour_cost_cents":0,"labour_hours":4,"overhead_cents":0,"material_sell_cents":0,"labour_sell_cents":0,"sell_cents":1000}]', :'sec1')::jsonb,
  format('[{"section_id":"%s","item_id":"00000000-0000-0000-0000-0000000000e1","description":"Dome camera","unit":"ea","quantity":4,"sort_order":1},{"section_id":"%s","item_id":"00000000-0000-0000-0000-0000000000e3","description":"Cat6 box","unit":"box","quantity":2,"sort_order":2}]', :'sec1', :'sec1')::jsonb);
select j.id as j1, t.id as task1 from jobs j join tasks t on t.job_id = j.id where j.estimate_id = :'e1' \gset
insert into task_assignees (task_id, job_id, user_id) values (:'task1', :'j1', '00000000-0000-0000-0000-00000000000b');

-- 1. Before any PO exists, refuses with 'generate the first POs first'
select throws_ok(
  format($$select generate_job_pos_for_new_material(%L)$$, :'j1'),
  'P0001',
  'generate the first POs first',
  'refuses when job has no POs yet'
);

-- Generate initial POs (ADI waiting_po, Wesco waiting_po)
select generate_job_pos_from_bom(:'j1');
-- Issue the ADI PO so new ADI material must open a new waiting_po PO; leave Wesco in waiting_po
update job_purchase_orders set po_number = 'PO-1', status = 'po_issued'
  where job_id = :'j1' and vendor_name = 'ADI';

-- Add 6 of a new ADI item (Bullet camera) and 2 more of existing Wesco item (Cat6 box)
insert into job_materials (job_id, item_id, description, unit, quantity, sort_order) values
  (:'j1', '00000000-0000-0000-0000-0000000000e2', 'Bullet camera', 'ea', 6, 3),
  (:'j1', '00000000-0000-0000-0000-0000000000e3', 'Cat6 box', 'box', 2, 4);

-- 2. Returns 2 lines added
select is(generate_job_pos_for_new_material(:'j1'), 2, 'adds 2 new PO lines for shortfalls');

-- 3. ADI got a second waiting_po PO with 6 Bullet cameras (since original ADI PO was already issued)
select is(
  (select count(*)::int from job_purchase_orders where job_id = :'j1' and vendor_name = 'ADI' and status = 'waiting_po'),
  1,
  'creates a new waiting_po PO for ADI when existing ADI PO is already issued'
);
select is(
  (select quantity_ordered from job_purchase_order_items where job_id = :'j1' and description = 'Bullet camera'),
  6::numeric(12,4),
  'new ADI item gets line of 6'
);

-- 4. Wesco reused its existing waiting_po PO (still only 1 Wesco PO) and added a line of 2 Cat6 boxes
select is(
  (select count(*)::int from job_purchase_orders where job_id = :'j1' and vendor_name = 'Wesco'),
  1,
  'reuses existing waiting_po PO for Wesco'
);
select results_eq(
  format($$select quantity_ordered from job_purchase_order_items where job_id = %L and description = 'Cat6 box' order by sort_order$$, :'j1'),
  $$values (2::numeric(12,4)), (2::numeric(12,4))$$,
  'existing Wesco item gets a new line of 2 continuing sort_order'
);
select ok(
  (select max(sort_order) > min(sort_order) from job_purchase_order_items where job_id = :'j1' and description = 'Cat6 box'),
  'the new Cat6 line sorts after the existing one on its PO'
);

-- 5. Each new line has a cost row
select is(
  (select count(*)::int from job_purchase_order_item_costs c join job_purchase_order_items poi on poi.id = c.po_item_id where poi.job_id = :'j1'),
  4,
  'all 4 PO lines have default cost rows'
);

-- 6. Calling again returns 0
select is(generate_job_pos_for_new_material(:'j1'), 0, 'calling a second time with no new shortfall returns 0');

-- 6b. A PO line whose description and unit were edited still counts as ordered (matched on the catalogue item)
update job_purchase_order_items set description = 'Dome cam (edited)', unit = 'each'
  where job_id = :'j1' and item_id = '00000000-0000-0000-0000-0000000000e1';
select is(generate_job_pos_for_new_material(:'j1'), 0, 'an edited PO line description adds no duplicate line');

-- 6c. A renamed supplier: new material for it goes onto its existing waiting PO, not a second one
update suppliers set name = name || ' (renamed)'
  where id = (select supplier_id from items where id = '00000000-0000-0000-0000-0000000000e3');
insert into job_materials (job_id, item_id, description, unit, quantity, sort_order)
  select :'j1', '00000000-0000-0000-0000-0000000000e3', 'Cat6 box', 'box', 1, 99;
select generate_job_pos_for_new_material(:'j1');
select is(
  (select count(distinct po_id)::int from job_purchase_order_items where job_id = :'j1' and item_id = '00000000-0000-0000-0000-0000000000e3'),
  1, 'a renamed supplier keeps using its existing waiting PO');

-- 7. Supervisor and tech get 42501
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000d","role":"authenticated"}';
select throws_ok(format($$select generate_job_pos_for_new_material(%L)$$, :'j1'), '42501', null, 'supervisor cannot call generate_job_pos_for_new_material');

set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select throws_ok(format($$select generate_job_pos_for_new_material(%L)$$, :'j1'), '42501', null, 'tech cannot call generate_job_pos_for_new_material');

-- 8. Anon has no execute
reset role;
select is(has_function_privilege('anon', 'public.generate_job_pos_for_new_material(uuid)', 'execute'), false, 'anon cannot execute generate_job_pos_for_new_material');

select * from finish();
rollback;
