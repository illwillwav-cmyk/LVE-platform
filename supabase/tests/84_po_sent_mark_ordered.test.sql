begin;
create extension if not exists pgtap with schema extensions;
select plan(31);

-- 20261206050000_po_sent_mark_ordered.sql. O = office, S = supervisor, T = tech (on every job).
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
-- J1: marking. J2: cancelled. J3: all marked, then generate from BOM. J4: has a PO, a new marked line.
insert into jobs (id, job_number, customer_id, property_id, title)
select ('00000000-0000-0000-0000-00000000100' || n)::uuid, 98400 + n, '00000000-0000-0000-0000-0000000000c1',
       '00000000-0000-0000-0000-0000000000f1', 'J' || n
from generate_series(1, 4) n;
select '00000000-0000-0000-0000-000000001001' as j1, '00000000-0000-0000-0000-000000001002' as j2,
       '00000000-0000-0000-0000-000000001003' as j3, '00000000-0000-0000-0000-000000001004' as j4 \gset
update jobs set status = 'cancelled' where id = :'j2';
insert into tasks (id, job_id, title) select gen_random_uuid(), id, 'General' from jobs where job_number between 98401 and 98404;
insert into task_assignees (task_id, job_id, user_id) select id, job_id, '00000000-0000-0000-0000-00000000000b' from tasks
  where job_id in (:'j1', :'j2', :'j3', :'j4');

insert into job_materials (id, job_id, item_id, description, unit, quantity) values
  ('00000000-0000-0000-0000-0000000020a1', :'j1', '00000000-0000-0000-0000-0000000000e1', 'I1', 'ea', 2),
  ('00000000-0000-0000-0000-0000000020a2', :'j1', '00000000-0000-0000-0000-0000000000e2', 'I2', 'ea', 2),
  ('00000000-0000-0000-0000-0000000020a3', :'j1', null, 'Jacks', 'ea', 2),
  -- I3 twice (a change-order row): one marked, one not, so the key still counts
  ('00000000-0000-0000-0000-0000000020a4', :'j1', '00000000-0000-0000-0000-0000000000e3', 'I3', 'ea', 1),
  ('00000000-0000-0000-0000-0000000020a5', :'j1', '00000000-0000-0000-0000-0000000000e3', 'I3', 'ea', 1),
  ('00000000-0000-0000-0000-0000000020b1', :'j2', '00000000-0000-0000-0000-0000000000e1', 'I1', 'ea', 1),
  ('00000000-0000-0000-0000-0000000020c1', :'j3', '00000000-0000-0000-0000-0000000000e1', 'I1', 'ea', 1),
  ('00000000-0000-0000-0000-0000000020c2', :'j3', null, 'Jacks', 'ea', 1),
  ('00000000-0000-0000-0000-0000000020d1', :'j4', '00000000-0000-0000-0000-0000000000e1', 'I1', 'ea', 1),
  ('00000000-0000-0000-0000-0000000020d2', :'j4', '00000000-0000-0000-0000-0000000000e2', 'I2', 'ea', 1),
  ('00000000-0000-0000-0000-0000000020d3', :'j4', '00000000-0000-0000-0000-0000000000e4', 'I4', 'ea', 1);
insert into job_purchase_orders (id, job_id, status, vendor_name) values
  ('00000000-0000-0000-0000-0000000000b1', :'j1', 'waiting_po', 'Anixter'),
  ('00000000-0000-0000-0000-0000000000b2', :'j1', 'received_shop', 'Graybar'),
  ('00000000-0000-0000-0000-0000000000b4', :'j4', 'waiting_po', 'Anixter');
insert into job_purchase_order_items (po_id, job_id, item_id, description, unit, quantity_ordered) values
  ('00000000-0000-0000-0000-0000000000b4', :'j4', '00000000-0000-0000-0000-0000000000e1', 'I1', 'ea', 1);

select ok((select bool_and(is_nullable = 'YES' or column_default is not null) from information_schema.columns
  where table_schema = 'public' and (table_name, column_name) in (('job_materials','ordered_at'),('job_materials','ordered_by'),
    ('job_materials','ordered_by_name'),('job_materials','ordered_note'),('job_purchase_orders','sent_on'),
    ('job_purchase_orders','sent_how'),('job_purchase_orders','carrier'),('job_purchase_orders','pickup_location'),
    ('job_purchase_orders','pickup_ready_at'),('job_purchase_orders','pickup_ref'),('job_purchase_orders','sent_by_name'))
  having count(*) = 11), 'the 11 new columns exist, nullable or defaulted');
select is(has_table_privilege('authenticated', 'public.job_materials', 'update'), false, 'authenticated still has no UPDATE on job_materials');
select is(has_function_privilege('anon', 'public.mark_materials_ordered(uuid[], text)', 'execute'), false, 'anon cannot mark');
select is(has_function_privilege('anon', 'public.unmark_materials_ordered(uuid[])', 'execute'), false, 'anon cannot unmark');
select is(has_function_privilege('anon', 'public.mark_po_sent(uuid, text, date, text, text, text, date, text, timestamptz, text, text)', 'execute'),
  false, 'anon cannot mark a PO sent');

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select is((select unordered_count from job_flow_counts(:'j1')), 4, 'J1 starts with 4 keys not ordered');
select is(mark_materials_ordered(array['00000000-0000-0000-0000-0000000020a1', '00000000-0000-0000-0000-0000000020a3']::uuid[], '  Graybar counter '),
  2, 'O marks 2 lines');
select is((select unordered_count from job_flow_counts(:'j1')), 2, 'the marked keys are covered');
select is((select ordered_by_name || '|' || ordered_note from job_materials where id = '00000000-0000-0000-0000-0000000020a1'),
  'O|Graybar counter', 'who and the trimmed note are kept');
select ordered_at as first_at from job_materials where id = '00000000-0000-0000-0000-0000000020a1' \gset
select is(mark_materials_ordered(array['00000000-0000-0000-0000-0000000020a1']::uuid[], 'again'), 0, 'marking again changes nothing');
select is((select ordered_at from job_materials where id = '00000000-0000-0000-0000-0000000020a1'), :'first_at'::timestamptz,
  'and keeps the first mark');
select is(mark_materials_ordered(array['00000000-0000-0000-0000-0000000020a4']::uuid[]), 1, 'one of the two I3 rows is marked');
select is((select unordered_count from job_flow_counts(:'j1')), 2, 'a key with one unmarked row still counts');
select throws_ok($$select mark_materials_ordered(array['00000000-0000-0000-0000-0000000020b1']::uuid[])$$, 'P0001', null,
  'a cancelled job refuses a mark');
select throws_ok($$select mark_materials_ordered(array['00000000-0000-0000-0000-0000000000b1']::uuid[])$$, 'P0002', null,
  'an id that is not a material line is refused');
select is(unmark_materials_ordered(array['00000000-0000-0000-0000-0000000020a1', '00000000-0000-0000-0000-0000000020a3']::uuid[]), 2, 'unmark');
select is((select unordered_count from job_flow_counts(:'j1')), 4, 'unmark brings the count back');

-- the generators skip marked lines
select is(mark_materials_ordered(array['00000000-0000-0000-0000-0000000020c1', '00000000-0000-0000-0000-0000000020c2']::uuid[]), 2, 'J3 all marked');
select is(generate_job_pos_from_bom(:'j3'), 0, 'generate from BOM: a fully marked job makes no PO');
select is(mark_materials_ordered(array['00000000-0000-0000-0000-0000000020d3']::uuid[]), 1, 'J4: the new I4 line is marked');
select is(generate_job_pos_for_new_material(:'j4'), 1, 'new material adds I2 only');
select is((select count(*)::int from job_purchase_order_items where job_id = :'j4' and item_id = '00000000-0000-0000-0000-0000000000e4'),
  0, 'the marked I4 line is not on a PO');

-- PO sent
select throws_ok($$select mark_po_sent('00000000-0000-0000-0000-0000000000b1', '  ', current_date, 'shipping', '', '', null, '', null, '', '')$$,
  '22023', null, 'a blank PO # is refused');
select throws_ok($$select mark_po_sent('00000000-0000-0000-0000-0000000000b1', 'QB-1', current_date, 'fax', '', '', null, '', null, '', '')$$,
  '22023', null, 'how must be shipping or pickup');
select is((select status || '|' || sent_on || '|' || sent_by_name || '|' || carrier || '|' || tracking_number
  from mark_po_sent('00000000-0000-0000-0000-0000000000b1', ' QB-10482 ', '2026-12-06', 'shipping', 'UPS', '1Z9', '2026-12-09', 'x', now(), 'y', 'n')),
  'po_issued|2026-12-06|O|UPS|1Z9', 'Waiting for PO becomes PO Issued, sent on and by kept');
select is((select carrier || '|' || tracking_number || '|' || pickup_location || '|' || pickup_ref || '|' || (pickup_ready_at is not null)
  from mark_po_sent('00000000-0000-0000-0000-0000000000b1', 'QB-10482', '2026-12-06', 'pickup', 'UPS', '1Z9', null, 'Anixter Tempe', now(), '88123', '')),
  '||Anixter Tempe|88123|true', 'pickup after shipping clears carrier and tracking');
select is((select status from mark_po_sent('00000000-0000-0000-0000-0000000000b2', 'QB-2', '2026-12-06', 'pickup', '', '', null, 'Shop', null, '', '')),
  'received_shop', 'a PO that already arrived keeps its status');

set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select throws_ok($$select mark_materials_ordered(array['00000000-0000-0000-0000-0000000020a2']::uuid[])$$, '42501', null, 'a tech cannot mark');
select throws_ok($$select mark_po_sent('00000000-0000-0000-0000-0000000000b1', 'QB-1', current_date, 'pickup', '', '', null, '', null, '', '')$$,
  '42501', null, 'a tech cannot mark a PO sent');
select is((select pickup_location || '|' || pickup_ref from job_purchase_orders where id = '00000000-0000-0000-0000-0000000000b1'),
  'Anixter Tempe|88123', 'the tech on the job reads the pickup details');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000d","role":"authenticated"}';
select throws_ok($$select unmark_materials_ordered(array['00000000-0000-0000-0000-0000000020a4']::uuid[])$$, '42501', null, 'a supervisor cannot unmark');

select * from finish();
rollback;
