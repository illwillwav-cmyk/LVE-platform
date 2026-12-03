begin;
create extension if not exists pgtap with schema extensions;
select plan(14);

-- 20261201130000_job_flow_counts.sql: per active job, the material lines not yet covered, and whether a visit or a
-- check-in exists. O = office, S = supervisor, T = tech (on every job). Items I1..I4.
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'o@example.test'),
  ('00000000-0000-0000-0000-00000000000b', 't@example.test'),
  ('00000000-0000-0000-0000-00000000000d', 's@example.test');
insert into profiles (id, full_name, role) values
  ('00000000-0000-0000-0000-00000000000a', 'O', 'office'),
  ('00000000-0000-0000-0000-00000000000b', 'T', 'tech'),
  ('00000000-0000-0000-0000-00000000000d', 'S', 'supervisor');
insert into customers (id, name) values ('00000000-0000-0000-0000-0000000000c1', 'Cust');
insert into properties (id, customer_id, street1, city) values
  ('00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-0000000000c1', '1 Main St', 'Mesa');
insert into items (id, name) values
  ('00000000-0000-0000-0000-0000000000e1', 'I1'), ('00000000-0000-0000-0000-0000000000e2', 'I2'),
  ('00000000-0000-0000-0000-0000000000e3', 'I3'), ('00000000-0000-0000-0000-0000000000e4', 'I4');
insert into inventory_locations (id, name, location_type) values ('00000000-0000-0000-0000-0000000000a1', 'Shop', 'warehouse');
-- J1: material. J2: nothing at all, never a PO. J3: a visit. J4: a check-in.
insert into jobs (id, job_number, customer_id, property_id, title)
select ('00000000-0000-0000-0000-00000000100' || n)::uuid, 98000 + n, '00000000-0000-0000-0000-0000000000c1',
       '00000000-0000-0000-0000-0000000000f1', 'J' || n
from generate_series(1, 4) n;
select '00000000-0000-0000-0000-000000001001' as j1, '00000000-0000-0000-0000-000000001002' as j2,
       '00000000-0000-0000-0000-000000001003' as j3, '00000000-0000-0000-0000-000000001004' as j4 \gset
insert into tasks (id, job_id, title) select gen_random_uuid(), id, 'General' from jobs where job_number between 98001 and 98004;
insert into task_assignees (task_id, job_id, user_id) select id, job_id, '00000000-0000-0000-0000-00000000000b' from tasks
  where job_id in (:'j1', :'j2', :'j3', :'j4');

-- J1: I1 on an issued PO (cut short: still covered), I2 only on a Waiting PO, I3 from stock, I4 and a text line not covered,
-- and a zero line that needs nothing.
insert into job_materials (job_id, item_id, description, unit, quantity) values
  (:'j1', '00000000-0000-0000-0000-0000000000e1', 'I1', 'ea', 10),
  (:'j1', '00000000-0000-0000-0000-0000000000e2', 'I2', 'ea', 4),
  (:'j1', '00000000-0000-0000-0000-0000000000e3', 'I3', 'ea', 3),
  (:'j1', '00000000-0000-0000-0000-0000000000e4', 'I4', 'ea', 1),
  (:'j1', null, 'Jacks', 'ea', 2),
  (:'j1', null, 'Zero', 'ea', 0);
insert into job_purchase_orders (id, job_id, status) values
  ('00000000-0000-0000-0000-0000000000b1', :'j1', 'po_issued'),
  ('00000000-0000-0000-0000-0000000000b2', :'j1', 'waiting_po');
insert into job_purchase_order_items (po_id, job_id, item_id, description, unit, quantity_ordered) values
  ('00000000-0000-0000-0000-0000000000b1', :'j1', '00000000-0000-0000-0000-0000000000e1', 'I1', 'ea', 6),
  ('00000000-0000-0000-0000-0000000000b2', :'j1', '00000000-0000-0000-0000-0000000000e2', 'I2', 'ea', 4);
insert into inventory_transactions (transaction_type, from_location_id, item_id, job_id, quantity) values
  ('consume', '00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000e3', :'j1', 3);
insert into job_schedules (job_id, starts_at, ends_at) values (:'j3', now(), now() + interval '1 hour');
insert into job_schedules (job_id, starts_at, ends_at, status) values (:'j1', now(), now() + interval '1 hour', 'cancelled');
insert into time_entries (job_id, user_id, started_at, ended_at)
  values (:'j4', '00000000-0000-0000-0000-00000000000b', now() - interval '2 hours', now() - interval '1 hour');

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select is((select unordered_count from job_flow_counts() where job_id = :'j1'), 3,
  'J1: I2 (only on a Waiting PO), I4 and the text line are not covered; an issued PO (even short) and stock cover');
select is((select unordered_count from job_flow_counts() where job_id = :'j2'), 0, 'a job with no material and no PO: nothing to order');
select is((select has_visit from job_flow_counts() where job_id = :'j1'), false, 'a cancelled visit is no visit');
select is((select has_visit from job_flow_counts() where job_id = :'j3'), true, 'J3 has a visit');
select is((select has_checkin from job_flow_counts() where job_id = :'j4'), true, 'J4 has a check-in');
select is((select has_checkin from job_flow_counts() where job_id = :'j3'), false, 'J3 has none');
select is((select count(*)::int from job_flow_counts(:'j1')), 1, 'one job when asked for one');
select is((select count(*)::int from job_flow_counts() where job_id in (:'j1', :'j2', :'j3', :'j4')), 4, 'every active job');

-- the setup list's Material and First visit lines can be marked Not needed
select lives_ok(format($q$update jobs set setup_hidden = '{material,visit}' where id = %L$q$, :'j1'), 'material and visit are setup keys');
select throws_ok(format($q$update jobs set setup_hidden = '{nonsense}' where id = %L$q$, :'j1'), '23514', null, 'other keys are still refused');

set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select is((select count(*)::int from job_flow_counts()), 0, 'a tech gets nothing');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000d","role":"authenticated"}';
select is((select count(*)::int from job_flow_counts()), 0, 'a supervisor gets nothing');

-- At size: 100 active jobs x 50 lines (5,000 material lines, as many PO lines). Home calls this every 2 minutes.
reset role;
insert into jobs (id, job_number, customer_id, property_id, title)
select gen_random_uuid(), 99000 + n, '00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000f1', 'Big ' || n
from generate_series(1, 100) n;
insert into job_materials (job_id, item_id, description, unit, quantity)
select j.id, null, 'Part ' || n, 'ea', 2 from jobs j, generate_series(1, 50) n where j.job_number >= 99000;
insert into job_purchase_orders (job_id, status) select id, 'ordered' from jobs where job_number >= 99000;
insert into job_purchase_order_items (po_id, job_id, description, unit, quantity_ordered)
select po.id, po.job_id, 'Part ' || n, 'ea', 2 from job_purchase_orders po
  join jobs j on j.id = po.job_id and j.job_number >= 99000, generate_series(1, 49) n;
analyze job_materials; analyze job_purchase_order_items;
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select clock_timestamp() as t0 \gset
select is((select sum(unordered_count)::int from job_flow_counts() f join jobs j on j.id = f.job_id where j.job_number >= 99000), 100,
  'at 5,000 lines: one line per job (Part 50) is not on a PO');
select cmp_ok(extract(epoch from clock_timestamp() - :'t0'::timestamptz) * 1000, '<', 2000::numeric,
  'and it answers in under 2 s (about 0.5 s on a laptop, under RLS)');

select * from finish();
rollback;
