begin;
create extension if not exists pgtap with schema extensions;
select plan(49);

-- 20261201010000_sites_catalogue_pricing.sql. O = office, T = tech (on J1 at P1), S = supervisor.
-- Customers A (Clover) and B; vendors ADI and Anixter; a camera with a vendor price at each.
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'o@example.test'),
  ('00000000-0000-0000-0000-00000000000b', 't@example.test'),
  ('00000000-0000-0000-0000-00000000000d', 's@example.test');
insert into profiles (id, full_name, role) values
  ('00000000-0000-0000-0000-00000000000a', 'O', 'office'),
  ('00000000-0000-0000-0000-00000000000b', 'T', 'tech'),
  ('00000000-0000-0000-0000-00000000000d', 'S', 'supervisor');
insert into customers (id, name, company_name) values
  ('00000000-0000-0000-0000-0000000000c1', '', 'Clover'),
  ('00000000-0000-0000-0000-0000000000c2', 'Other Co', '');
insert into properties (id, customer_id, name, street1, city, is_archived) values
  ('00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-0000000000c1', 'Plant', '1 Main St', 'Phoenix', false),
  ('00000000-0000-0000-0000-0000000000f2', '00000000-0000-0000-0000-0000000000c1', '', '2 Side St', 'Phoenix', false),
  ('00000000-0000-0000-0000-0000000000f3', '00000000-0000-0000-0000-0000000000c1', '', '3 Old St', 'Phoenix', true),
  ('00000000-0000-0000-0000-0000000000f4', '00000000-0000-0000-0000-0000000000c2', '', '4 B St', 'Mesa', false);
insert into jobs (id, job_number, customer_id, property_id, title) values
  ('00000000-0000-0000-0000-000000001001', 98001, '00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000f1', 'J1'),
  ('00000000-0000-0000-0000-000000001002', 98002, '00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000f1', 'J2'),
  ('00000000-0000-0000-0000-000000001004', 98004, '00000000-0000-0000-0000-0000000000c2', '00000000-0000-0000-0000-0000000000f4', 'J4');
insert into tasks (id, job_id, title) values ('00000000-0000-0000-0000-000000002001', '00000000-0000-0000-0000-000000001001', 'General');
insert into task_assignees (task_id, job_id, user_id)
  values ('00000000-0000-0000-0000-000000002001', '00000000-0000-0000-0000-000000001001', '00000000-0000-0000-0000-00000000000b');
insert into suppliers (id, name) values
  ('00000000-0000-0000-0000-0000000000e8', 'ADI'), ('00000000-0000-0000-0000-0000000000e9', 'Anixter');
insert into items (id, name, unit_cost_cents) values ('00000000-0000-0000-0000-0000000000e1', 'Dome camera', 20000);
insert into item_vendor_prices (item_id, supplier_id, unit_cost_cents) values
  ('00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-0000000000e8', 19000),
  ('00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-0000000000e9', 19500);

-- fixtures that skip the field guards (as postgres): J2 is complete and older; check-ins at P1, one a bad fix 5 km away
set local session_replication_role = replica;
update jobs set status = 'complete', created_at = '2025-06-01 12:00-07' where id = '00000000-0000-0000-0000-000000001002';
update jobs set created_at = '2026-03-10 23:30-07' where id = '00000000-0000-0000-0000-000000001001';
insert into time_entries (job_id, user_id, started_at, ended_at, checkin_lat, checkin_lng) values
  ('00000000-0000-0000-0000-000000001001', '00000000-0000-0000-0000-00000000000b', now() - interval '3 days', now() - interval '3 days' + interval '1 hour', 33.4000, -112.0000),
  ('00000000-0000-0000-0000-000000001001', '00000000-0000-0000-0000-00000000000b', now() - interval '2 days', now() - interval '2 days' + interval '1 hour', 33.4002, -112.0002),
  ('00000000-0000-0000-0000-000000001002', '00000000-0000-0000-0000-00000000000b', now() - interval '1 day', now() - interval '1 day' + interval '1 hour', 33.4004, -112.0004),
  ('00000000-0000-0000-0000-000000001002', '00000000-0000-0000-0000-00000000000b', now() - interval '4 days', now() - interval '4 days' + interval '1 hour', 33.4450, -112.0000);
set local session_replication_role = origin;

-- 1. columns and settings
select has_column('public', 'customer_item_costs', 'expires_on', 'a special cost can expire');
select is((select price_check_days from company_settings), 90, 'the company checks prices every 90 days by default');
select throws_ok($$update company_settings set price_check_days = 0$$, '23514', null, 'the company setting is at least a day');
select throws_ok($$update items set price_check_days = 3651 where id = '00000000-0000-0000-0000-0000000000e1'$$, '23514', null,
  'an item override is at most ten years');
select lives_ok($$update items set price_check_days = null where id = '00000000-0000-0000-0000-0000000000e1'$$, 'an empty override uses the company setting');

-- 2. an item's own cost stamps cost_updated_at only when the cost changes
update items set cost_updated_at = '2025-01-01' where id = '00000000-0000-0000-0000-0000000000e1';
update items set name = 'Dome camera 4MP' where id = '00000000-0000-0000-0000-0000000000e1';
select is((select cost_updated_at from items where id = '00000000-0000-0000-0000-0000000000e1'), '2025-01-01'::timestamptz,
  'renaming an item does not refresh its price age');
update items set unit_cost_cents = 20500 where id = '00000000-0000-0000-0000-0000000000e1';
select is((select cost_updated_at from items where id = '00000000-0000-0000-0000-0000000000e1'), now(), 'a new cost is stamped now');
update items set cost_updated_at = '2025-01-01' where id = '00000000-0000-0000-0000-0000000000e1';
update items set supplier_id = '00000000-0000-0000-0000-0000000000e8' where id = '00000000-0000-0000-0000-0000000000e1';
select is((select (unit_cost_cents, cost_updated_at)::text from items where id = '00000000-0000-0000-0000-0000000000e1'),
  (19000.0000::numeric(12,4), now())::text, 'choosing a vendor pulls its price and stamps the cost too');

-- 3. a vendor price: requested, then a new price clears the request (Review focus 4)
update item_vendor_prices set updated_at = '2025-01-01', price_requested_at = '2026-11-01'
 where supplier_id = '00000000-0000-0000-0000-0000000000e9';
update item_vendor_prices set vendor_part_number = 'AX-1' where supplier_id = '00000000-0000-0000-0000-0000000000e9';
select is((select price_requested_at from item_vendor_prices where supplier_id = '00000000-0000-0000-0000-0000000000e9'),
  '2026-11-01'::timestamptz, 'a part-number edit keeps the pricing request');
update item_vendor_prices set unit_cost_cents = 19400 where supplier_id = '00000000-0000-0000-0000-0000000000e9';
select is((select (updated_at, price_requested_at)::text from item_vendor_prices where supplier_id = '00000000-0000-0000-0000-0000000000e9'),
  (now(), null::timestamptz)::text, 'a new vendor price is dated today and clears the request');
update item_vendor_prices set updated_at = '2025-01-01', price_requested_at = now() where supplier_id = '00000000-0000-0000-0000-0000000000e9';
select is((select updated_at from item_vendor_prices where supplier_id = '00000000-0000-0000-0000-0000000000e9'), '2025-01-01'::timestamptz,
  'recording a request leaves the price date alone');
select is((select cost_updated_at from items where id = '00000000-0000-0000-0000-0000000000e1'), now(),
  'the item''s own cost date is separate from its vendor prices');

-- 4. special costs, as O
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
-- devices at P1: two active (one under warranty through today), one removed
insert into devices (property_id, device_type, label, location, status, warranty_ends) values
  ('00000000-0000-0000-0000-0000000000f1', 'camera', 'C1', 'Gate', 'active', (now() at time zone 'America/Phoenix')::date),
  ('00000000-0000-0000-0000-0000000000f1', 'camera', 'C2', 'Gate', 'active', (now() at time zone 'America/Phoenix')::date - 1),
  ('00000000-0000-0000-0000-0000000000f1', 'camera', 'C3', 'Gate', 'removed', '2099-01-01');
select lives_ok($$insert into customer_item_costs (customer_id, item_id, unit_cost_cents, note)
  values ('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000e1', 15000, 'SPA #1234')$$, 'the office adds a special cost');
select throws_ok($$insert into customer_item_costs (customer_id, item_id, unit_cost_cents)
  values ('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000e1', 14000)$$, '23505', null, 'one special cost per customer and item');
select throws_ok($$insert into customer_item_costs (customer_id, item_id, unit_cost_cents)
  values ('00000000-0000-0000-0000-0000000000c2', '00000000-0000-0000-0000-0000000000e1', -1)$$, '23514', null, 'a special cost is not negative');
select is((select (note, supplier_id, expires_on)::text from customer_item_costs), ('SPA #1234', null::uuid, null::date)::text,
  'no vendor and no expiry by default');
reset role;
update customer_item_costs set updated_at = '2025-01-01';
set local role authenticated;
update customer_item_costs set note = 'SPA #1235';
select is((select updated_at from customer_item_costs), now(), 'editing a special cost dates it');
-- Mark price confirmed, as O: a vendor said "same price", so the price is dated today and the request cleared, amount unchanged
update item_vendor_prices set updated_at = now(), price_requested_at = null where item_id = '00000000-0000-0000-0000-0000000000e1';
select is((select (unit_cost_cents, updated_at, price_requested_at)::text from item_vendor_prices where supplier_id = '00000000-0000-0000-0000-0000000000e9'),
  (19400.0000::numeric(12,4), now(), null::timestamptz)::text, 'the office marks a vendor price confirmed');
reset role;
update items set cost_updated_at = '2025-01-01' where id = '00000000-0000-0000-0000-0000000000e1';
set local role authenticated;
update items set cost_updated_at = now() where id = '00000000-0000-0000-0000-0000000000e1';
select is((select (unit_cost_cents, cost_updated_at)::text from items where id = '00000000-0000-0000-0000-0000000000e1'),
  (19000.0000::numeric(12,4), now())::text, 'the office marks an item''s own cost confirmed');

-- 5. the PO default cost (Review focus 2), as O
insert into job_purchase_orders (id, job_id, supplier_id, vendor_name) values
  ('00000000-0000-0000-0000-000000004001', '00000000-0000-0000-0000-000000001001', '00000000-0000-0000-0000-0000000000e9', 'Anixter'),
  ('00000000-0000-0000-0000-000000004004', '00000000-0000-0000-0000-000000001004', '00000000-0000-0000-0000-0000000000e9', 'Anixter');
insert into job_purchase_order_items (id, po_id, job_id, item_id, description, quantity_ordered) values
  ('00000000-0000-0000-0000-000000004101', '00000000-0000-0000-0000-000000004001', '00000000-0000-0000-0000-000000001001', '00000000-0000-0000-0000-0000000000e1', 'Cam', 1),
  ('00000000-0000-0000-0000-000000004104', '00000000-0000-0000-0000-000000004004', '00000000-0000-0000-0000-000000001004', '00000000-0000-0000-0000-0000000000e1', 'Cam', 1);
select is((select unit_cost_cents from job_purchase_order_item_costs where po_item_id = '00000000-0000-0000-0000-000000004101'), 15000.0000,
  'a PO for Clover''s job takes Clover''s special cost');
select is((select unit_cost_cents from job_purchase_order_item_costs where po_item_id = '00000000-0000-0000-0000-000000004104'), 19400.0000,
  'a PO for another customer''s job takes the vendor price');
update customer_item_costs set supplier_id = '00000000-0000-0000-0000-0000000000e8';
insert into job_purchase_order_items (id, po_id, job_id, item_id, description, quantity_ordered) values
  ('00000000-0000-0000-0000-000000004102', '00000000-0000-0000-0000-000000004001', '00000000-0000-0000-0000-000000001001', '00000000-0000-0000-0000-0000000000e1', 'Cam', 1);
select is((select unit_cost_cents from job_purchase_order_item_costs where po_item_id = '00000000-0000-0000-0000-000000004102'), 19400.0000,
  'a special cost from ADI does not price an Anixter PO');
update customer_item_costs set supplier_id = '00000000-0000-0000-0000-0000000000e9', expires_on = (now() at time zone 'America/Phoenix')::date;
insert into job_purchase_order_items (id, po_id, job_id, item_id, description, quantity_ordered) values
  ('00000000-0000-0000-0000-000000004103', '00000000-0000-0000-0000-000000004001', '00000000-0000-0000-0000-000000001001', '00000000-0000-0000-0000-0000000000e1', 'Cam', 1);
select is((select unit_cost_cents from job_purchase_order_item_costs where po_item_id = '00000000-0000-0000-0000-000000004103'), 15000.0000,
  'a special cost from Anixter that expires today still prices an Anixter PO');
update customer_item_costs set expires_on = (now() at time zone 'America/Phoenix')::date - 1;
insert into job_purchase_order_items (id, po_id, job_id, item_id, description, quantity_ordered) values
  ('00000000-0000-0000-0000-000000004105', '00000000-0000-0000-0000-000000004001', '00000000-0000-0000-0000-000000001001', '00000000-0000-0000-0000-0000000000e1', 'Cam', 1);
select is((select unit_cost_cents from job_purchase_order_item_costs where po_item_id = '00000000-0000-0000-0000-000000004105'), 19400.0000,
  'an expired special cost is never used');
update customer_item_costs set expires_on = null;

-- 6. site summaries, as O (Review focus 5)
create temp table ss on commit drop as select * from json_to_recordset(site_summaries()) as x(
  id uuid, name text, street1 text, customer_name text, open_jobs int, last_job_on date, device_count int, warranty_devices int,
  pin_lat float8, pin_lng float8, checkins int);
select results_eq($$select id from ss$$,
  $$values ('00000000-0000-0000-0000-0000000000f1'::uuid), ('00000000-0000-0000-0000-0000000000f2'::uuid), ('00000000-0000-0000-0000-0000000000f4'::uuid)$$,
  'one row per site in id order, archived sites left out');
select is((select (name, customer_name, open_jobs, last_job_on, device_count, warranty_devices)::text from ss
            where id = '00000000-0000-0000-0000-0000000000f1'),
  ('Plant', 'Clover', 1, '2026-03-10'::date, 2, 1)::text,
  'P1: the customer''s company name, one open job, the latest job''s Phoenix day, two active devices, one under warranty');
select is((select (round(pin_lat::numeric, 4), round(pin_lng::numeric, 4), checkins)::text from ss
            where id = '00000000-0000-0000-0000-0000000000f1'),
  (33.4002::numeric, -112.0002::numeric, 4)::text, 'the pin ignores the check-in 5 km away');
select is((select (pin_lat, pin_lng, checkins, open_jobs, last_job_on, device_count)::text from ss
            where id = '00000000-0000-0000-0000-0000000000f2'),
  (null::float8, null::float8, 0, 0, null::date, 0)::text, 'a site nobody checked in at has no pin, no jobs and no devices');
select is((select customer_name from ss where id = '00000000-0000-0000-0000-0000000000f4'), 'Other Co',
  'the customer''s name when it has no company');
reset role;
update customers set name = 'Pat Smith' where id = '00000000-0000-0000-0000-0000000000c1';
set local role authenticated;
select is((select x->>'customer_name' from json_array_elements(site_summaries()) x where x->>'id' = '00000000-0000-0000-0000-0000000000f1'),
  'Clover', 'the company name comes first when a customer has both, as everywhere else');

-- 7. the money wall (Review focus 1): a tech on J1 and a supervisor read none of it and write none of it
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select cmp_ok((select count(*)::int from jobs), '>', 0, 'the tech is on a job at P1');
select is((select count(*)::int from customer_item_costs), 0, 'a tech reads no special cost');
select is(site_summaries()::text, '[]', 'a tech reads no site summary, not even their own job''s site');
select throws_ok($$insert into customer_item_costs (customer_id, item_id, unit_cost_cents)
  values ('00000000-0000-0000-0000-0000000000c2', '00000000-0000-0000-0000-0000000000e1', 1)$$, '42501', null, 'a tech cannot add a special cost');
update customer_item_costs set unit_cost_cents = 1;
delete from customer_item_costs;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000d","role":"authenticated"}';
select cmp_ok((select count(*)::int from properties), '>', 0, 'the supervisor can read sites');
select is((select count(*)::int from customer_item_costs), 0, 'a supervisor reads no special cost');
select is(site_summaries()::text, '[]', 'a supervisor reads no site summary');
select throws_ok($$insert into customer_item_costs (customer_id, item_id, unit_cost_cents)
  values ('00000000-0000-0000-0000-0000000000c2', '00000000-0000-0000-0000-0000000000e1', 1)$$, '42501', null, 'a supervisor cannot add a special cost');
update customer_item_costs set unit_cost_cents = 1;
delete from customer_item_costs;
reset role;
select is((select (unit_cost_cents, count(*) over ())::text from customer_item_costs), (15000.0000::numeric(12,4), 1::bigint)::text,
  'the tech''s and supervisor''s update and delete changed nothing');

-- 8. a deleted vendor takes its special costs with it: a cost that vendor gave must not price every vendor's PO
delete from suppliers where id = '00000000-0000-0000-0000-0000000000e9';
select is((select count(*)::int from customer_item_costs), 0, 'deleting the vendor deletes the special cost it gave');

-- 9. signed-out visitors: nothing
select is(has_table_privilege('anon', 'public.customer_item_costs', 'select'), false, 'anon cannot read special costs');
select is(has_function_privilege('anon', 'public.site_summaries()', 'execute'), false, 'anon cannot read site summaries');
set local role anon;
select throws_ok($$select site_summaries()$$, '42501', null, 'a signed-out call is refused');
reset role;
select is(has_function_privilege('anon', 'private.touch_item_cost_updated_at()', 'execute'), false, 'anon: cost-date trigger');
select is(has_function_privilege('anon', 'private.touch_vendor_price_updated_at()', 'execute'), false, 'anon: vendor-price trigger');
select is(has_function_privilege('anon', 'private.touch_customer_item_cost_updated_at()', 'execute'), false, 'anon: special-cost trigger');
select is(has_function_privilege('anon', 'private.po_line_default_cost()', 'execute'), false, 'anon: PO cost trigger');
select is_empty($$select p.proname from pg_proc p where p.prosecdef and p.proname in
  ('touch_item_cost_updated_at','touch_vendor_price_updated_at','touch_customer_item_cost_updated_at','po_line_default_cost')$$,
  'none of the new triggers is security definer');
select ok((select 'search_path=""' = any(proconfig) from pg_proc where oid = 'public.site_summaries()'::regprocedure),
  'site_summaries runs with an empty search path');
select * from finish();
rollback;
