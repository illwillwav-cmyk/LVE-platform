begin;
create extension if not exists pgtap with schema extensions;
select plan(19);

-- O = office; T on J1; T2 on J2 (T is not on J2). One catalogue item; Main warehouse.
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'o@example.test'),
  ('00000000-0000-0000-0000-00000000000b', 't@example.test'),
  ('00000000-0000-0000-0000-00000000000c', 't2@example.test');
insert into profiles (id, full_name, role) values
  ('00000000-0000-0000-0000-00000000000a', 'O', 'office'),
  ('00000000-0000-0000-0000-00000000000b', 'T', 'tech'),
  ('00000000-0000-0000-0000-00000000000c', 'T2', 'tech');
insert into customers (id, name) values ('00000000-0000-0000-0000-0000000000c1', 'Cust');
insert into items (id, name) values ('00000000-0000-0000-0000-0000000000d1', 'Dome camera');
insert into inventory_locations (id, name, location_type) values ('00000000-0000-0000-0000-0000000000e1', 'Main warehouse', 'warehouse');
select '00000000-0000-0000-0000-0000000000d1' as item, '00000000-0000-0000-0000-0000000000e1' as main,
       '00000000-0000-0000-0000-00000000000b' as t, '00000000-0000-0000-0000-00000000000c' as t2 \gset

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select create_estimate('S1', '00000000-0000-0000-0000-0000000000c1');
select create_estimate('S2', '00000000-0000-0000-0000-0000000000c1');
select accept_estimate_to_job(e.id, '{}', 1000, format('[{"section_id":"%s","material_cost_cents":0,"labour_cost_cents":0,"labour_hours":8,"overhead_cents":0,"material_sell_cents":0,"labour_sell_cents":0,"sell_cents":1000}]', s.id)::jsonb, '[]')
  from estimates e join estimate_sections s on s.version_id = e.current_version_id where e.title = 'S1';
select accept_estimate_to_job(e.id, '{}', 1000, format('[{"section_id":"%s","material_cost_cents":0,"labour_cost_cents":0,"labour_hours":8,"overhead_cents":0,"material_sell_cents":0,"labour_sell_cents":0,"sell_cents":1000}]', s.id)::jsonb, '[]')
  from estimates e join estimate_sections s on s.version_id = e.current_version_id where e.title = 'S2';
select j.id as j1, t.id as task1 from jobs j join tasks t on t.job_id = j.id join estimates e on e.id = j.estimate_id where e.title = 'S1' \gset
select j.id as j2, t.id as task2 from jobs j join tasks t on t.job_id = j.id join estimates e on e.id = j.estimate_id where e.title = 'S2' \gset
insert into task_assignees (task_id, job_id, user_id) values (:'task1', :'j1', :'t'), (:'task2', :'j2', :'t2');

-- Visits: one today, one tomorrow (Arizona days)
insert into job_schedules (id, job_id, starts_at, ends_at) values
  ('00000000-0000-0000-0000-0000000000f1', :'j1', now(), now() + interval '1 hour'),
  ('00000000-0000-0000-0000-0000000000f2', :'j1', now() + interval '1 day', now() + interval '25 hours');
select is((select status from job_schedules where id = '00000000-0000-0000-0000-0000000000f1'), 'scheduled', 'a new visit is scheduled');
select throws_ok($$update job_schedules set status = 'maybe' where id = '00000000-0000-0000-0000-0000000000f1'$$, '23514', null, 'only the four statuses');

-- Receiving: 0 -> 10 -> 12 -> 10
insert into job_purchase_orders (id, job_id, vendor_name, po_number, receive_location_id)
  values ('00000000-0000-0000-0000-0000000000a1', :'j1', 'ADI', 'PO-77', :'main');
insert into job_purchase_order_items (id, po_id, job_id, item_id, description, quantity_ordered) values
  ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000a1', :'j1', :'item', 'Dome camera', 12),
  ('00000000-0000-0000-0000-0000000000b2', '00000000-0000-0000-0000-0000000000a1', :'j1', null, 'Misc hardware', 5);
update job_purchase_order_items set quantity_received = 10 where id = '00000000-0000-0000-0000-0000000000b1';
update job_purchase_order_items set quantity_received = 12 where id = '00000000-0000-0000-0000-0000000000b1';
select is((select quantity from inventory_stock where location_id = :'main' and item_id = :'item'), 12::numeric, 'receiving 10 then 12 stocks 12');
select results_eq($$select quantity, note from inventory_transactions where transaction_type = 'receive' order by quantity desc$$,
  $$values (10::numeric, 'PO PO-77'), (2::numeric, 'PO PO-77')$$, 'two receipts, the second only the difference, named by PO');
select is((select job_id from inventory_transactions where quantity = 2), :'j1'::uuid, 'a receipt names the PO''s job');
update job_purchase_order_items set quantity_received = 10 where id = '00000000-0000-0000-0000-0000000000b1';
select is((select quantity from inventory_stock where location_id = :'main' and item_id = :'item'), 12::numeric, 'lowering the received quantity takes nothing back');
update job_purchase_order_items set quantity_received = 12 where id = '00000000-0000-0000-0000-0000000000b1';
select is((select quantity from inventory_stock where location_id = :'main' and item_id = :'item'), 12::numeric, 'raising it again to 12 adds nothing twice');
update job_purchase_order_items set quantity_received = 5 where id = '00000000-0000-0000-0000-0000000000b2';
select is((select count(*)::int from inventory_transactions), 2, 'a line with no catalogue item is received on the PO only');
-- a PO with no receive location
insert into job_purchase_orders (id, job_id, vendor_name) values ('00000000-0000-0000-0000-0000000000a2', :'j1', 'Wesco');
select is((select receive_location_id from job_purchase_orders where id = '00000000-0000-0000-0000-0000000000a2'),
  (select id from inventory_locations where location_type = 'warehouse' order by created_at, id limit 1), 'a new PO receives into the first warehouse');
update job_purchase_orders set receive_location_id = null where id = '00000000-0000-0000-0000-0000000000a2';
insert into job_purchase_order_items (id, po_id, job_id, item_id, quantity_ordered)
  values ('00000000-0000-0000-0000-0000000000b3', '00000000-0000-0000-0000-0000000000a2', :'j1', :'item', 3);
update job_purchase_order_items set quantity_received = 3 where id = '00000000-0000-0000-0000-0000000000b3';
select is((select quantity from inventory_stock where location_id = :'main' and item_id = :'item'), 12::numeric, 'a PO with no receive location adds no stock');

-- A walk converts to a numbered estimate; one with no customer is asked for it
insert into job_walks (id, title, customer_id) values ('00000000-0000-0000-0000-0000000000a5', 'Walk A', '00000000-0000-0000-0000-0000000000c1');
insert into job_walk_items (walk_id, category, description, quantity) values ('00000000-0000-0000-0000-0000000000a5', 'device', 'Dome camera', 4);
insert into job_walks (id, title, customer_name) values ('00000000-0000-0000-0000-0000000000a6', 'Walk B', 'Prospect');
select convert_job_walk_to_estimate('00000000-0000-0000-0000-0000000000a5') as walk_est \gset
select isnt((select estimate_number from estimates where id = :'walk_est'), null, 'a converted walk is a numbered estimate');
select is((select sum(quantity)::int from estimate_lines l join estimates e on e.current_version_id = l.version_id where e.title = 'Walk A'), 4, 'with its items as lines');
select throws_ok($$select convert_job_walk_to_estimate('00000000-0000-0000-0000-0000000000a6')$$, '23514', null, 'a walk with no customer asks for one');

-- as T
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select throws_ok(format($$select record_inventory_transaction('consume', %L, 1, %L, null, %L)$$, :'item', :'main', :'j2'),
  '42501', null, 'a tech cannot charge stock to a job that is not theirs');
select lives_ok(format($$select record_inventory_transaction('consume', %L, 1, %L, null, %L)$$, :'item', :'main', :'j1'), 'on their own job they can');
select is((select quantity from inventory_stock where location_id = :'main' and item_id = :'item'), 11::numeric, 'and the stock goes down');
-- the check-in moves today's visit only
insert into time_entries (job_id) values (:'j1');
reset role;
select is((select job_id from inventory_transactions where transaction_type = 'consume'), :'j1'::uuid, 'the use is charged to the job');
select is((select status from job_schedules where id = '00000000-0000-0000-0000-0000000000f1'), 'in_progress', 'a check-in moves today''s visit to In progress');
select is((select status from job_schedules where id = '00000000-0000-0000-0000-0000000000f2'), 'scheduled', 'tomorrow''s stays Scheduled');

select * from finish();
rollback;
