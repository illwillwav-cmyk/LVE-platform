begin;
create extension if not exists pgtap with schema extensions;
select plan(11);

-- Live estimates: the estimate tables are in the Realtime publication, and their row-level security is as it was
-- (Realtime sends a row only to someone whose select policy lets them read it, so a tech still receives none).

select set_eq($$select tablename::text from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public'
  and tablename like 'estimate%'$$,
  array['estimates', 'estimate_versions', 'estimate_sections', 'estimate_lines', 'estimate_line_components', 'estimate_labour_rates'],
  'the six estimate tables are published, and no other estimate table');
select is_empty($$select tablename::text from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public'
  and tablename in ('takeoff_marks', 'site_credentials', 'job_baseline', 'purchase_orders')$$, 'nothing else was published with them');
select is_empty($$select c.relname::text from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relname like 'estimate%' and c.relkind = 'r' and not c.relrowsecurity$$, 'RLS is still on for every estimate table');
select is_empty($$select relname::text from pg_class where relnamespace = 'public'::regnamespace and relname like 'estimate%'
  and relkind = 'r' and relreplident <> 'd'$$, 'default replica identity: a delete sends only the primary key');
select set_eq($$select tablename || ':' || policyname || ':' || cmd from pg_policies where schemaname = 'public' and tablename in
  ('estimates', 'estimate_versions', 'estimate_sections', 'estimate_lines', 'estimate_line_components', 'estimate_labour_rates')$$,
  $$values ('estimates:estimates_select:SELECT'), ('estimates:estimates_insert:INSERT'), ('estimates:estimates_update:UPDATE'), ('estimates:estimates_delete:DELETE'),
    ('estimate_versions:estimate_versions_select:SELECT'), ('estimate_versions:estimate_versions_insert:INSERT'),
    ('estimate_versions:estimate_versions_update:UPDATE'), ('estimate_versions:estimate_versions_delete:DELETE'),
    ('estimate_sections:estimate_sections_select:SELECT'), ('estimate_sections:estimate_sections_select_prices:SELECT'),
    ('estimate_sections:estimate_sections_insert:INSERT'), ('estimate_sections:estimate_sections_update:UPDATE'), ('estimate_sections:estimate_sections_delete:DELETE'),
    ('estimate_lines:estimate_lines_select:SELECT'), ('estimate_lines:estimate_lines_insert:INSERT'),
    ('estimate_lines:estimate_lines_update:UPDATE'), ('estimate_lines:estimate_lines_delete:DELETE'),
    ('estimate_line_components:estimate_line_components_select:SELECT'), ('estimate_line_components:estimate_line_components_insert:INSERT'),
    ('estimate_line_components:estimate_line_components_update:UPDATE'), ('estimate_line_components:estimate_line_components_delete:DELETE'),
    ('estimate_labour_rates:estimate_labour_rates_select:SELECT'), ('estimate_labour_rates:estimate_labour_rates_insert:INSERT'),
    ('estimate_labour_rates:estimate_labour_rates_update:UPDATE'), ('estimate_labour_rates:estimate_labour_rates_delete:DELETE')$$,
  'the estimate tables keep exactly their policies');

-- fixtures, as postgres: O = office, T = tech
insert into auth.users (id, email) values ('00000000-0000-0000-0000-00000000000a', 'o@example.test'), ('00000000-0000-0000-0000-00000000000b', 't@example.test');
insert into profiles (id, full_name, role) values ('00000000-0000-0000-0000-00000000000a', 'O', 'office'), ('00000000-0000-0000-0000-00000000000b', 'T', 'tech');
insert into customers (id, name) values ('00000000-0000-0000-0000-0000000000c1', 'Cust');

-- as O: an estimate with one line
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select create_estimate('Live', '00000000-0000-0000-0000-0000000000c1');
select current_version_id as v1 from estimates where title = 'Live' \gset
select id as s1 from estimate_sections where version_id = :'v1' \gset
insert into estimate_lines (version_id, section_id, sort_order, unit_cost_cents) values (:'v1', :'s1', 1, 1234);
select is((select count(*)::int from estimate_lines where version_id = :'v1'), 1, 'the office reads the line');

-- as T: the same select policies Realtime checks give nothing
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select is((select count(*)::int from estimates), 0, 'a tech reads no estimate');
select is((select count(*)::int from estimate_versions), 0, 'a tech reads no version (settings)');
select is((select count(*)::int from estimate_lines), 0, 'a tech reads no line');
select is((select count(*)::int from estimate_sections), 0, 'a tech reads no section');
select is((select count(*)::int from estimate_labour_rates), 0, 'a tech reads no labor rate');

select * from finish();
rollback;
