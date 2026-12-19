begin;
create extension if not exists pgtap with schema extensions;
select plan(12);

-- 20261209140000_purchasing_fixes.sql. O = office.
insert into auth.users (id, email) values ('00000000-0000-0000-0000-00000000000a', 'o@example.test');
insert into profiles (id, full_name, role) values ('00000000-0000-0000-0000-00000000000a', 'O', 'office');
insert into customers (id, name) values ('00000000-0000-0000-0000-0000000000c1', 'Cust');
insert into properties (id, customer_id, street1, city) values
  ('00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-0000000000c1', '1 Main St', 'Mesa');
insert into suppliers (id, name) values ('00000000-0000-0000-0000-0000000000e9', 'ADI');
insert into items (id, name) values ('00000000-0000-0000-0000-0000000000e1', 'Cam');
insert into items (id, name, supplier_id) values ('00000000-0000-0000-0000-0000000000e2', 'Lens', '00000000-0000-0000-0000-0000000000e9');
-- J1: its only PO is in the Trash. J2: first POs with deducts. J3: has a PO, then a deduct and an add.
insert into jobs (id, job_number, customer_id, property_id, title)
select ('00000000-0000-0000-0000-00000000100' || n)::uuid, 99400 + n, '00000000-0000-0000-0000-0000000000c1',
       '00000000-0000-0000-0000-0000000000f1', 'J' || n
from generate_series(1, 3) n;
select '00000000-0000-0000-0000-000000001001' as j1, '00000000-0000-0000-0000-000000001002' as j2,
       '00000000-0000-0000-0000-000000001003' as j3 \gset
insert into job_materials (job_id, item_id, description, unit, quantity) values
  (:'j1', '00000000-0000-0000-0000-0000000000e1', 'Cam', 'ea', 3),
  (:'j2', '00000000-0000-0000-0000-0000000000e1', 'Cam', 'ea', 10),
  (:'j2', '00000000-0000-0000-0000-0000000000e1', 'Cam (deduct)', 'ea', -4),  -- a deduct CO row, its text edited
  (:'j2', '00000000-0000-0000-0000-0000000000e2', 'Lens', 'ea', -2),          -- a deduct with nothing to net against
  (:'j3', '00000000-0000-0000-0000-0000000000e1', 'Cam', 'ea', 10),
  (:'j3', '00000000-0000-0000-0000-0000000000e1', 'Cam', 'ea', -4),
  (:'j3', '00000000-0000-0000-0000-0000000000e1', 'Cam', 'ea', 2);
insert into job_purchase_orders (id, job_id, status, vendor_name) values
  ('00000000-0000-0000-0000-0000000000b1', :'j1', 'waiting_po', 'Anixter'),
  ('00000000-0000-0000-0000-0000000000b3', :'j3', 'waiting_po', 'Anixter');
insert into job_purchase_order_items (po_id, job_id, item_id, description, unit, quantity_ordered) values
  ('00000000-0000-0000-0000-0000000000b1', :'j1', '00000000-0000-0000-0000-0000000000e1', 'Cam', 'ea', 3),
  ('00000000-0000-0000-0000-0000000000b3', :'j3', '00000000-0000-0000-0000-0000000000e1', 'Cam', 'ea', 10);
insert into inventory_locations (id, name, location_type) values ('00000000-0000-0000-0000-0000000000d1', 'Main warehouse', 'warehouse');

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';

-- ---- jobs-0: trashed POs don't block generating again
select lives_ok($$select trash_record('purchase_order', '00000000-0000-0000-0000-0000000000b1')$$, 'O trashes J1''s only PO');
select is(generate_job_pos_from_bom(:'j1'), 1, 'generating from the BOM makes a new PO once the old one is in the Trash');
select is((select sum(quantity_ordered) from job_purchase_order_items where job_id = :'j1'), 3::numeric, 'with the BOM quantity');

-- ---- jobs-1: deducts net off before ordering, never a negative or empty line
select is(generate_job_pos_from_bom(:'j2'), 1, 'one PO: the pure deduct makes no PO of its own');
select is((select sum(quantity_ordered) from job_purchase_order_items where job_id = :'j2' and item_id = '00000000-0000-0000-0000-0000000000e1'),
  6::numeric, '10 cameras less a 4 deduct orders 6, even with the deduct''s text edited');
select is((select count(*)::int from job_purchase_order_items where job_id = :'j2' and item_id = '00000000-0000-0000-0000-0000000000e2'),
  0, 'a deduct with nothing to net against is not ordered');
select is(generate_job_pos_for_new_material(:'j3'), 0, '10 ordered, net need 8: nothing new to order');
select is((select sum(quantity_ordered) from job_purchase_order_items where job_id = :'j3'), 10::numeric, 'J3 still has 10 on order');

-- ---- jobs-2: Adjust can set a count to 0, never below
select lives_ok($$select record_inventory_transaction('receive', '00000000-0000-0000-0000-0000000000e1', 5, null, '00000000-0000-0000-0000-0000000000d1')$$,
  'O receives 5');
select lives_ok($$select record_inventory_transaction('adjust', '00000000-0000-0000-0000-0000000000e1', 0, null, '00000000-0000-0000-0000-0000000000d1')$$,
  'O adjusts the count to 0');
select is((select quantity from inventory_stock where location_id = '00000000-0000-0000-0000-0000000000d1'), 0::numeric, 'the stock reads 0');
select throws_ok($$select record_inventory_transaction('adjust', '00000000-0000-0000-0000-0000000000e1', -1, null, '00000000-0000-0000-0000-0000000000d1')$$,
  '22023', null, 'a negative count is refused');

select * from finish();
rollback;
