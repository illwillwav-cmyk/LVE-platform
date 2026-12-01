begin;
create extension if not exists pgtap with schema extensions;
select plan(26);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'o@example.test'),
  ('00000000-0000-0000-0000-00000000000b', 't@example.test');
insert into profiles (id, full_name, role) values
  ('00000000-0000-0000-0000-00000000000a', 'O', 'office'),
  ('00000000-0000-0000-0000-00000000000b', 'T', 'tech');

-- as O
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';

-- items: run import twice with the same payload; edit a cost in between
select is((select imported from import_jobber_items($$[
  {"jobber_id":"p1","name":"Cat6","description":"","category":"product","unit_cost_cents":18.5},
  {"jobber_id":"p2","name":"Jack","description":"","category":"product","unit_cost_cents":0}]$$)), 2, 'first run imports both');
select is((select unit_cost_cents from items where jobber_id = 'p1'), 18.5::numeric, 'fractional cents survive');
update items set unit_cost_cents = 999 where jobber_id = 'p1';
select is((select skipped from import_jobber_items($$[
  {"jobber_id":"p1","name":"Cat6","description":"","category":"product","unit_cost_cents":18.5},
  {"jobber_id":"p2","name":"Jack","description":"","category":"product","unit_cost_cents":0}]$$)), 2, 'second run imports nothing');
select is((select unit_cost_cents from items where jobber_id = 'p1'), 999::numeric, 'office edit survives a re-import');

-- customers: first sync c1 (2 properties) and c2; second sync only c1 with 1 property and a new name
select results_eq($$select * from apply_customer_sync(
  '[{"jobber_id":"c1","name":"One","company_name":"","email":"","phone":"","is_archived":false},
    {"jobber_id":"c2","name":"Two","company_name":"","email":"","phone":"","is_archived":false}]',
  '[{"jobber_id":"s1","customer_jobber_id":"c1","street1":"1 A St","street2":"","city":"","province":"","postal_code":"","country":""},
    {"jobber_id":"s2","customer_jobber_id":"c1","street1":"2 A St","street2":"","city":"","province":"","postal_code":"","country":""}]')$$,
  $$values (2, 2, 0)$$, 'first sync adds 2 customers and 2 properties');
select is((select archived from apply_customer_sync(
  '[{"jobber_id":"c1","name":"Renamed","company_name":"","email":"","phone":"","is_archived":false}]',
  '[{"jobber_id":"s1","customer_jobber_id":"c1","street1":"1 A St","street2":"","city":"","province":"","postal_code":"","country":""}]')), 1,
  'archived counts customers only (R4)');
select is((select name from customers where jobber_id = 'c1'), 'Renamed');
select is((select is_archived from customers where jobber_id = 'c2'), true, 'customer missing from Jobber is archived, not deleted');
select is((select count(*)::int from properties where not is_archived), 1, 'site removed in Jobber is archived');
select is((select count(*)::int from properties), 2, 'nothing is deleted');
-- c2 comes back in Jobber
select is((select archived from apply_customer_sync(
  '[{"jobber_id":"c1","name":"Renamed","company_name":"","email":"","phone":"","is_archived":false},
    {"jobber_id":"c2","name":"Two","company_name":"","email":"","phone":"","is_archived":false}]',
  '[{"jobber_id":"s1","customer_jobber_id":"c1","street1":"1 A St","street2":"","city":"","province":"","postal_code":"","country":""}]')), 0,
  'nobody is newly archived');
select is((select is_archived from customers where jobber_id = 'c2'), false, 'a customer back in Jobber is active again');

-- Review Focus 2
select throws_ok($$select * from apply_customer_sync('[]', '[]')$$, 'P0001', 'empty customer sync');
select throws_ok($$select * from apply_customer_sync(null, null)$$, 'P0001', 'empty customer sync', 'a null reply is empty too');
select is((select count(*)::int from customers where not is_archived), 2, 'an empty reply archives nobody');

-- as T
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select is_empty('select * from customers', 'tech cannot read customers');
select is_empty('select * from properties', 'tech cannot read properties');
select throws_ok($$select * from import_jobber_items('[]')$$, '42501');
select throws_ok($$select * from apply_customer_sync('[]', '[]')$$, '42501');

-- the sync lease, through the function the sync route calls
reset role;
set local role service_role;
select is(claim_jobber_sync(false), true, 'first sync takes the lease');
select is(claim_jobber_sync(true), false, 'a running sync blocks even a forced one');
update jobber_connection set sync_started_at = null, customers_synced_at = now() - interval '14 minutes';
select is(claim_jobber_sync(false), false, 'a sync under 15 minutes old is fresh enough');
select is(claim_jobber_sync(true), true, 'Sync now forces it');
update jobber_connection set sync_started_at = now() - interval '6 minutes';
select is(claim_jobber_sync(true), true, 'a lease older than 5 minutes can be taken over');
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select throws_ok('select claim_jobber_sync(true)', '42501', null, 'office cannot take the sync lease directly');

-- a live-sized sync with details (450 customers, 700 sites) finishes well inside the 8 s statement timeout
set local statement_timeout = '3s';
select lives_ok($$select * from apply_customer_sync(
  (select jsonb_agg(jsonb_build_object('jobber_id','speed-c'||g,'name','Customer '||g,'company_name','','email','','phone','','is_archived',false,
    'details', jsonb_build_object('first_name','A','last_name','B','is_company',true,'is_lead',false,'lead_source','',
      'emails', jsonb_build_array(jsonb_build_object('address','a'||g||'@x.test','label','main','primary',true)),
      'phones', '[]'::jsonb,'billing_street1', repeat('s',40),'billing_street2','','billing_city','','billing_province','',
      'billing_postal_code','','billing_country','','tags', jsonb_build_array('a'),
      'custom_fields', jsonb_build_array(jsonb_build_object('label','Notes','value',repeat('v',400))),
      'jobber_url','','jobber_updated_at','2026-11-01T00:00:00Z'))) from generate_series(1,450) g),
  (select jsonb_agg(jsonb_build_object('jobber_id','speed-p'||h,'customer_jobber_id','speed-c'||(1+h%450),'street1',h||' Main St',
    'street2','','city','','province','','postal_code','','country','',
    'details', jsonb_build_object('name','Site '||h,'is_billing',false,
      'custom_fields', jsonb_build_array(jsonb_build_object('label','Gate','value',repeat('g',300))),'jobber_url',''))) from generate_series(1,700) h))$$,
  'a live-sized sync with customer and site details finishes inside 3 s');
reset statement_timeout;

select * from finish();
rollback;
