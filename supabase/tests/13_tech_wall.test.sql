begin;
create extension if not exists pgtap with schema extensions;
select plan(58);

-- The tech wall (Review Focus 1): a tech who is on a job reads no priced row, from any table.
-- Tasks that add a tech table add it to the allow-list, the column-shape list and the fixtures here.

-- fixtures, as postgres: O = office, T = tech, S = supervisor; the library and a customer
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'o@example.test'),
  ('00000000-0000-0000-0000-00000000000b', 't@example.test'),
  ('00000000-0000-0000-0000-00000000000d', 's@example.test');
insert into profiles (id, full_name, role) values
  ('00000000-0000-0000-0000-00000000000a', 'O', 'office'),
  ('00000000-0000-0000-0000-00000000000b', 'T', 'tech'),
  ('00000000-0000-0000-0000-00000000000d', 'S', 'supervisor');
insert into labour_classes (id, name, cost_rate_cents) values ('00000000-0000-0000-0000-0000000000a1', 'Technician', 15500);
insert into items (id, name, unit_cost_cents, labour_hours_per_unit, labour_class_id)
  values ('00000000-0000-0000-0000-0000000000e1', 'Dome camera', 18950, 1.5, '00000000-0000-0000-0000-0000000000a1');
insert into suppliers (id, name) values ('00000000-0000-0000-0000-0000000000e9', 'ADI');
update items set supplier_id = '00000000-0000-0000-0000-0000000000e9' where id = '00000000-0000-0000-0000-0000000000e1';
insert into assemblies (id, name) values ('00000000-0000-0000-0000-0000000000a2', 'Camera drop');
insert into assembly_items (assembly_id, item_id, quantity)
  values ('00000000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-0000000000e1', 1);
insert into customers (id, name, company_name) values ('00000000-0000-0000-0000-0000000000c1', 'Cust', 'Cust Co');
insert into properties (id, customer_id, street1, city)
  values ('00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-0000000000c1', '1 Main St', 'Austin'),
         ('00000000-0000-0000-0000-0000000000f2', '00000000-0000-0000-0000-0000000000c1', '2 Side St', 'Austin');   -- no job here
update company_settings set company_name = 'LV Co', default_material_markup_bp = 2500;

-- as O: an estimate with a line, an assembly line with a component, and a draft proposal; accepted into job J; T on its task
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select create_estimate('W1', '00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000f1');
select e.id as e1, e.current_version_id as v1, s.id as gen1 from estimates e
  join estimate_sections s on s.version_id = e.current_version_id where e.title = 'W1' \gset
insert into estimate_lines (id, version_id, section_id, sort_order, item_id, description, quantity, unit_cost_cents)
  values ('00000000-0000-0000-0000-0000000000b1', :'v1', :'gen1', 1, '00000000-0000-0000-0000-0000000000e1', 'Dome camera', 12, 18950);
insert into estimate_lines (id, version_id, section_id, sort_order, assembly_id, description, quantity)
  values ('00000000-0000-0000-0000-0000000000b2', :'v1', :'gen1', 2, '00000000-0000-0000-0000-0000000000a2', 'Camera drop', 4);
insert into estimate_line_components (line_id, item_id, description, quantity_per, unit_cost_cents, labour_hours_per_unit)
  values ('00000000-0000-0000-0000-0000000000b2', '00000000-0000-0000-0000-0000000000e1', 'Dome camera', 1, 18950, 1.5);
insert into proposals (version_id, scope) values (:'v1', 'Scope text');
select accept_estimate_to_job(:'e1', '{}', 1000,
  format('[{"section_id":"%s","material_cost_cents":600,"labour_cost_cents":200,"labour_hours":8,"overhead_cents":0,"material_sell_cents":750,"labour_sell_cents":250,"sell_cents":1000}]', :'gen1')::jsonb,
  format('[{"section_id":"%s","item_id":"00000000-0000-0000-0000-0000000000e1","description":"Dome camera","unit":"ea","quantity":16,"sort_order":1}]', :'gen1')::jsonb);
select id as j from jobs where estimate_id = :'e1' \gset
select id as t1 from tasks where job_id = :'j' \gset
insert into task_assignees (task_id, job_id, user_id) values (:'t1', :'j', '00000000-0000-0000-0000-00000000000b');
insert into job_files (job_id, kind, file_name, storage_path) values (:'j', 'print', 'plan.pdf', :'j' || '/f1/plan.pdf');
-- site notes and crew site files: one at J's site, one at a site with no job
insert into site_notes (property_id, body) values
  ('00000000-0000-0000-0000-0000000000f1', 'Gate code 4411'), ('00000000-0000-0000-0000-0000000000f2', 'Ask for Sam');
insert into storage.objects (bucket_id, name) values   -- a site file's row needs its object first
  ('job-files', 'sites/00000000-0000-0000-0000-0000000000f1/f1/asbuilt.pdf'), ('job-files', 'sites/00000000-0000-0000-0000-0000000000f2/f2/rack.pdf');
insert into site_files (property_id, kind, file_name, storage_path) values
  ('00000000-0000-0000-0000-0000000000f1', 'crew', 'asbuilt.pdf', 'sites/00000000-0000-0000-0000-0000000000f1/f1/asbuilt.pdf'),
  ('00000000-0000-0000-0000-0000000000f2', 'crew', 'rack.pdf', 'sites/00000000-0000-0000-0000-0000000000f2/f2/rack.pdf');
-- a Jobber job at J's site (a total a tech must never read) and its note, through the import as the office
update customers set jobber_id = 'c1' where id = '00000000-0000-0000-0000-0000000000c1';   -- runs as O: office may update
update properties set jobber_id = 'p1' where id = '00000000-0000-0000-0000-0000000000f1';
select import_jobber_jobs('[{"jobber_id":"jj-1","job_number":2298,"client_jobber_id":"c1","property_jobber_id":"p1","total_cents":50000,"jobber_updated_at":"2026-01-01T00:00:00Z"}]',
                          '[{"jobber_id":"n-1","kind":"job","job_jobber_id":"jj-1","body":"Ladder in van 2","created_at":"2026-01-01T00:00:00Z"}]');
select import_jobber_job_details(
  array['jj-1'],
  '[{"jobber_id":"li-1","jobber_job_id":"jj-1","name":"Cam","description":"","quantity":1,"unit_price_cents":10000,"total_cents":10000,"taxable":true,"sort_order":0}]',
  '[{"jobber_id":"v-1","jobber_job_id":"jj-1","title":"Day 1","status":"completed","start_at":"2026-01-01T08:00:00Z","end_at":"2026-01-01T10:00:00Z","completed_at":"2026-01-01T10:00:00Z","assigned_names":["Pat"]}]',
  '[{"jobber_id":"te-1","jobber_job_id":"jj-1","user_name":"Pat","start_at":"2026-01-01T08:00:00Z","end_at":"2026-01-01T10:00:00Z","duration_minutes":120,"note":"","visit_jobber_id":"v-1"}]',
  '[{"jobber_id":"ex-1","jobber_job_id":"jj-1","title":"Wire","description":"","total_cents":2500,"expense_date":"2026-01-01T00:00:00Z","entered_by":"Pat"}]'
);
-- a closed time entry for T, entered and then corrected by the office (as O: the history keeps only an office user's changes)
insert into time_entries (id, job_id, user_id, started_at, ended_at)
  values ('00000000-0000-0000-0000-0000000000d1', :'j', '00000000-0000-0000-0000-00000000000b', now() - interval '3 hours', now() - interval '1 hour');
update time_entries set started_at = started_at - interval '1 hour', correction_note = 'On site from 6'
  where id = '00000000-0000-0000-0000-0000000000d1';

-- as T: a note, a daily report (its team note goes to From the field), a material request, a roadblock and a task photo of their own
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
insert into job_notes (job_id, body) values (:'j', 'Gate code 4411');
insert into daily_reports (job_id, report_date, hours, work_done, team_note) values (:'j', current_date, 6.5, 'Pulled 12 drops', 'Gate code changed');
insert into material_requests (job_id, description, quantity) values (:'j', 'Blue painter''s tape', 1);
select report_roadblock('00000000-0000-0000-0000-0000000000d2', :'j', 'No power at the head end', :'t1');
insert into job_files (job_id, kind, file_name, storage_path, roadblock_id)
  values (:'j', 'photo', 'panel.jpg', :'j' || '/reports/00000000-0000-0000-0000-00000000000b/00000000-0000-0000-0000-0000000000d2/panel.jpg',
          '00000000-0000-0000-0000-0000000000d2');
insert into job_files (job_id, kind, file_name, storage_path, task_id)
  values (:'j', 'photo', 'done.jpg', :'j' || '/reports/00000000-0000-0000-0000-00000000000b/' || :'t1' || '/done.jpg', :'t1');
-- as O: T's request is ordered (a notice to T; the roadblock above made one to the leads); as T: T reads it
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
update material_requests set status = 'ordered';
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select mark_notifications_read(null);
-- as T: a draft guide of their own; as O: a published guide with a step and a step photo
select start_guide('My draft', 'cabling');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select start_guide('Mounting a dome', 'cameras') as gr1 \gset
select guide_id as g1 from guide_revisions where id = :'gr1' \gset
insert into guide_steps (revision_id, sort_order, body) values (:'gr1', 1, 'Level the base') returning id as gs1 \gset
insert into guide_files (guide_id, revision_id, step_id, kind, file_name, storage_path)
  values (:'g1', :'gr1', :'gs1', 'photo', 'base.jpg', 'guides/' || :'g1' || '/00000000-0000-0000-0000-00000000000a/f1-base.jpg');
select publish_guide_revision(:'gr1');
-- as O: the guide is linked to the dome camera, so T's task (its section holds one) gets it; as T: T reads it
insert into guide_links (guide_id, item_id) values (:'g1', '00000000-0000-0000-0000-0000000000e1');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
insert into guide_reads (revision_id, guide_id) values (:'gr1', :'g1');
-- as T: a review request with a photo (a notice to the leads), and a vote
insert into guide_reviews (guide_id, reason, body) values (:'g1', 'out_of_date', 'The base changed') returning id as rv1 \gset
insert into guide_files (guide_id, review_id, kind, file_name, storage_path)
  values (:'g1', :'rv1', 'photo', 'base2.jpg', 'guides/' || :'g1' || '/00000000-0000-0000-0000-00000000000b/f2-base2.jpg');
insert into guide_feedback (revision_id, guide_id, helpful) values (:'gr1', :'g1', true);
-- as T: a tip with a photo
insert into guide_comments (guide_id, body) values (:'g1', 'Shim the base on brick') returning id as tip1 \gset
insert into guide_files (guide_id, comment_id, kind, file_name, storage_path)
  values (:'g1', :'tip1', 'photo', 'shim.jpg', 'guides/' || :'g1' || '/00000000-0000-0000-0000-00000000000b/f3-shim.jpg');
-- as O: a reply to T's tip
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
insert into guide_comments (guide_id, parent_id, body) values (:'g1', :'tip1', 'Use the plastic shims');
-- as O: a test-and-aim sign-off on J (slice 6 closeout)
insert into closeout_signoffs (job_id, kind) values (:'j', 'test_aim');
-- as O: slice 7 devices: a slot on J, a device on J at f1 and one at f2 (no job), and an event on each
insert into device_slots (job_id, device_type, label) values (:'j', 'camera', 'CAM-01');
insert into devices (id, property_id, job_id, device_type, label, location) values
  ('00000000-0000-0000-0000-0000000000a6', '00000000-0000-0000-0000-0000000000f1', :'j', 'camera', 'CAM-01', 'Lobby'),
  ('00000000-0000-0000-0000-0000000000a7', '00000000-0000-0000-0000-0000000000f2', null, 'camera', 'CAM-01', 'Gate');
insert into device_events (device_id, kind, body) values
  ('00000000-0000-0000-0000-0000000000a6', 'note', 'Aimed'), ('00000000-0000-0000-0000-0000000000a7', 'note', 'Aimed');
-- as O: the office home layout (a list of widget ids, never money)
insert into home_layouts (widgets) values ('{todo:l,money:m}');

-- as postgres: the fixture really did fill the money tables (otherwise the sweep proves nothing)
reset role;
insert into job_purchase_orders (id, job_id, vendor_name) values ('00000000-0000-0000-0000-0000000000a9', :'j', 'ADI');
insert into job_purchase_order_items (po_id, job_id, item_id, description, quantity_ordered)
  values ('00000000-0000-0000-0000-0000000000a9', :'j', '00000000-0000-0000-0000-0000000000e1', 'Dome camera', 2);
insert into item_vendor_prices (item_id, supplier_id, unit_cost_cents)
  values ('00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-0000000000e9', 18950);
-- slice 4 hub: a milestone on T's job and a visit T is on, linked to T's task (office/supervisor only)
insert into job_milestones (job_id, title) values (:'j', 'Rough-in');
insert into job_schedules (id, job_id, starts_at, ends_at)
  values ('00000000-0000-0000-0000-0000000000a8', :'j', now() + interval '1 day', now() + interval '1 day 2 hours');
insert into job_schedule_assignees (schedule_id, job_id, user_id)
  values ('00000000-0000-0000-0000-0000000000a8', :'j', '00000000-0000-0000-0000-00000000000b');
insert into job_schedule_tasks (schedule_id, task_id, job_id) values ('00000000-0000-0000-0000-0000000000a8', :'t1', :'j');
-- job plans: an uploaded sheet on J with a task pin on T's task
insert into job_plan_uploads (id, job_id, file_name, size_bytes, page_count) values ('00000000-0000-0000-0000-0000000000aa', :'j', 'Plan.pdf', 10, 1);
insert into job_sheets (id, job_id, upload_id, page_no, images, page_box, page_rotate)
  values ('00000000-0000-0000-0000-0000000000ab', :'j', '00000000-0000-0000-0000-0000000000aa', 1, '{}', '{0,0,10,10}', 0);
insert into plan_pins (created_by, job_id, sheet_id, x, y, kind, task_id)
  values ('00000000-0000-0000-0000-00000000000a', :'j', '00000000-0000-0000-0000-0000000000ab', 1, 1, 'task', :'t1');
select cmp_ok((select count(*)::int from estimate_lines), '>', 0);
select cmp_ok((select count(*)::int from job_baseline), '>', 0);
select cmp_ok((select count(*)::int from items), '>', 0);
select cmp_ok((select count(*)::int from proposals), '>', 0);
select cmp_ok((select count(*)::int from suppliers), '>', 0, 'a vendor exists');
select cmp_ok((select count(*)::int from job_purchase_order_item_costs), '>', 0, 'a PO line cost exists');
select cmp_ok((select count(*)::int from item_vendor_prices), '>', 0, 'a vendor price exists');
insert into customer_item_costs (customer_id, item_id, unit_cost_cents)
  values ('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000e1', 17000);
select cmp_ok((select count(*)::int from customer_item_costs), '>', 0, 'a customer special cost exists');
-- office flow part 2: a customer request and a proposal email (office-only tables, so the sweep below covers them)
insert into customer_requests (customer_id, what_for, notes) values ('00000000-0000-0000-0000-0000000000c1', 'TW request', 'gate code 9');
insert into proposal_emails (estimate_id, version_id, kind, to_email, sent_by) values (:'e1', :'v1', 'sent', 'tw@example.test', null);
select cmp_ok((select count(*)::int from customer_requests) + (select count(*)::int from proposal_emails), '>', 1, 'a request and a proposal email exist');
select cmp_ok((select count(*)::int from time_entry_changes), '>', 0);
select cmp_ok((select count(*)::int from notifications where to_leads), '>', 0, 'a notice to the leads exists');
select cmp_ok((select count(*)::int from guide_links), '>', 0, 'a catalogue link exists');
select cmp_ok((select count(*)::int from guide_queue), '>', 0, 'a From the field item exists');
select cmp_ok((select count(*)::int from jobber_line_items), '>', 0, 'a Jobber line item exists');
select cmp_ok((select count(*)::int from jobber_visits), '>', 0, 'a Jobber visit exists');
select cmp_ok((select count(*)::int from jobber_time_entries), '>', 0, 'a Jobber time entry exists');
select cmp_ok((select count(*)::int from jobber_expenses), '>', 0, 'a Jobber expense exists');
select is((select count(*)::int from profiles where role = 'supervisor'), 1, 'a supervisor exists');
-- shape: the tech tables cannot hold money
select is_empty($$select table_name::text, column_name::text from information_schema.columns
  where table_schema = 'public' and table_name in ('jobs','tasks','task_assignees','job_schedules','job_schedule_assignees','job_materials','job_files','job_notes','daily_reports','time_entries','material_requests','roadblocks','notifications','notification_reads','guides','guide_revisions','guide_steps','guide_files','task_guides','guide_reads','guide_reviews','guide_feedback','guide_comments','site_notes','site_files','jobber_notes','job_purchase_orders','job_purchase_order_items','inventory_locations','inventory_stock','inventory_transactions','closeout_signoffs','devices','device_events','device_slots','home_layouts','guide_step_photos','site_file_texts','job_plan_uploads','job_sheets','plan_pins','field_rules')
    and data_type in ('numeric','integer','bigint','smallint','real','double precision','money','json','jsonb','ARRAY')
    and (table_name, column_name) not in (('jobs','job_number'), ('jobs','phase_no'), ('jobs','setup_hidden'), ('jobs','warranty_months'), ('tasks','sort_order'), ('tasks','progress_done'), ('tasks','progress_total'), ('job_materials','quantity'),
         ('job_materials','sort_order'), ('job_files','size_bytes'), ('daily_reports','hours'), ('material_requests','quantity'),
         ('guide_revisions','tags'), ('guide_steps','sort_order'), ('guide_files','size_bytes'), ('site_files','size_bytes'),
         ('time_entries','checkin_lat'), ('time_entries','checkin_lng'), ('time_entries','checkin_accuracy_m'),
         ('time_entries','checkout_lat'), ('time_entries','checkout_lng'), ('time_entries','checkout_accuracy_m'),
         ('job_purchase_order_items','quantity_ordered'), ('job_purchase_order_items','quantity_received'), ('job_purchase_order_items','quantity_stocked'), ('job_purchase_order_items','sort_order'),
         ('inventory_transactions','quantity'), ('inventory_stock','quantity'), ('inventory_stock','min_quantity'), ('jobber_notes','job_number'),
         ('devices','vlan'), ('devices','nvr_channel'), ('device_slots','sort_order'), ('home_layouts','widgets'), ('guide_step_photos','size_bytes'),
         ('job_plan_uploads','size_bytes'), ('job_plan_uploads','page_count'), ('job_sheets','page_no'), ('job_sheets','images'),
         ('job_sheets','page_box'), ('job_sheets','page_rotate'), ('job_sheets','rotation'), ('job_sheets','user_unit'),
         ('job_sheets','version'), ('job_sheets','sort_order'), ('plan_pins','x'), ('plan_pins','y'),
         ('field_rules','overtime_after_hours'), ('field_rules','checkin_flag_ft'))$$,
  'tech tables hold no number, JSON or array column beyond the forty-nine named (quantities, sizes, order, GPS and plan geometry, never money)');
select is_empty($$select p.proname::text from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname in ('public','private') and p.prosecdef
    and p.proname not in ('get_proposal_by_token','mark_proposal_viewed','is_office','is_supervisor','leads_job',
                          'job_budget','job_bom','section_holds','house_standards','save_house_standards','package_feet_of','clock_in_by_job_number',
                          'generate_job_pos_from_bom','confirm_material_fulfillment','convert_job_walk_to_estimate','list_crew_catalog_items','record_inventory_transaction',
                          'job_site','site_other_jobs','site_summaries','visit_started_by_check_in','import_jobber_jobs','import_jobber_job_details','sign_proposal',
                          'create_service_call','service_call_site','vault_events','vault_revealed_by',
                          'send_rfi','get_rfi_by_token','mark_rfi_viewed','answer_rfi',
                          'seed_job_sheets','add_job_sheet','create_pinned_task','create_pinned_problem','create_pinned_photo','pin_rfi',
                          'move_pin','delete_pin','job_rfi_pins','create_pinned_device','job_device_marks',
                          'supervisor_sees_job','visit_crew','mark_materials_ordered','unmark_materials_ordered','mark_po_sent',
                          'has_perm','can_for','can','effective_permissions','save_role','delete_role','set_role_permissions',
                          'set_person_permissions','set_person_role','add_person_profile','record_access_change','audit_field_rules',
                          'record_access_event','audit_profile_name','is_walk_assignee','walk_camera_items','takeoff_sheet_exists',
                          'import_meeting_report','set_action_item_done','link_my_action_items','owns_action_item','link_action_owners',
                          'trashed','trash_record','restore_record','trash_list','save_push_subscription','push_audience')$$,
  'no security-definer function beyond the named allow-list');
select is_empty($$select relname::text from pg_class where relnamespace = 'public'::regnamespace and relkind in ('v','m')$$, 'still no views');

-- as T (on a job, with a task, a print, a note, a report, a time entry, a request, a roadblock and a task photo): Review Focus 1
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select cmp_ok((select count(*)::int from jobs), '>', 0, 'the tech does have a job, so the sweep below is meaningful');
select is(private.can_see_prices(), false, 'the tech cannot see prices');
select is((select count(*)::int from time_entries), 1, 'a tech reads their own time');
select is((select count(*)::int from material_requests), 1, 'a tech reads their own requests');
select is((select count(*)::int from roadblocks), 1, 'a tech reads the problem they reported');
select is((select count(*)::int from job_files where task_id is not null), 1, 'a tech reads the photo on their task');
select is((select count(*)::int from job_files where roadblock_id is not null), 1, 'and the photo on their roadblock');
select is((select count(*)::int from notifications), 1, 'a tech reads the notice to them, not the one to the leads');
select is((select count(*)::int from notification_reads), 1, 'and their own mark');
select is((select count(*)::int from guides), 2, 'a tech reads the published guide and their own draft''s');
select is((select count(*)::int from guide_revisions), 2, 'and both versions');
select is((select count(*)::int from guide_steps), 1, 'the published step');
select is((select count(*)::int from guide_files), 3, 'its photo, their review request''s and their tip''s');
select is((select count(*)::int from task_guides), 1, 'the guide on their task');
select is((select count(*)::int from guide_reads), 1, 'and their own read of it');
select is((select count(*)::int from guide_reviews), 1, 'their review request');
select is((select count(*)::int from guide_feedback), 1, 'and their own vote');
select is((select count(*)::int from guide_comments), 2, 'and their tip with its reply');
select is((select count(*)::int from site_notes), 1, 'a tech on a job reads that site''s notes and no other site''s');
select is((select count(*)::int from site_files), 1, 'and that site''s crew files and no other site''s');
select is((select count(*)::int from closeout_signoffs), 1, 'a tech on a job reads its sign-offs');
select is((select count(*)::int from job_sheets) + (select count(*)::int from plan_pins) + (select count(*)::int from job_plan_uploads), 3,
          'a tech on a job reads its plan sheet, upload and pin');
select is((select count(*)::int from jobber_notes), 1, 'and that site''s Jobber note, never the Jobber job and its total');
select is((select count(*)::int from devices), 1, 'a tech reads the devices at their job''s site and no other site''s');
select is((select count(*)::int from device_events), 1, 'and only those devices'' history');
select is((select count(*)::int from device_slots), 1, 'and their job''s expected devices');
select is((select count(*)::int from customer_item_costs), 0, 'a tech reads no customer special cost');
select lives_ok($$insert into home_layouts (widgets) values ('{todo:l}')$$, 'a tech can save their own home layout');
select is((select count(*)::int from home_layouts), 1, 'and reads only their own, never the office''s');
select is(json_array_length(site_summaries()), 0, 'a tech reads no site summary, not even their job''s site');
-- query_to_xml runs each count as the current role, under that role's row-level security
select is_empty($$select c.relname::text from pg_class c
  where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
    and c.relname not in ('profiles','roles','jobs','tasks','task_assignees','job_schedules','job_schedule_assignees','job_materials','job_files','job_notes','daily_reports','time_entries','material_requests','roadblocks','notifications','notification_reads','guides','guide_revisions','guide_steps','guide_files','task_guides','guide_reads','guide_reviews','guide_feedback','guide_comments','site_notes','site_files','jobber_notes','job_purchase_orders','job_purchase_order_items','inventory_locations','inventory_stock','inventory_transactions','closeout_signoffs','devices','device_events','device_slots','home_layouts','guide_step_photos','site_file_texts','job_plan_uploads','job_sheets','plan_pins','field_rules')
    and has_table_privilege(c.oid, 'select')
    and (xpath('/row/c/text()', query_to_xml(format('select count(*) as c from public.%I', c.relname), false, true, '')))[1]::text::int > 0$$,
  'a tech on a job reads zero rows from every table outside the allow-list');
select throws_ok('select * from jobber_connection', '42501');
select results_eq('select id from profiles', $$values ('00000000-0000-0000-0000-00000000000b'::uuid)$$, 'and still only their own profile');
-- the only two definer functions give a tech nothing without a customer's secret link
select is(get_proposal_by_token('x'), null);
select lives_ok($$select mark_proposal_viewed('x')$$);
-- the take-a-call functions refuse a tech: no call, and no site's warranty dates
select throws_ok($$select create_service_call('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000f1', 'x')$$, '42501');
select throws_ok($$select service_call_site('00000000-0000-0000-0000-0000000000f1')$$, '42501');

reset role;
select * from finish();
rollback;
