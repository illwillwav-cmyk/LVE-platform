-- 20261209130000_trash_fixes.sql: what trash_record must refuse, and what must stay visible after a delete.
-- O = office.
begin;
create extension if not exists pgtap with schema extensions;
select plan(26);

\set o '00000000-0000-0000-0000-00000000000a'
\set c '00000000-0000-0000-0000-0000000000c1'
\set p '00000000-0000-0000-0000-0000000000f1'
\set j '00000000-0000-0000-0000-000000009101'
\set w '00000000-0000-0000-0000-000000009102'
\set co '00000000-0000-0000-0000-0000000c0001'
\set cov '00000000-0000-0000-0000-0000000c0002'
\set cos '00000000-0000-0000-0000-0000000c0003'
\set pr '00000000-0000-0000-0000-0000000e0001'
\set ph '00000000-0000-0000-0000-0000000e0002'
\set phv '00000000-0000-0000-0000-0000000e0003'
\set pj '00000000-0000-0000-0000-000000009201'

insert into auth.users (id, email) values (:'o', 'o@example.test');
insert into profiles (id, full_name, role) values (:'o', 'Olive Office', 'office');
insert into customers (id, name) values (:'c', 'Cust');
insert into properties (id, customer_id, street1) values (:'p', :'c', '1 Main St');
-- install job J with a warranty call W and a device it installed
insert into jobs (id, job_number, title, customer_id, property_id) values (:'j', 9101, 'Cameras', :'c', :'p');
insert into jobs (id, job_number, title, customer_id, property_id, kind, service_billing, warranty_of_job_id)
  values (:'w', 9102, 'Camera down', :'c', :'p', 'service', 'warranty', :'j');
insert into devices (property_id, job_id, location, installed_by) values (:'p', :'j', 'Lobby', :'o');
-- an approved change order on J: its money is in J's baseline
insert into estimates (id, title, customer_id, property_id, estimator_id, estimate_number, change_order_job_id, change_order_no)
  values (:'co', 'More cameras', :'c', :'p', :'o', 9201, :'j', 1);
insert into estimate_versions (id, estimate_id, version_no, material_markup_bp, labour_markup_bp, overhead_bp, tax_bp, cable_waste_bp, tax_labour)
  values (:'cov', :'co', 1, 0, 0, 0, 0, 0, false);
insert into estimate_sections (id, version_id, name, sort_order) values (:'cos', :'cov', 'Base', 1);
set local session_replication_role = replica; -- fixture only: approve_change_order's insert, without its guard
insert into job_baseline (job_id, section_id, sort_order, is_alternate, material_cost_cents, labour_cost_cents, overhead_cents,
    material_sell_cents, labour_sell_cents, sell_cents, labour_hours, change_order_id)
  values (:'j', :'cos', 1, false, 0, 0, 0, 0, 0, 800000, 0, :'co');
set local session_replication_role = origin;
-- a project with one phase, accepted into phase job J-9301-1
insert into estimates (id, title, customer_id, property_id, estimator_id, estimate_number, is_project)
  values (:'pr', 'Campus', :'c', :'p', :'o', 9301, true);
insert into estimates (id, title, customer_id, property_id, estimator_id, estimate_number, parent_estimate_id, phase_no)
  values (:'ph', 'Campus phase 1', :'c', :'p', :'o', 9302, :'pr', 1);
insert into estimate_versions (id, estimate_id, version_no, material_markup_bp, labour_markup_bp, overhead_bp, tax_bp, cable_waste_bp, tax_labour)
  values (:'phv', :'ph', 1, 0, 0, 0, 0, 0, false);
insert into jobs (id, job_number, title, customer_id, property_id, estimate_id, baseline_version_id)
  values (:'pj', 9301, 'Campus phase 1', :'c', :'p', :'ph', :'phv');

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';

-- ---- an approved change order stays: its money is in the job's sold value
select throws_ok(format($$select trash_record('estimate', %L)$$, :'co'), 'P0001',
  'More cameras is an approved change order on J-9101. It cannot be deleted.', 'an approved change order is refused');
select is((select sum(sell_cents)::bigint from job_baseline where job_id = :'j'), 800000::bigint, 'and the job keeps its CO money');

-- ---- a project goes only after its phase jobs and phases
select throws_ok(format($$select trash_record('estimate', %L)$$, :'pr'), 'P0001',
  'Campus has job J-9301-1. Delete the job first.', 'a project with a live phase job is refused');
select lives_ok(format($$select trash_record('job', %L)$$, :'pj'), 'trash the phase job');
select throws_ok(format($$select trash_record('estimate', %L)$$, :'pr'), 'P0001',
  'Campus still has 1 phase. Delete those first.', 'a project with a live phase is refused');
select is((select count(*)::int from estimates where id = :'ph'), 1, 'and the phase stays visible');
select lives_ok(format($$select trash_record('estimate', %L); select trash_record('estimate', %L)$$, :'ph', :'pr'),
  'the phase, then the project, go');

-- ---- an install job with a live warranty call is refused; its devices stay on the site when it goes
select throws_ok(format($$select trash_record('job', %L)$$, :'j'), 'P0001',
  'J-9101 · Cameras has service call J-9102. Delete the service call first.', 'an install job with a live warranty call is refused');
select is((select count(*)::int from jobs where id = :'w'), 1, 'and the warranty call stays visible');
select lives_ok(format($$select trash_record('job', %L); select trash_record('job', %L)$$, :'w', :'j'), 'the call, then the install job, go');
select is((select count(*)::int from devices where property_id = :'p'), 1, 'the devices it installed stay on the site');
select lives_ok(format($$select trash_record('estimate', %L)$$, :'co'), 'an approved change order goes once its job is in the Trash');
select lives_ok(format($$select restore_record('job', %L); select restore_record('job', %L)$$, :'j', :'w'), 'both come back');
select lives_ok(format($$select restore_record('estimate', %L)$$, :'co'), 'and so does the change order');

-- ---- a trashed estimate: no follow-ups (the reminder run reads the Trash with the secret key), no signing
select create_estimate('Gate', :'c') as ge \gset
select current_version_id as gv from estimates where id = :'ge' \gset
insert into proposals (version_id) values (:'gv');
select publish_proposal(:'gv', repeat('g', 43), '{"number": "E-1 v1", "alternates": []}');
select lives_ok(format($$select trash_record('estimate', %L)$$, :'ge'), 'trash the sent estimate');
set local role service_role;
set local request.jwt.claims = '{"role":"service_role"}';
select ok(exists (select 1 from trash_list() where kind = 'estimate' and record_id = :'ge'), 'the secret key sees it in the Trash');
select is(get_proposal_by_token(repeat('g', 43)), null, 'its link shows nothing');
select throws_ok(format($$select sign_proposal(%L, 'Ann', '', '', '{}', true, null, '', '', now(), '', '')$$, repeat('g', 43)),
  'P0001', 'proposal not found', 'and it cannot be signed');
select mark_proposal_viewed(repeat('g', 43));
reset role;
select is((select view_count from proposals where version_id = :'gv'), 0, 'and a view is not recorded');

-- ---- a change order whose job is in the Trash is hidden with it: no link, no view, no signing
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select create_estimate('Extra', :'c') as xe \gset
update estimates set change_order_job_id = :'j', change_order_no = 2 where id = :'xe';
select current_version_id as xv from estimates where id = :'xe' \gset
insert into proposals (version_id) values (:'xv');
select publish_proposal(:'xv', repeat('x', 43), '{"number": "E-2 v1", "alternates": []}');
select trash_record('job', :'w');
select trash_record('job', :'j');
set local role service_role;
set local request.jwt.claims = '{"role":"service_role"}';
select is(get_proposal_by_token(repeat('x', 43)), null, 'a CO on a trashed job shows nothing');
select throws_ok(format($$select sign_proposal(%L, 'Ann', '', '', '{}', true, null, '', '', now(), '', '')$$, repeat('x', 43)),
  'P0001', 'proposal not found', 'and it cannot be signed');
select mark_proposal_viewed(repeat('x', 43));
reset role;
select is((select view_count from proposals where version_id = :'xv'), 0, 'and a view is not recorded');
select is((select status::text from estimates where id = :'xe'), 'sent', 'nor does it move to Viewed');
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select restore_record('job', :'j');
select restore_record('job', :'w');

-- ---- re-uploading a meeting report that is in the Trash brings it back
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
create function pg_temp.report() returns jsonb language sql as $$
  select jsonb_build_object('schema', 'alv-lve-actions/v1',
    'source', jsonb_build_object('report', 'DAILY', 'reportType', 'daily-ops', 'reportDate', '2026-12-10', 'file', 'M.pdf'),
    'items', jsonb_build_array(jsonb_build_object('id', 'M-A01', 'title', 'Call Jo', 'owners', '[]'::jsonb)))
$$;
select import_meeting_report(pg_temp.report());
select id as mr from meeting_reports where file_base = 'M' \gset
select trash_record('meeting_report', :'mr');
select import_meeting_report(pg_temp.report());
select is((select count(*)::int from meeting_reports where file_base = 'M'), 1, 'the re-uploaded report shows');
select is((select count(*)::int from meeting_action_items where id = 'M-A01'), 1, 'with its items');
select is((select count(*)::int from trash_list() where kind = 'meeting_report'), 0, 'and it left the Trash');

select * from finish();
rollback;
