begin;
create extension if not exists pgtap with schema extensions;
select plan(36);

-- Slice 5 Task 1: job_hours_used (security invoker) and job_material_actuals (security invoker, office only).
-- O = office, S = supervisor, T on J1, T2 on J2 only.
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'o@example.test'),
  ('00000000-0000-0000-0000-00000000000b', 't@example.test'),
  ('00000000-0000-0000-0000-00000000000c', 't2@example.test'),
  ('00000000-0000-0000-0000-00000000000d', 's@example.test');
insert into profiles (id, full_name, role) values
  ('00000000-0000-0000-0000-00000000000a', 'O', 'office'),
  ('00000000-0000-0000-0000-00000000000b', 'T', 'tech'),
  ('00000000-0000-0000-0000-00000000000c', 'T2', 'tech'),
  ('00000000-0000-0000-0000-00000000000d', 'S', 'supervisor');
insert into customers (id, name) values ('00000000-0000-0000-0000-0000000000c1', 'Cust');
insert into properties (id, customer_id, street1) values
  ('00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-0000000000c1', '1 Main St');
insert into items (id, name, unit_cost_cents) values
  ('00000000-0000-0000-0000-0000000000d1', 'Dome camera', 1000),
  ('00000000-0000-0000-0000-0000000000d2', 'Free bracket', 0),
  ('00000000-0000-0000-0000-0000000000d3', 'Vendor credit', -500);
insert into inventory_locations (id, name, location_type) values
  ('00000000-0000-0000-0000-0000000000e1', 'Main warehouse', 'warehouse');

select '00000000-0000-0000-0000-0000000000d1' as item1,
       '00000000-0000-0000-0000-0000000000d2' as item0,
       '00000000-0000-0000-0000-0000000000d3' as item_neg,
       '00000000-0000-0000-0000-0000000000e1' as main,
       '00000000-0000-0000-0000-00000000000a' as o,
       '00000000-0000-0000-0000-00000000000b' as t,
       '00000000-0000-0000-0000-00000000000c' as t2,
       '00000000-0000-0000-0000-00000000000d' as s \gset

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';

-- Create J1 (2 sections), J2 (1 section), and J3 (no estimate)
select create_estimate('E1', '00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000f1');
select create_estimate('E2', '00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000f1');
select e.id as e1, e.current_version_id as v1, s.id as sec1 from estimates e
  join estimate_sections s on s.version_id = e.current_version_id where e.title = 'E1' \gset
insert into estimate_sections (id, version_id, name, sort_order)
  values ('00000000-0000-0000-0000-000000000902', :'v1', 'Cameras', 2);
select '00000000-0000-0000-0000-000000000902' as sec2 \gset
select accept_estimate_to_job(:'e1', '{}', 20000,
  format('[
    {"section_id":"%s","material_cost_cents":5000,"labour_cost_cents":4000,"labour_hours":4,"overhead_cents":0,"material_sell_cents":6000,"labour_sell_cents":5000,"sell_cents":11000},
    {"section_id":"%s","material_cost_cents":3000,"labour_cost_cents":2000,"labour_hours":2,"overhead_cents":0,"material_sell_cents":5000,"labour_sell_cents":4000,"sell_cents":9000}
  ]', :'sec1', :'sec2')::jsonb, '[]'::jsonb);
select accept_estimate_to_job(e.id, '{}', 1000,
  format('[{"section_id":"%s","material_cost_cents":0,"labour_cost_cents":0,"labour_hours":8,"overhead_cents":0,"material_sell_cents":0,"labour_sell_cents":0,"sell_cents":1000}]', s.id)::jsonb, '[]'::jsonb)
  from estimates e join estimate_sections s on s.version_id = e.current_version_id where e.title = 'E2';
select create_job_from_site('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000f1', 'Service call', 'No bid') as j3 \gset

select j.id as j1 from jobs j where j.estimate_id = :'e1' \gset
select j.id as j2 from jobs j join estimates e on e.id = j.estimate_id where e.title = 'E2' \gset
select t.id as task_sec1 from tasks t where t.job_id = :'j1' and t.section_id = :'sec1' \gset
select t.id as task_j2 from tasks t where t.job_id = :'j2' limit 1 \gset
insert into tasks (id, job_id, title) values ('00000000-0000-0000-0000-000000000801', :'j1', 'Hand-made task');
select '00000000-0000-0000-0000-000000000801' as task_free \gset
insert into task_assignees (task_id, job_id, user_id) values
  (:'task_sec1', :'j1', :'t'),
  (:'task_free', :'j1', :'t'),
  (:'task_j2', :'j2', :'t2');

-- 1. Hours on J1: T has 2h on sec1, 1h on hand-made task, 0.5h with no task, and 1 open entry. S has 0.5h on sec1.
insert into time_entries (job_id, user_id, task_id, started_at, ended_at) values
  (:'j1', :'t', :'task_sec1', '2026-11-28T08:00:00Z', '2026-11-28T10:00:00Z'),
  (:'j1', :'t', :'task_free', '2026-11-28T10:00:00Z', '2026-11-28T11:00:00Z'),
  (:'j1', :'t', null,         '2026-11-28T11:00:00Z', '2026-11-28T11:30:00Z'),
  (:'j3', :'t', null,         '2026-11-28T12:00:00Z', '2026-11-28T13:15:00Z'),
  (:'j1', :'t', :'task_sec1', '2026-11-28T14:00:00Z', null),
  (:'j1', :'s', :'task_sec1', '2026-11-28T13:00:00Z', '2026-11-28T13:30:00Z');

select results_eq(
  format($$select section_id, hours from job_hours_used(array[%L]::uuid[]) order by section_id nulls last$$, :'j1'),
  format($$values (%L::uuid, 2.5000::numeric), (null::uuid, 1.5000::numeric)$$, :'sec1'),
  'office: job_hours_used groups by section, puts no-section & no-task in null, excludes open entries'
);
select results_eq(
  format($$select section_id, hours from job_hours_used(array[%L]::uuid[])$$, :'j3'),
  $$values (null::uuid, 1.2500::numeric)$$,
  'no-estimate job hours still sum under null section'
);

-- As S (supervisor): sees the same hours on active J1 as office
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000d","role":"authenticated"}';
select results_eq(
  format($$select section_id, hours from job_hours_used(array[%L]::uuid[]) order by section_id nulls last$$, :'j1'),
  format($$values (%L::uuid, 2.5000::numeric), (null::uuid, 1.5000::numeric)$$, :'sec1'),
  'supervisor sees same hours as office on active job'
);

-- As T (tech): sees only T's own hours (2.0 on sec1, not S's 0.5)
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select results_eq(
  format($$select section_id, hours from job_hours_used(array[%L]::uuid[]) order by section_id nulls last$$, :'j1'),
  format($$values (%L::uuid, 2.0000::numeric), (null::uuid, 1.5000::numeric)$$, :'sec1'),
  'tech sees only their own hours'
);

-- As T2 (tech on J2 only): 0 rows for J1
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000c","role":"authenticated"}';
select is((select count(*)::int from job_hours_used(array[:'j1']::uuid[])), 0, 'tech not on job sees 0 hours for J1');

-- 2. Material actuals (back as O)
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select record_inventory_transaction('receive', :'item1', 20, null, :'main', null);
select record_inventory_transaction('receive', :'item0', 10, null, :'main', null);
select record_inventory_transaction('receive', :'item_neg', 5, null, :'main', null);

-- Consume 3 of 10.00 item -> 3000; return 1 -> 2000
select record_inventory_transaction('consume', :'item1', 3, :'main', null, :'j1');
select is((select material_cost_cents from job_material_actuals(array[:'j1']::uuid[])), 3000::bigint, 'consume 3 x 10.00 = 3000');
select record_inventory_transaction('return', :'item1', 1, null, :'main', :'j1');
select is((select material_cost_cents from job_material_actuals(array[:'j1']::uuid[])), 2000::bigint, 'return 1 x 10.00 -> 2000');

-- No-estimate job J3 consumes 2 of 10.00 item -> 2000
select record_inventory_transaction('consume', :'item1', 2, :'main', null, :'j3');
select results_eq(
  format($$select material_cost_cents, uncosted_lines from job_material_actuals(array[%L]::uuid[])$$, :'j3'),
  $$values (2000::bigint, 0::int)$$,
  'no-estimate job material actuals still sum'
);

-- PO with receive_location_id = null (not into stock), line received 5 -> +5000 (7000)
insert into job_purchase_orders (id, job_id, vendor_name) values ('00000000-0000-0000-0000-000000000a01', :'j1', 'DirectVendor');
update job_purchase_orders set receive_location_id = null where id = '00000000-0000-0000-0000-000000000a01';
insert into job_purchase_order_items (id, po_id, job_id, item_id, description, quantity_ordered)
  values ('00000000-0000-0000-0000-000000000b01', '00000000-0000-0000-0000-000000000a01', :'j1', :'item1', 'Dome camera', 5);
update job_purchase_order_items set quantity_received = 5 where id = '00000000-0000-0000-0000-000000000b01';
select is((select material_cost_cents from job_material_actuals(array[:'j1']::uuid[])), 7000::bigint, 'unstocked PO line received 5 -> +5000 (7000)');

-- Counted once: PO into warehouse, line of item1 received 4 -> still 7000 (receive tx with job_id adds nothing)
insert into job_purchase_orders (id, job_id, vendor_name, receive_location_id)
  values ('00000000-0000-0000-0000-000000000a02', :'j1', 'StockVendor', :'main');
insert into job_purchase_order_items (id, po_id, job_id, item_id, description, quantity_ordered)
  values ('00000000-0000-0000-0000-000000000b02', '00000000-0000-0000-0000-000000000a02', :'j1', :'item1', 'Dome camera', 4);
update job_purchase_order_items set quantity_received = 4 where id = '00000000-0000-0000-0000-000000000b02';
select is((select material_cost_cents from job_material_actuals(array[:'j1']::uuid[])), 7000::bigint, 'PO received into warehouse adds 0 on receipt');

-- Consume 4 on J1 -> 11000
select record_inventory_transaction('consume', :'item1', 4, :'main', null, :'j1');
select is((select material_cost_cents from job_material_actuals(array[:'j1']::uuid[])), 11000::bigint, 'consuming 4 of stocked item counts it once (11000)');

-- Explicit receive transaction carrying J1 job_id adds nothing
select record_inventory_transaction('receive', :'item1', 2, null, :'main', :'j1');
select is((select material_cost_cents from job_material_actuals(array[:'j1']::uuid[])), 11000::bigint, 'a receive transaction with job_id adds nothing');

-- The job's PO cost: quantity-weighted over ALL its PO lines for the item (stocked or not). Both lines at 12.00:
-- stock used (net 6) and the direct line (5) are priced at 12.00 -> 13200; consume 1 more -> 14400
update job_purchase_order_item_costs set unit_cost_cents = 1200
  where po_item_id in ('00000000-0000-0000-0000-000000000b01', '00000000-0000-0000-0000-000000000b02');
select is((select material_cost_cents from job_material_actuals(array[:'j1']::uuid[])), 13200::bigint, 'the job''s PO cost (12.00) prices both its stock use and its direct line');
select record_inventory_transaction('consume', :'item1', 1, :'main', null, :'j1');
select is((select material_cost_cents from job_material_actuals(array[:'j1']::uuid[])), 14400::bigint, 'consuming 1 more on J1 adds +1200 (PO cost wins over catalogue)');

-- J2 has no PO of its own: consuming item1 pays 10.00 (catalogue)
select record_inventory_transaction('consume', :'item1', 1, :'main', null, :'j2');
select is((select material_cost_cents from job_material_actuals(array[:'j2']::uuid[])), 1000::bigint, 'another job without a PO pays catalogue cost 10.00');

-- Lowering stocked line received quantity from 4 to 2 never makes cost negative
update job_purchase_order_items set quantity_received = 2 where id = '00000000-0000-0000-0000-000000000b02';
select is((select material_cost_cents from job_material_actuals(array[:'j1']::uuid[])), 14400::bigint, 'lowering stocked PO received qty stays 14400, never negative');

-- Negative-cost credit item consumed on J1 is clamped to 0 (never subtracts cost) and counts as uncosted
select record_inventory_transaction('consume', :'item_neg', 2, :'main', null, :'j1');
select results_eq(
  format($$select material_cost_cents, uncosted_lines from job_material_actuals(array[%L]::uuid[])$$, :'j1'),
  $$values (14400::bigint, 1::int)$$,
  'negative-cost credit item clamps to 0 and increments uncosted_lines'
);

-- PO line with no item received 2 + consume of 0-cost item -> +2 uncosted lines (total 3)
insert into job_purchase_order_items (id, po_id, job_id, item_id, description, quantity_ordered)
  values ('00000000-0000-0000-0000-000000000b03', '00000000-0000-0000-0000-000000000a02', :'j1', null, 'Misc hardware', 2);
update job_purchase_order_items set quantity_received = 2 where id = '00000000-0000-0000-0000-000000000b03';
select record_inventory_transaction('consume', :'item0', 1, :'main', null, :'j1');
select results_eq(
  format($$select material_cost_cents, uncosted_lines from job_material_actuals(array[%L]::uuid[])$$, :'j1'),
  $$values (14400::bigint, 3::int)$$,
  'uncosted non-catalogue PO line and 0-cost item consume increment uncosted_lines'
);
-- Returning the 0-cost item is the same uncosted item: counted once
select record_inventory_transaction('return', :'item0', 1, null, :'main', :'j1');
select is((select uncosted_lines from job_material_actuals(array[:'j1']::uuid[])), 3, 'a consume and its return count as one uncosted item');

-- A PO line cost of 0 means unknown: the catalogue cost is used, on receipt and in the job's PO average
insert into job_purchase_orders (id, job_id, vendor_name) values ('00000000-0000-0000-0000-000000000a03', :'j2', 'ZeroVendor');
update job_purchase_orders set receive_location_id = null where id = '00000000-0000-0000-0000-000000000a03';
insert into job_purchase_order_items (id, po_id, job_id, item_id, description, quantity_ordered)
  values ('00000000-0000-0000-0000-000000000b04', '00000000-0000-0000-0000-000000000a03', :'j2', :'item1', 'Dome camera', 1);
update job_purchase_order_item_costs set unit_cost_cents = 0 where po_item_id = '00000000-0000-0000-0000-000000000b04';
update job_purchase_order_items set quantity_received = 1 where id = '00000000-0000-0000-0000-000000000b04';
select results_eq(
  format($$select material_cost_cents, uncosted_lines from job_material_actuals(array[%L]::uuid[])$$, :'j2'),
  $$values (2000::bigint, 0::int)$$,
  'a 0-cost PO line falls back to catalogue cost (10.00) on receipt and for stock used'
);

-- Returns never make material negative. J4: catalogue 15.00, a direct-to-site PO line at 10.00 received 5 -> 5000;
-- returning the 5 takes back 10.00 each -> 0; returning 2 more than came in still shows 0, never negative.
select create_job_from_site('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000f1', 'Retrofit', 'No bid') as j4 \gset
insert into items (id, name, unit_cost_cents) values ('00000000-0000-0000-0000-0000000000d4', 'Bullet camera', 1500);
insert into job_purchase_orders (id, job_id, vendor_name) values ('00000000-0000-0000-0000-000000000a04', :'j4', 'DirectVendor');
update job_purchase_orders set receive_location_id = null where id = '00000000-0000-0000-0000-000000000a04';
insert into job_purchase_order_items (id, po_id, job_id, item_id, description, quantity_ordered)
  values ('00000000-0000-0000-0000-000000000b05', '00000000-0000-0000-0000-000000000a04', :'j4', '00000000-0000-0000-0000-0000000000d4', 'Bullet camera', 5);
update job_purchase_order_item_costs set unit_cost_cents = 1000 where po_item_id = '00000000-0000-0000-0000-000000000b05';
update job_purchase_order_items set quantity_received = 5 where id = '00000000-0000-0000-0000-000000000b05';
select is((select material_cost_cents from job_material_actuals(array[:'j4']::uuid[])), 5000::bigint, 'direct PO line at 10.00 x 5 = 5000');
select record_inventory_transaction('return', '00000000-0000-0000-0000-0000000000d4', 5, null, :'main', :'j4');
select is((select material_cost_cents from job_material_actuals(array[:'j4']::uuid[])), 0::bigint, 'returning the 5 is priced at the job''s PO cost (10.00), not catalogue: 0');
select record_inventory_transaction('return', '00000000-0000-0000-0000-0000000000d4', 2, null, :'main', :'j4');
select is((select material_cost_cents from job_material_actuals(array[:'j4']::uuid[])), 0::bigint, 'an over-return never makes material negative');

-- Several jobs in one call; no ids = every job with movement
select is((select count(*)::int from job_material_actuals(array[:'j1', :'j2']::uuid[])), 2, 'job_material_actuals takes several job ids');
select is((select count(*)::int from job_material_actuals()), 4, 'unfiltered job_material_actuals returns all jobs with movement');
select is((select count(*)::int from job_hours_used(array[:'j1', :'j3']::uuid[])), 3, 'job_hours_used takes several job ids');

-- job_last_checkout: each job's latest closed time entry, under the caller's row-level security
select results_eq(
  format($$select job_id, last_checkout from job_last_checkout(array[%L, %L, %L]::uuid[]) order by last_checkout$$, :'j3', :'j1', :'j2'),
  format($$values (%L::uuid, '2026-11-28T13:15:00Z'::timestamptz), (%L::uuid, '2026-11-28T13:30:00Z'::timestamptz)$$, :'j3', :'j1'),
  'office: last check-out per job, open entries ignored, jobs with none left out'
);
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select is((select last_checkout from job_last_checkout(array[:'j1']::uuid[])), '2026-11-28T11:30:00Z'::timestamptz, 'tech: only their own check-outs');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000c","role":"authenticated"}';
select is((select count(*)::int from job_last_checkout(array[:'j1']::uuid[])), 0, 'tech not on the job: nothing');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000d","role":"authenticated"}';
select is((select last_checkout from job_last_checkout(array[:'j1']::uuid[])), '2026-11-28T13:30:00Z'::timestamptz, 'supervisor: the job they lead');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';

-- 3. Access control: T, T2, S get 42501 on job_material_actuals
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select throws_ok('select * from job_material_actuals()', '42501', null, 'tech T cannot call job_material_actuals');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000c","role":"authenticated"}';
select throws_ok('select * from job_material_actuals()', '42501', null, 'tech T2 cannot call job_material_actuals');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000d","role":"authenticated"}';
select throws_ok('select * from job_material_actuals()', '42501', null, 'supervisor S cannot call job_material_actuals');

-- 4. anon has no execute privilege on either function
reset role;
select is(has_function_privilege('anon', 'public.job_material_actuals(uuid[])', 'execute'), false, 'anon cannot execute job_material_actuals');
select is(has_function_privilege('anon', 'public.job_hours_used(uuid[])', 'execute'), false, 'anon cannot execute job_hours_used');
select is(has_function_privilege('anon', 'public.job_last_checkout(uuid[])', 'execute'), false, 'anon cannot execute job_last_checkout');

select * from finish();
rollback;
