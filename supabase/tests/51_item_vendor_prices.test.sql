begin;
create extension if not exists pgtap with schema extensions;
select plan(24);

-- Fixtures as postgres
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'o@example.test'),
  ('00000000-0000-0000-0000-00000000000b', 't@example.test'),
  ('00000000-0000-0000-0000-00000000000d', 's@example.test');
insert into profiles (id, full_name, role) values
  ('00000000-0000-0000-0000-00000000000a', 'O', 'office'),
  ('00000000-0000-0000-0000-00000000000b', 'T', 'tech'),
  ('00000000-0000-0000-0000-00000000000d', 'S', 'supervisor');

insert into suppliers (id, name) values
  ('00000000-0000-0000-0000-000000000101', 'ADI'),
  ('00000000-0000-0000-0000-000000000102', 'Wesco'),
  ('00000000-0000-0000-0000-000000000103', 'Graybar');

insert into items (id, name, unit_cost_cents) values
  ('00000000-0000-0000-0000-000000000201', 'Dome camera', 10000);

insert into customers (id, name) values ('00000000-0000-0000-0000-000000000301', 'Cust');
insert into properties (id, customer_id, street1, city)
  values ('00000000-0000-0000-0000-000000000302', '00000000-0000-0000-0000-000000000301', '1 Main', 'Mesa');

-- Office manages vendor prices and sync triggers
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';

insert into item_vendor_prices (item_id, supplier_id, unit_cost_cents, vendor_part_number) values
  ('00000000-0000-0000-0000-000000000201', '00000000-0000-0000-0000-000000000101', 13500, 'ADI-CAM-1'),
  ('00000000-0000-0000-0000-000000000201', '00000000-0000-0000-0000-000000000102', 12900, 'WS-CAM-1');

-- 1. Setting supplier_id to ADI pulls ADI price (13500)
update items set supplier_id = '00000000-0000-0000-0000-000000000101'
  where id = '00000000-0000-0000-0000-000000000201';
select is(
  (select unit_cost_cents from items where id = '00000000-0000-0000-0000-000000000201'),
  13500::numeric(12,4),
  'setting preferred vendor to ADI sets item cost to 13500'
);

-- 2. Updating ADI price to 14000 updates item cost to 14000
update item_vendor_prices set unit_cost_cents = 14000
  where item_id = '00000000-0000-0000-0000-000000000201'
    and supplier_id = '00000000-0000-0000-0000-000000000101';
select is(
  (select unit_cost_cents from items where id = '00000000-0000-0000-0000-000000000201'),
  14000::numeric(12,4),
  'updating preferred vendor price updates item cost to 14000'
);

-- 3. Updating non-preferred vendor (Wesco) leaves item cost at 14000
update item_vendor_prices set unit_cost_cents = 12950
  where item_id = '00000000-0000-0000-0000-000000000201'
    and supplier_id = '00000000-0000-0000-0000-000000000102';
select is(
  (select unit_cost_cents from items where id = '00000000-0000-0000-0000-000000000201'),
  14000::numeric(12,4),
  'updating non-preferred vendor price leaves item cost at 14000'
);

-- Reset Wesco to 12900 then switch preferred to Wesco
update item_vendor_prices set unit_cost_cents = 12900
  where item_id = '00000000-0000-0000-0000-000000000201'
    and supplier_id = '00000000-0000-0000-0000-000000000102';
update items set supplier_id = '00000000-0000-0000-0000-000000000102'
  where id = '00000000-0000-0000-0000-000000000201';
select is(
  (select unit_cost_cents from items where id = '00000000-0000-0000-0000-000000000201'),
  12900::numeric(12,4),
  'switching preferred vendor to Wesco sets item cost to 12900'
);

-- 5-6. Editing item cost to 12000 updates Wesco price and leaves ADI untouched
update items set unit_cost_cents = 12000
  where id = '00000000-0000-0000-0000-000000000201';
select is(
  (select unit_cost_cents from item_vendor_prices
    where item_id = '00000000-0000-0000-0000-000000000201'
      and supplier_id = '00000000-0000-0000-0000-000000000102'),
  12000::numeric(12,4),
  'editing item cost updates preferred vendor (Wesco) price to 12000'
);
select is(
  (select unit_cost_cents from item_vendor_prices
    where item_id = '00000000-0000-0000-0000-000000000201'
      and supplier_id = '00000000-0000-0000-0000-000000000101'),
  14000::numeric(12,4),
  'editing item cost does not change non-preferred vendor (ADI) price'
);

-- 7-8. Switching preferred to vendor with no price (Graybar) leaves cost and creates no price row
update items set supplier_id = '00000000-0000-0000-0000-000000000103'
  where id = '00000000-0000-0000-0000-000000000201';
select is(
  (select unit_cost_cents from items where id = '00000000-0000-0000-0000-000000000201'),
  12000::numeric(12,4),
  'switching to vendor with no price leaves item cost unchanged'
);
select is(
  (select count(*)::int from item_vendor_prices
    where item_id = '00000000-0000-0000-0000-000000000201'
      and supplier_id = '00000000-0000-0000-0000-000000000103'),
  0,
  'switching to vendor with no price does not create a vendor price row'
);

-- 9-11. Deleting preferred supplier cascades its price, sets supplier_id null, leaves cost
update items set supplier_id = '00000000-0000-0000-0000-000000000102'
  where id = '00000000-0000-0000-0000-000000000201';
delete from suppliers where id = '00000000-0000-0000-0000-000000000102';
select is(
  (select supplier_id from items where id = '00000000-0000-0000-0000-000000000201'),
  null::uuid,
  'deleting preferred supplier sets items.supplier_id to null'
);
select is(
  (select count(*)::int from item_vendor_prices where supplier_id = '00000000-0000-0000-0000-000000000102'),
  0,
  'deleting supplier cascades its vendor price rows'
);
select is(
  (select unit_cost_cents from items where id = '00000000-0000-0000-0000-000000000201'),
  12000::numeric(12,4),
  'deleting preferred supplier leaves item cost unchanged'
);

-- 12-13. Bulk update of 500 item costs finishes cleanly (no trigger recursion loop)
insert into items (name, supplier_id, unit_cost_cents)
  select 'Bulk item ' || g, '00000000-0000-0000-0000-000000000101', 1000
  from generate_series(1, 500) g;
insert into item_vendor_prices (item_id, supplier_id, unit_cost_cents)
  select id, '00000000-0000-0000-0000-000000000101', 1000
  from items where name like 'Bulk item %';
select lives_ok(
  $$update items set unit_cost_cents = 1500 where name like 'Bulk item %'$$,
  'updating 500 item costs in one statement finishes without recursion'
);
select is(
  (select count(*)::int from item_vendor_prices vp join items i on i.id = vp.item_id
    where i.name like 'Bulk item %' and vp.unit_cost_cents = 1500),
  500,
  'all 500 vendor prices synced to 1500'
);

-- 14-15. PO line default cost prefers vendor price for PO supplier, else item cost
insert into suppliers (id, name) values ('00000000-0000-0000-0000-000000000104', 'Wesco2');
insert into item_vendor_prices (item_id, supplier_id, unit_cost_cents)
  values ('00000000-0000-0000-0000-000000000201', '00000000-0000-0000-0000-000000000104', 12900);
update items set supplier_id = '00000000-0000-0000-0000-000000000101'
  where id = '00000000-0000-0000-0000-000000000201';  -- item prefers ADI (14000)

select create_job_from_site('00000000-0000-0000-0000-000000000301', '00000000-0000-0000-0000-000000000302', 'Vendor PO test', '') as j1 \gset
insert into job_purchase_orders (id, job_id, supplier_id, vendor_name) values
  ('00000000-0000-0000-0000-000000000401', :'j1', '00000000-0000-0000-0000-000000000104', 'Wesco2'),
  ('00000000-0000-0000-0000-000000000402', :'j1', '00000000-0000-0000-0000-000000000103', 'Graybar');
insert into job_purchase_order_items (id, po_id, job_id, item_id, description, quantity_ordered) values
  ('00000000-0000-0000-0000-000000000501', '00000000-0000-0000-0000-000000000401', :'j1', '00000000-0000-0000-0000-000000000201', 'Dome camera', 2),
  ('00000000-0000-0000-0000-000000000502', '00000000-0000-0000-0000-000000000402', :'j1', '00000000-0000-0000-0000-000000000201', 'Dome camera', 2);

select is(
  (select unit_cost_cents from job_purchase_order_item_costs where po_item_id = '00000000-0000-0000-0000-000000000501'),
  12900::numeric(12,4),
  'PO line for Wesco PO on item preferring ADI takes Wesco price (12900)'
);
select is(
  (select unit_cost_cents from job_purchase_order_item_costs where po_item_id = '00000000-0000-0000-0000-000000000502'),
  14000::numeric(12,4),
  'PO line for vendor with no price takes item cost (14000)'
);

-- a credit item with a negative catalogue cost: its PO line costs 0, and editing the cost of an item that has a
-- preferred vendor price never breaks on the vendor price's ">= 0" rule
insert into items (id, name, unit_cost_cents) values ('00000000-0000-0000-0000-000000000209', 'Rebate credit', -5000);
insert into job_purchase_order_items (id, po_id, job_id, item_id, description, quantity_ordered) values
  ('00000000-0000-0000-0000-000000000509', '00000000-0000-0000-0000-000000000402', :'j1', '00000000-0000-0000-0000-000000000209', 'Rebate credit', 1);
select is((select unit_cost_cents from job_purchase_order_item_costs where po_item_id = '00000000-0000-0000-0000-000000000509'),
  0::numeric(12,4), 'a PO line on a negative-cost credit item costs 0');
select lives_ok($$update items set unit_cost_cents = -100 where id = '00000000-0000-0000-0000-000000000201'$$,
  'a negative cost on an item with a preferred vendor price saves (the vendor price is left alone)');

-- 16-17. Supervisor sees 0 rows and gets 42501 on insert
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000d","role":"authenticated"}';
select is((select count(*)::int from item_vendor_prices), 0, 'supervisor sees 0 vendor price rows');
select throws_ok(
  $$insert into item_vendor_prices (item_id, supplier_id, unit_cost_cents)
    values ('00000000-0000-0000-0000-000000000201', '00000000-0000-0000-0000-000000000103', 100)$$,
  '42501', null,
  'supervisor cannot insert into item_vendor_prices'
);

-- 18-19. Tech sees 0 rows and gets 42501 on insert
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select is((select count(*)::int from item_vendor_prices), 0, 'tech sees 0 vendor price rows');
select throws_ok(
  $$insert into item_vendor_prices (item_id, supplier_id, unit_cost_cents)
    values ('00000000-0000-0000-0000-000000000201', '00000000-0000-0000-0000-000000000103', 100)$$,
  '42501', null,
  'tech cannot insert into item_vendor_prices'
);

-- 20-22. Anon has no execute on the three new trigger functions
reset role;
select is(has_function_privilege('anon', 'private.vendor_price_to_item()', 'execute'), false, 'anon cannot execute vendor_price_to_item');
select is(has_function_privilege('anon', 'private.item_supplier_to_cost()', 'execute'), false, 'anon cannot execute item_supplier_to_cost');
select is(has_function_privilege('anon', 'private.item_cost_to_vendor_price()', 'execute'), false, 'anon cannot execute item_cost_to_vendor_price');

select * from finish();
rollback;
