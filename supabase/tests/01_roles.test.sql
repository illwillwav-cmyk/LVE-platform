begin;
create extension if not exists pgtap with schema extensions;
select plan(24);

-- fixtures, as postgres: O = office, T and T2 = tech, S = supervisor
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

-- as T
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select is(auth.uid(), '00000000-0000-0000-0000-00000000000b'::uuid, 'claims setting reaches auth.uid()');
select is(private.is_office(), false, 'tech is not office');
select results_eq('select id from profiles', $$values ('00000000-0000-0000-0000-00000000000b'::uuid)$$, 'tech sees only own profile');
select throws_ok($$update profiles set role = 'office' where id = '00000000-0000-0000-0000-00000000000b'$$, '42501', null, 'the role column is not writable from the browser');
select is((select role::text from profiles where id = '00000000-0000-0000-0000-00000000000b'), 'tech', 'tech cannot promote self');
select throws_ok($$insert into profiles (id, full_name, role) values ('00000000-0000-0000-0000-00000000000c', 'x', 'office')$$, '42501');

-- as O
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select is(private.is_office(), true, 'office is office');
select is((select count(*)::int from profiles), 4, 'office sees all profiles');

-- as S
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000d","role":"authenticated"}';
select is(private.is_supervisor(), true, 'supervisor is supervisor');
select is(private.is_office(), false, 'and not office');

-- catalogue guards, as postgres; these protect every later migration
reset role;
select is_empty($$select relname from pg_class where relnamespace = 'public'::regnamespace
                  and relkind = 'r' and not relrowsecurity$$, 'every public table has RLS on');
select is_empty($$select table_name from information_schema.role_table_grants
                  where table_schema = 'public' and grantee = 'anon'$$, 'anon has no table privileges');
-- the `not in` list is the allow-list of tables a tech may read; a later stage adds a table to it by name, and only one with no money columns
select is_empty($$select tablename, policyname from pg_policies where schemaname = 'public'
                  and tablename not in ('profiles','jobs','tasks','task_assignees','job_schedules','job_schedule_assignees','job_materials','job_files','job_notes','daily_reports','time_entries','material_requests','roadblocks','notifications','notification_reads','guides','guide_revisions','guide_steps','guide_files','task_guides','guide_reads','guide_reviews','guide_feedback','guide_comments','site_notes','site_files','jobber_notes','job_purchase_orders','job_purchase_order_items','inventory_locations','inventory_stock','inventory_transactions','closeout_signoffs','devices','device_events','device_slots','home_layouts','guide_step_photos','site_file_texts','job_plan_uploads','job_sheets','plan_pins','field_rules','job_walks','job_walk_items','job_walk_photos','task_instruction_reads','job_walk_prints','job_walk_print_marks','meeting_action_items','meeting_action_owners','push_subscriptions')
                  and coalesce(qual,'') || coalesce(with_check,'') !~ '(is_office|version_editable|can_see_prices)'$$,
                'every policy outside the allow-list is office-only');
-- the supervisor's price arm reads and never writes
select is_empty($$select tablename, policyname from pg_policies where schemaname = 'public'
                  and coalesce(qual,'') || coalesce(with_check,'') ~ 'can_see_prices' and cmd <> 'SELECT'$$,
                'can_see_prices only ever opens reading');
-- Q17: the supervisor reads no labour money from the bid; a later migration cannot put the arm back
select is_empty($$select tablename::text, policyname::text from pg_policies where schemaname = 'public'
  and tablename in ('job_baseline','labour_classes','estimate_labour_rates','estimates','estimate_versions','estimate_lines',
                    'estimate_line_components','proposals','company_settings')
  and coalesce(qual,'') || coalesce(with_check,'') ~ '(can_see_prices|is_supervisor)'$$,
  'no supervisor arm on a table that carries labour money');
select is_empty($$select c.table_name::text, c.column_name::text from information_schema.columns c
  where c.table_schema = 'public' and c.table_name like 'estimate%' and c.column_name ~ '_(cents|bp)$'
    and exists (select 1 from pg_policies p where p.schemaname = 'public' and p.tablename = c.table_name
                and p.cmd in ('SELECT','ALL') and coalesce(p.qual,'') ~ '(can_see_prices|is_supervisor)')$$,
  'no estimate table a supervisor can read has a cents or basis-point column');
-- a tech table may gain a column only by also editing this guard
select is_empty($$select table_name::text, column_name::text from information_schema.columns
                  where table_schema = 'public'
                    and table_name in ('jobs','tasks','task_assignees','job_schedules','job_schedule_assignees','job_materials','job_files','job_notes','daily_reports','time_entries','material_requests','roadblocks','notifications','notification_reads','guides','guide_revisions','guide_steps','guide_files','task_guides','guide_reads','guide_reviews','guide_feedback','guide_comments','site_notes','site_files','jobber_notes','job_purchase_orders','job_purchase_order_items','inventory_locations','inventory_stock','inventory_transactions','closeout_signoffs','devices','device_events','device_slots','home_layouts','guide_step_photos','site_file_texts','job_plan_uploads','job_sheets','plan_pins','field_rules','job_walks','job_walk_items','job_walk_photos','task_instruction_reads','job_walk_prints','job_walk_print_marks','meeting_action_items','meeting_action_owners','push_subscriptions')
                    and column_name ~ '(^|_)(cost|price|cents|msrp|markup|margin|sell|rate|value|total|tax|budget|overhead|amount|bp)(_|$)'
                    and (table_name, column_name) not in (('tasks', 'progress_total'), ('job_walk_photos', 'markup'))$$,
                'no table a tech can read has a money-named column (progress_total is a task count, job_walk_photos.markup a drawing)');
select is_empty($$select relname from pg_class where relnamespace = 'public'::regnamespace
                  and relkind in ('r', 'p') and has_table_privilege('authenticated', oid, 'truncate')$$,
                'authenticated cannot truncate any public table: truncate ignores RLS');
select results_eq($$select p.proname::text collate "default" from pg_proc p where p.pronamespace = 'public'::regnamespace
                  and has_function_privilege('anon', p.oid, 'execute') order by 1$$,
                  $$values ('get_proposal_by_token'), ('get_rfi_by_token'), ('mark_proposal_viewed'), ('mark_rfi_viewed')$$,
                  'anon can execute only the proposal-link and RFI-link functions');
select is_empty($$select relname from pg_class where relnamespace = 'public'::regnamespace
                  and relkind in ('v', 'm')$$, 'no views in public: a view would bypass RLS');
select is_empty($$select tablename, policyname from pg_policies where schemaname = 'public'
                  and tablename = 'customer_item_costs' and coalesce(qual,'') || coalesce(with_check,'') !~ 'is_office'$$,
                'customer special costs are office-only');
select is_empty($$select tablename, policyname from pg_policies where schemaname = 'public'
                  and tablename in ('customer_requests', 'proposal_emails') and coalesce(qual,'') || coalesce(with_check,'') !~ 'is_office'$$,
                'customer requests and proposal emails are office-only');
select results_eq($$select proname::text collate "default" from pg_proc where pronamespace = 'public'::regnamespace
                  and prosecdef order by 1$$,
                  $$values ('add_job_sheet'), ('add_person_profile'), ('answer_rfi'), ('clock_in_by_job_number'), ('confirm_material_fulfillment'),
                          ('convert_job_walk_to_estimate'), ('create_pinned_device'), ('create_pinned_photo'), ('create_pinned_problem'), ('create_pinned_task'),
                          ('create_service_call'), ('delete_pin'), ('delete_role'), ('effective_permissions'), ('generate_job_pos_from_bom'), ('get_proposal_by_token'), ('get_rfi_by_token'),
                          ('house_standards'), ('import_jobber_job_details'), ('import_jobber_jobs'), ('import_meeting_report'), ('job_bom'), ('job_budget'), ('job_device_marks'), ('job_rfi_pins'), ('link_my_action_items'),
                          ('list_crew_catalog_items'), ('mark_materials_ordered'), ('mark_po_sent'), ('mark_proposal_viewed'), ('mark_rfi_viewed'), ('move_pin'), ('pin_rfi'), ('push_audience'),
                          ('record_access_change'), ('record_access_event'), ('record_inventory_transaction'), ('restore_record'), ('save_house_standards'), ('save_push_subscription'), ('save_role'), ('seed_job_sheets'), ('send_rfi'), ('service_call_site'), ('set_action_item_done'), ('set_person_permissions'), ('set_person_role'), ('set_role_permissions'),
                          ('sign_proposal'), ('site_other_jobs'), ('site_summaries'), ('trash_list'), ('trash_record'), ('unmark_materials_ordered'), ('vault_events'), ('vault_revealed_by'), ('visit_crew'), ('walk_camera_items')$$,
                  'the only security-definer functions in public are the proposal-link, supervisor bid read, house-standards, open-job clock-in, purchasing (with Mark ordered and PO sent), job-walk, inventory, site other-jobs, office Sites list, Jobber job import, proposal signing, take-a-call, office vault-activity, RFI, job plans, device icons, visit-crew names, walk camera angles, meeting action item, Trash, device push and permission ones');

-- Permissions (20261207012000): every table with a money-named column reads only through a money permission (its bucket:
-- bids, costs, labor or sell), so a new money table must pick a bucket. Office-wide in phase 1: company_settings. Not
-- money: tasks.progress_total (a count), job_walk_photos.markup (a drawing), rfis.cost_impact (yes/no/tbd).
select is_empty($$select p.tablename::text, p.policyname::text from pg_policies p
  where p.schemaname = 'public' and p.cmd in ('SELECT', 'ALL')
    and p.tablename in (select table_name from information_schema.columns where table_schema = 'public'
                        and column_name ~ '(^|_)(cost|price|cents|msrp|markup|margin|sell|rate|value|total|tax|budget|overhead|amount|bp)(_|$)')
    and p.tablename not in ('company_settings', 'tasks', 'job_walk_photos', 'rfis')
    and coalesce(p.qual, '') !~ '(can\(''(money\.|purchasing\.po)|sees_bids)'
    -- the supervisor price arm (can_see_prices: See costs) opens only cost-bucket tables, never labor or sell
    and not (coalesce(p.qual, '') ~ 'can_see_prices'
             and p.tablename in ('items', 'item_vendor_prices', 'customer_item_costs', 'job_purchase_order_item_costs', 'check_dismissals'))$$,
  'every money table''s read policies are gated by a money permission (the price arm on cost tables only)');

select * from finish();
rollback;
