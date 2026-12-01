begin;
create extension if not exists pgtap with schema extensions;
select plan(20);

-- O = office, S = supervisor, T = tech on J1.
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'o@example.test'),
  ('00000000-0000-0000-0000-00000000000d', 's@example.test'),
  ('00000000-0000-0000-0000-00000000000b', 't@example.test');
insert into profiles (id, full_name, role) values
  ('00000000-0000-0000-0000-00000000000a', 'O', 'office'),
  ('00000000-0000-0000-0000-00000000000d', 'S', 'supervisor'),
  ('00000000-0000-0000-0000-00000000000b', 'T', 'tech');
insert into suppliers (id, name, email) values ('00000000-0000-0000-0000-0000000000e9', 'ADI', 'orders@adi.test');
insert into items (id, name, unit_cost_cents, supplier_id) values
  ('00000000-0000-0000-0000-0000000000e1', 'Dome camera', 1250.5000, '00000000-0000-0000-0000-0000000000e9');
insert into customers (id, name) values ('00000000-0000-0000-0000-0000000000c1', 'Cust');

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select create_estimate('PO cost test', '00000000-0000-0000-0000-0000000000c1');
select e.id as e1, s.id as sec1 from estimates e join estimate_sections s on s.version_id = e.current_version_id where e.title = 'PO cost test' \gset
select accept_estimate_to_job(:'e1', '{}', 1000,
  format('[{"section_id":"%s","material_cost_cents":0,"labour_cost_cents":0,"labour_hours":4,"overhead_cents":0,"material_sell_cents":0,"labour_sell_cents":0,"sell_cents":1000}]', :'sec1')::jsonb,
  format('[{"section_id":"%s","item_id":"00000000-0000-0000-0000-0000000000e1","description":"Dome camera","unit":"ea","quantity":3,"sort_order":1},{"section_id":"%s","item_id":null,"description":"Misc anchors","unit":"box","quantity":1,"sort_order":2}]', :'sec1', :'sec1')::jsonb);
select j.id as j1, t.id as task1 from jobs j join tasks t on t.job_id = j.id where j.estimate_id = :'e1' \gset
insert into task_assignees (task_id, job_id, user_id) values (:'task1', :'j1', '00000000-0000-0000-0000-00000000000b');

-- 1. generate_job_pos_from_bom creates cost rows at item cost (1250.5000) and 0 for one-off
select is(generate_job_pos_from_bom(:'j1'), 2, 'generate_job_pos_from_bom creates 2 vendor POs');
select results_eq(
  format($$select poi.description, c.unit_cost_cents
           from job_purchase_order_items poi
           join job_purchase_order_item_costs c on c.po_item_id = poi.id
           where poi.job_id = %L
           order by poi.description$$, :'j1'),
  $$values ('Dome camera'::text, 1250.5000::numeric(12,4)), ('Misc anchors'::text, 0.0000::numeric(12,4))$$,
  'generated PO lines each get one cost row at item cost or 0'
);

-- 2. Calling generate_job_pos_from_bom again returns 0 and duplicates no cost rows
select is(generate_job_pos_from_bom(:'j1'), 0, 'calling generate_job_pos_from_bom a second time returns 0');
select is((select count(*)::int from job_purchase_order_item_costs), 2, 'cost row count stays 2');

-- 3. Hand-inserting a PO line gets a default cost row at the item's cost
select po_id as adi_po, id as dome_line from job_purchase_order_items where job_id = :'j1' and description = 'Dome camera' \gset
insert into job_purchase_order_items (id, po_id, job_id, item_id, description, quantity_ordered)
  values ('00000000-0000-0000-0000-0000000001a1', :'adi_po', :'j1', '00000000-0000-0000-0000-0000000000e1', 'Extra dome', 1);
select is(
  (select unit_cost_cents from job_purchase_order_item_costs where po_item_id = '00000000-0000-0000-0000-0000000001a1'),
  1250.5000::numeric(12,4),
  'hand-inserted PO line gets default cost from item'
);

-- 4. Updating a cost moves updated_at
reset role;
alter table job_purchase_order_item_costs disable trigger job_po_item_costs_touch;
update job_purchase_order_item_costs set updated_at = now() - interval '1 hour' where po_item_id = :'dome_line';
alter table job_purchase_order_item_costs enable trigger job_po_item_costs_touch;
select updated_at as old_ts from job_purchase_order_item_costs where po_item_id = :'dome_line' \gset
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
update job_purchase_order_item_costs set unit_cost_cents = 999 where po_item_id = :'dome_line';
select is((select unit_cost_cents from job_purchase_order_item_costs where po_item_id = :'dome_line'), 999.0000::numeric(12,4), 'office updates cost to 999');
select cmp_ok((select updated_at from job_purchase_order_item_costs where po_item_id = :'dome_line'), '>', :'old_ts'::timestamptz, 'updated_at moves on cost update');

-- 5. Negative cost is refused
select throws_ok(
  format($$update job_purchase_order_item_costs set unit_cost_cents = -1 where po_item_id = %L$$, :'dome_line'),
  '23514',
  null,
  'negative cost is refused by CHECK'
);

-- 6. Supervisor wall: 0 rows read, 42501 on insert, 0 rows on update/delete, 0 rows on suppliers
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000d","role":"authenticated"}';
select is_empty('select 1 from job_purchase_order_item_costs', 'supervisor reads 0 cost rows');
select throws_ok(
  $$insert into job_purchase_order_item_costs (po_item_id, unit_cost_cents) values ('00000000-0000-0000-0000-0000000001a1', 100)$$,
  '42501',
  null,
  'supervisor cannot insert cost rows'
);
select is_empty(
  format($$update job_purchase_order_item_costs set unit_cost_cents = 1 where po_item_id = %L returning po_item_id$$, :'dome_line'),
  'supervisor updates 0 cost rows'
);
select is_empty(
  format($$delete from job_purchase_order_item_costs where po_item_id = %L returning po_item_id$$, :'dome_line'),
  'supervisor deletes 0 cost rows'
);
select is_empty('select 1 from suppliers', 'supervisor reads 0 suppliers (no vendor email)');

-- 7. Tech wall: 0 rows read, 42501 on insert, 0 rows on update/delete
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select is_empty('select 1 from job_purchase_order_item_costs', 'tech reads 0 cost rows');
select throws_ok(
  $$insert into job_purchase_order_item_costs (po_item_id, unit_cost_cents) values ('00000000-0000-0000-0000-0000000001a1', 100)$$,
  '42501',
  null,
  'tech cannot insert cost rows'
);
select is_empty(
  format($$update job_purchase_order_item_costs set unit_cost_cents = 1 where po_item_id = %L returning po_item_id$$, :'dome_line'),
  'tech updates 0 cost rows'
);
select is_empty(
  format($$delete from job_purchase_order_item_costs where po_item_id = %L returning po_item_id$$, :'dome_line'),
  'tech deletes 0 cost rows'
);

-- 8. Deleting the PO cascades to its cost rows
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
delete from job_purchase_orders where id = :'adi_po';
select is((select count(*)::int from job_purchase_order_item_costs), 1, 'deleting a PO deletes its cost rows');

-- 9. Trigger function is not executable by anon
reset role;
select is(has_function_privilege('anon', 'private.po_line_default_cost()', 'execute'), false, 'anon cannot execute private.po_line_default_cost()');
select is(has_function_privilege('anon', 'private.touch_po_cost_updated_at()', 'execute'), false, 'anon cannot execute private.touch_po_cost_updated_at()');

select * from finish();
rollback;
