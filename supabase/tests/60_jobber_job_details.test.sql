begin;
create extension if not exists pgtap with schema extensions;
select plan(29);

-- Jobber job details (line items, visits, time entries, expenses): office-only tables and replace-import RPC.
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'o@example.test'),
  ('00000000-0000-0000-0000-00000000000b', 't@example.test'),
  ('00000000-0000-0000-0000-00000000000d', 's@example.test');
insert into profiles (id, full_name, role) values
  ('00000000-0000-0000-0000-00000000000a', 'O', 'office'),
  ('00000000-0000-0000-0000-00000000000b', 'T', 'tech'),
  ('00000000-0000-0000-0000-00000000000d', 'S', 'supervisor');
insert into customers (id, jobber_id, name) values ('00000000-0000-0000-0000-0000000000c1', 'c1', 'Cust');
insert into properties (id, jobber_id, customer_id, street1) values
  ('00000000-0000-0000-0000-0000000000f1', 'p1', '00000000-0000-0000-0000-0000000000c1', '1 Main St');

-- Seed two Jobber jobs as office
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select import_jobber_jobs(
  $$[
    {"jobber_id":"jj-1","job_number":2298,"client_jobber_id":"c1","property_jobber_id":"p1","title":"Cameras","status":"active",
     "start_at":"2026-10-08T15:00:00Z","end_at":null,"completed_at":null,"total_cents":46800,"instructions":"",
     "jobber_url":"https://secure.getjobber.com/work_orders/1","jobber_updated_at":"2026-10-10T00:00:00Z"},
    {"jobber_id":"jj-2","job_number":2299,"client_jobber_id":"c1","property_jobber_id":"p1","title":"Wi-Fi","status":"active",
     "start_at":null,"end_at":null,"completed_at":null,"total_cents":12000,"instructions":"",
     "jobber_url":"https://secure.getjobber.com/work_orders/2","jobber_updated_at":"2026-10-11T00:00:00Z"}
  ]$$::jsonb,
  '[]'::jsonb
);

-- 1. Office imports details for jj-1 and jj-2 (plus an unknown job jj-nope which must be skipped)
select is(
  (select jobs from import_jobber_job_details(
    array['jj-1', 'jj-2', 'jj-nope'],
    $$[
      {"jobber_id":"li-1","jobber_job_id":"jj-1","name":"Dome camera","description":"4MP","quantity":4,"unit_price_cents":9500,"total_cents":38000,"taxable":true,"sort_order":0},
      {"jobber_id":"li-2","jobber_job_id":"jj-1","name":"Install labor","description":"","quantity":1,"unit_price_cents":8800,"total_cents":8800,"taxable":false,"sort_order":1},
      {"jobber_id":"li-3","jobber_job_id":"jj-2","name":"Access point","description":"","quantity":2,"unit_price_cents":6000,"total_cents":12000,"taxable":true,"sort_order":0},
      {"jobber_id":"li-lost","jobber_job_id":"jj-nope","name":"Ghost","description":"","quantity":1,"unit_price_cents":100,"total_cents":100,"taxable":false,"sort_order":0}
    ]$$::jsonb,
    $$[
      {"jobber_id":"v-1","jobber_job_id":"jj-1","title":"Day 1","status":"completed","start_at":"2026-10-08T15:00:00Z","end_at":"2026-10-08T23:00:00Z","completed_at":"2026-10-08T23:00:00Z","assigned_names":["Pat Lee","Sam Cruz"]},
      {"jobber_id":"v-lost","jobber_job_id":"jj-nope","title":"Ghost","status":"late","start_at":null,"end_at":null,"completed_at":null,"assigned_names":[]}
    ]$$::jsonb,
    $$[
      {"jobber_id":"te-1","jobber_job_id":"jj-1","user_name":"Pat Lee","start_at":"2026-10-08T15:00:00Z","end_at":"2026-10-08T22:30:00Z","duration_minutes":450,"note":"Ran cable","visit_jobber_id":"v-1"},
      {"jobber_id":"te-2","jobber_job_id":"jj-1","user_name":"Sam Cruz","start_at":"2026-10-08T15:00:00Z","end_at":null,"duration_minutes":null,"note":"","visit_jobber_id":null},
      {"jobber_id":"te-lost","jobber_job_id":"jj-nope","user_name":"Ghost","start_at":null,"end_at":null,"duration_minutes":60,"note":"","visit_jobber_id":null}
    ]$$::jsonb,
    $$[
      {"jobber_id":"ex-1","jobber_job_id":"jj-1","title":"Conduit","description":"Hardware store","total_cents":4275,"expense_date":"2026-10-08T00:00:00Z","entered_by":"Pat Lee"},
      {"jobber_id":"ex-2","jobber_job_id":"jj-2","title":"Tape","description":"","total_cents":500,"expense_date":null,"entered_by":""},
      {"jobber_id":"ex-lost","jobber_job_id":"jj-nope","title":"Ghost","description":"","total_cents":999,"expense_date":null,"entered_by":""}
    ]$$::jsonb
  )),
  2,
  'office imports two known jobs and skips the unknown job id'
);

select is((select count(*)::int from jobber_line_items), 3, 'three line items stored (unknown job skipped)');
select is((select count(*)::int from jobber_visits), 1, 'one visit stored');
select is((select assigned_names from jobber_visits where jobber_id = 'v-1'), array['Pat Lee', 'Sam Cruz'], 'visit stores assigned names');
select is((select count(*)::int from jobber_time_entries), 2, 'two time entries stored');
select is((select duration_minutes from jobber_time_entries where jobber_id = 'te-2'), null::int, 'running time entry keeps null duration_minutes');
select is((select count(*)::int from jobber_expenses), 2, 'two expenses stored');

-- 2. Re-import jj-1 only with li-2 removed: deletes li-2, leaves jj-2 untouched
select is(
  (select jobs from import_jobber_job_details(
    array['jj-1'],
    $$[
      {"jobber_id":"li-1","jobber_job_id":"jj-1","name":"Dome camera","description":"4MP","quantity":4,"unit_price_cents":9500,"total_cents":38000,"taxable":true,"sort_order":0}
    ]$$::jsonb,
    $$[
      {"jobber_id":"v-1","jobber_job_id":"jj-1","title":"Day 1","status":"completed","start_at":"2026-10-08T15:00:00Z","end_at":"2026-10-08T23:00:00Z","completed_at":"2026-10-08T23:00:00Z","assigned_names":["Pat Lee","Sam Cruz"]}
    ]$$::jsonb,
    $$[
      {"jobber_id":"te-1","jobber_job_id":"jj-1","user_name":"Pat Lee","start_at":"2026-10-08T15:00:00Z","end_at":"2026-10-08T22:30:00Z","duration_minutes":450,"note":"Ran cable","visit_jobber_id":"v-1"}
    ]$$::jsonb,
    $$[
      {"jobber_id":"ex-1","jobber_job_id":"jj-1","title":"Conduit","description":"Hardware store","total_cents":4275,"expense_date":"2026-10-08T00:00:00Z","entered_by":"Pat Lee"}
    ]$$::jsonb
  )),
  1,
  're-importing jj-1 reports 1 job'
);
select results_eq(
  $$select jobber_id from jobber_line_items where jobber_job_id = 'jj-1' order by sort_order$$,
  $$values ('li-1')$$,
  'removed line item li-2 is deleted on re-import'
);
select is((select count(*)::int from jobber_line_items where jobber_job_id = 'jj-2'), 1, 'jj-2 line items are untouched when jj-2 is not in p_job_ids');
select is((select count(*)::int from jobber_expenses where jobber_job_id = 'jj-2'), 1, 'jj-2 expenses are untouched when jj-2 is not in p_job_ids');

-- 3. Idempotent second run gives the same counts
select is(
  (select jobs from import_jobber_job_details(
    array['jj-1'],
    $$[{"jobber_id":"li-1","jobber_job_id":"jj-1","name":"Dome camera","description":"4MP","quantity":4,"unit_price_cents":9500,"total_cents":38000,"taxable":true,"sort_order":0}]$$::jsonb,
    $$[{"jobber_id":"v-1","jobber_job_id":"jj-1","title":"Day 1","status":"completed","start_at":"2026-10-08T15:00:00Z","end_at":"2026-10-08T23:00:00Z","completed_at":"2026-10-08T23:00:00Z","assigned_names":["Pat Lee","Sam Cruz"]}]$$::jsonb,
    $$[{"jobber_id":"te-1","jobber_job_id":"jj-1","user_name":"Pat Lee","start_at":"2026-10-08T15:00:00Z","end_at":"2026-10-08T22:30:00Z","duration_minutes":450,"note":"Ran cable","visit_jobber_id":"v-1"}]$$::jsonb,
    $$[{"jobber_id":"ex-1","jobber_job_id":"jj-1","title":"Conduit","description":"Hardware store","total_cents":4275,"expense_date":"2026-10-08T00:00:00Z","entered_by":"Pat Lee"}]$$::jsonb
  )),
  1,
  'a second identical run reports the same job count'
);
select is((select count(*)::int from jobber_line_items), 2, 'same total line items after repeat');
select is((select count(*)::int from jobber_visits), 1, 'same total visits after repeat');
select is((select count(*)::int from jobber_time_entries), 1, 'same total time entries after repeat');
select is((select count(*)::int from jobber_expenses), 2, 'same total expenses after repeat');

-- 4. Unknown-only job list returns 0 and changes nothing
-- 3b. A capped list marks its job partial; the next import that is not capped clears it. A job left out keeps its mark.
select import_jobber_job_details(array['jj-1', 'jj-2'], '[]'::jsonb, '[]'::jsonb, '[]'::jsonb, '[]'::jsonb,
  '{"jj-1": ["time sheets"], "jj-2": ["visits", "expenses"]}'::jsonb);
select is((select details_partial from jobber_jobs where jobber_id = 'jj-1'), array['time sheets'], 'capped time sheets mark jj-1 partial');
select import_jobber_job_details(array['jj-2'], '[]'::jsonb, '[]'::jsonb, '[]'::jsonb, '[]'::jsonb);
select is((select details_partial from jobber_jobs where jobber_id = 'jj-2'), '{}'::text[], 'an uncapped re-import clears jj-2');
select is((select details_partial from jobber_jobs where jobber_id = 'jj-1'), array['time sheets'], 'jj-1, not re-imported, keeps its mark');

select is((select jobs from import_jobber_job_details(array['jj-missing'], '[]'::jsonb, '[]'::jsonb, '[]'::jsonb, '[]'::jsonb)), 0, 'unknown job alone returns 0');

-- 5. Tech reads 0 rows from every table and gets 42501 on the RPC
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select is((select count(*)::int from jobber_line_items), 0, 'tech reads 0 jobber_line_items');
select is((select count(*)::int from jobber_visits), 0, 'tech reads 0 jobber_visits');
select is((select count(*)::int from jobber_time_entries), 0, 'tech reads 0 jobber_time_entries');
select is((select count(*)::int from jobber_expenses), 0, 'tech reads 0 jobber_expenses');
select throws_ok($$select import_jobber_job_details(array['jj-1'], '[]'::jsonb, '[]'::jsonb, '[]'::jsonb, '[]'::jsonb)$$, '42501', null, 'tech cannot run import_jobber_job_details');

-- 6. Supervisor also gets 42501 on RPC and 0 rows
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000d","role":"authenticated"}';
select throws_ok($$select import_jobber_job_details(array['jj-1'], '[]'::jsonb, '[]'::jsonb, '[]'::jsonb, '[]'::jsonb)$$, '42501', null, 'supervisor cannot run import_jobber_job_details');

-- 7. Grants & connection columns
reset role;
select ok(
  not has_table_privilege('authenticated', 'jobber_line_items', 'insert')
  and not has_table_privilege('authenticated', 'jobber_visits', 'update')
  and not has_table_privilege('authenticated', 'jobber_time_entries', 'delete')
  and not has_table_privilege('authenticated', 'jobber_expenses', 'insert'),
  'authenticated has no direct write privilege on any details table'
);
select ok(
  not has_function_privilege('anon', 'import_jobber_job_details(text[], jsonb, jsonb, jsonb, jsonb, jsonb)', 'execute'),
  'anon cannot execute import_jobber_job_details'
);
select ok(
  exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'jobber_connection' and column_name = 'details_cursor')
  and exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'jobber_connection' and column_name = 'details_synced_at'),
  'jobber_connection has details_cursor and details_synced_at columns'
);

select * from finish();
rollback;
