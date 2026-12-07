-- Permissions, phase 1 migration C (spec sections 5.1–5.3): where private.can() meets private.is_office().
-- Two shapes only. Narrow: an office arm becomes `is_office() AND <gate>` (it can only remove access; the built-in Office
-- role holds every permission but Manage people, so office users see no change). Widen: a named action permission whose
-- rules allow the supervisor base gets `OR (is_supervisor() AND can(<perm>) AND <job scope>)`; never for money.
--
-- MONEY INVENTORY (step 1). Every public table with a money-named column (the 01_roles regex
-- (^|_)(cost|price|cents|msrp|markup|margin|sell|rate|value|total|tax|budget|overhead|amount|bp)(_|$)), and its bucket:
--   Bids (cost, labor and sell mixed in rows: all three money permissions, private.sees_bids()):
--     estimates (value_cents), estimate_versions (markups, overhead, tax), estimate_lines (unit_cost_cents, labour_rate_cents,
--     markups), estimate_line_components (unit_cost_cents), estimate_labour_rates (cost_rate_cents), job_baseline (every
--     cost and sell column), proposals (price_display; with the bid), plus estimate_sections' office arm,
--     proposal_signatures (signed totals in the record) and house_standard_changes' office-only rows (labor markup, overhead).
--   Costs (money.costs): items (unit_cost_cents, msrp_cents), item_vendor_prices (unit_cost_cents), customer_item_costs
--     (unit_cost_cents), job_purchase_order_item_costs (unit_cost_cents), check_dismissals (the estimate checks' cost lines).
--   Labor (money.labor): labour_classes (cost_rate_cents).
--   Sell (money.sell): job_billed (billed_cents), jobber_jobs (total_cents), jobber_line_items (total_cents,
--     unit_price_cents), jobber_expenses (total_cents).
--   Office-wide, left as is in phase 1 (a known ceiling until phase 2 splits it out): company_settings (markup, overhead,
--     tax and waste percentages; never job dollars). Writes become settings.edit.
--   Not money (named so the guard can tell): tasks.progress_total (a count), job_walk_photos.markup (a drawing),
--     rfis.cost_impact (an enum: yes / no / tbd), items.price_check_days and cost_updated_at, item_vendor_prices.price_requested_at.
--
-- STORAGE: every bucket and what it holds. proposal-signatures (signed proposal PDFs, with totals) → bids. job-files
--   (prints, photos, crew and site files, closeout signatures), drawings (takeoff and plan sheets), job-walk-photos and
--   guide-files hold no money: unchanged. (PO and proposal PDFs are drawn on request, never stored.)
--
-- SECURITY DEFINER FUNCTIONS in the 01_roles allow-list (they bypass RLS, so each says what it does with money):
--   job_budget, job_bom: material costs → office arm and supervisor arm gain can('money.costs'). job_budget returns no
--     sell column (material_cost_cents minus labour material only), so the spec's material_sell_cents finding is moot.
--   generate_job_pos_from_bom, mark_po_sent: purchasing.po.
--   mark_materials_ordered, unmark_materials_ordered: purchasing.requests (widen: a supervisor with it, on jobs they see).
--   record_inventory_transaction: receive/adjust need purchasing.receive; it returns no cost.
--   convert_job_walk_to_estimate: sees_bids() (phase 2 makes it estimates.edit).
--   import_jobber_jobs, import_jobber_job_details: write Jobber totals, return counts → settings.edit (the Jobber sync).
--   No money returned, unchanged: add_job_sheet, add_person_profile, answer_rfi, clock_in_by_job_number,
--     confirm_material_fulfillment, create_pinned_*, create_service_call, delete_pin, delete_role, effective_permissions,
--     get_proposal_by_token / mark_proposal_viewed / sign_proposal (the customer link: the proposal as sent, by design),
--     get_rfi_by_token, house_standards / save_house_standards (cable feet, waste, material markup, margin floor: the
--     house-standards gate, office and supervisor, as today), job_device_marks, job_rfi_pins, list_crew_catalog_items,
--     mark_rfi_viewed, move_pin, pin_rfi, record_access_change, save_role, seed_job_sheets, send_rfi,
--     service_call_site, set_person_permissions, set_person_role, set_role_permissions, site_other_jobs, site_summaries
--     (names, addresses and map pins), vault_events, vault_revealed_by, visit_crew.

-- All three money permissions: what reading an estimate needs (its rows mix cost, labor and sell).
create function private.sees_bids() returns boolean language sql stable set search_path = '' as $$
  select private.can('money.costs') and private.can('money.labor') and private.can('money.sell')
$$;
revoke execute on function private.sees_bids() from public, anon;
grant execute on function private.sees_bids() to authenticated;

-- The supervisor price arm follows See costs (items, sections, assemblies, customers, properties, time-entry changes).
create or replace function private.can_see_prices() returns boolean
language sql stable security invoker set search_path = '' as $$
  select private.can('money.costs') and (private.is_office() or private.is_supervisor())
$$;
-- profiles is not a price arm: every office user and supervisor still reads every person (to assign them).
drop policy profiles_select on public.profiles;
create policy profiles_select on public.profiles for select to authenticated
  using (id = auth.uid() or private.is_office() or private.is_supervisor());

-- Migration helpers, dropped at the end.
-- Narrow: every private.is_office() in a policy becomes (private.is_office() AND <gate>); refuses a policy with none.
create function private.tmp_narrow(p_table text, p_policy text, p_gate text) returns void language plpgsql as $$
declare p record; q text; w text;
begin
  select * into strict p from pg_policies where schemaname = 'public' and tablename = p_table and policyname = p_policy;
  q := replace(p.qual, 'private.is_office()', format('(private.is_office() AND %s)', p_gate));
  w := replace(p.with_check, 'private.is_office()', format('(private.is_office() AND %s)', p_gate));
  if q is not distinct from p.qual and w is not distinct from p.with_check then
    raise exception 'policy %.% has no office arm', p_table, p_policy;
  end if;
  execute format('drop policy %I on public.%I', p_policy, p_table);
  execute format('create policy %I on public.%I as %s for %s to %s %s %s', p_policy, p_table, p.permissive, p.cmd,
    array_to_string(p.roles, ', '), case when q is not null then format('using (%s)', q) else '' end,
    case when w is not null then format('with check (%s)', w) else '' end);
end $$;
-- A definer function's body: one exact piece replaced (refuses zero or several matches), then re-created in place.
create function private.tmp_patch(p_fn regprocedure, p_from text, p_to text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if (length(d) - length(replace(d, p_from, ''))) / length(p_from) <> 1 then
    raise exception '% does not contain exactly one %', p_fn, p_from;
  end if;
  execute replace(d, p_from, p_to);
end $$;

-- Bids: read and write need all three money permissions.
select private.tmp_narrow(t, p, '(SELECT private.sees_bids())') from (values
  ('estimates', 'estimates_select'), ('estimates', 'estimates_insert'), ('estimates', 'estimates_update'), ('estimates', 'estimates_delete'),
  ('estimate_versions', 'estimate_versions_select'), ('estimate_versions', 'estimate_versions_insert'),
  ('estimate_versions', 'estimate_versions_update'), ('estimate_versions', 'estimate_versions_delete'),
  ('estimate_sections', 'estimate_sections_select'), ('estimate_lines', 'estimate_lines_select'),
  ('estimate_line_components', 'estimate_line_components_select'), ('estimate_labour_rates', 'estimate_labour_rates_select'),
  ('proposals', 'proposals_select'), ('job_baseline', 'job_baseline_select'), ('job_baseline', 'job_baseline_insert'),
  ('proposal_signatures', 'proposal_signatures_select')) v(t, p);
-- every estimate child table's write (lines, sections, components, labour rates, proposals) goes through version_editable
select private.tmp_patch('private.version_editable(uuid)', 'select private.is_office()', 'select private.is_office() and private.sees_bids()');
drop policy proposal_signatures_objects_read on storage.objects;
create policy proposal_signatures_objects_read on storage.objects for select to authenticated
  using (bucket_id = 'proposal-signatures' and private.is_office() and (select private.sees_bids()));
drop policy house_standard_changes_select on public.house_standard_changes;
create policy house_standard_changes_select on public.house_standard_changes for select to authenticated
  using ((private.is_office() and (not office_only or (select private.sees_bids()))) or (private.is_supervisor() and not office_only));

-- Costs
select private.tmp_narrow('items', 'items_office', '(SELECT private.can(''money.costs''::public.permission))');
select private.tmp_narrow('customer_item_costs', 'customer_item_costs_office', '(SELECT private.can(''money.costs''::public.permission))');
select private.tmp_narrow('check_dismissals', 'check_dismissals_office', '(SELECT private.can(''money.costs''::public.permission))');
-- vendor prices and PO costs: read with See costs, write with Send POs (which requires See costs)
select private.tmp_narrow('item_vendor_prices', 'item_vendor_prices_office', '(SELECT private.can(''purchasing.po''::public.permission))');
create policy item_vendor_prices_select on public.item_vendor_prices for select to authenticated
  using (private.is_office() and (select private.can('money.costs')));
select private.tmp_narrow('job_purchase_order_item_costs', 'job_po_item_costs_office', '(SELECT private.can(''purchasing.po''::public.permission))');
create policy job_po_item_costs_select on public.job_purchase_order_item_costs for select to authenticated
  using (private.is_office() and (select private.can('money.costs')));

-- Labor: read with labor; write also needs Change company settings
select private.tmp_narrow('labour_classes', 'labour_classes_office',
  '(SELECT private.can(''money.labor''::public.permission)) AND (SELECT private.can(''settings.edit''::public.permission))');
create policy labour_classes_select on public.labour_classes for select to authenticated
  using (private.is_office() and (select private.can('money.labor')));

-- Sell
select private.tmp_narrow(t, p, '(SELECT private.can(''money.sell''::public.permission))') from (values
  ('job_billed', 'job_billed_office'), ('jobber_jobs', 'jobber_jobs_select'), ('jobber_line_items', 'jobber_line_items_select'),
  ('jobber_expenses', 'jobber_expenses_select')) v(t, p);

-- Settings: company settings stay readable to the office (the phase 1 ceiling); writes need Change company settings.
select private.tmp_narrow('company_settings', 'company_settings_office', '(SELECT private.can(''settings.edit''::public.permission))');
create policy company_settings_select on public.company_settings for select to authenticated using (private.is_office());
select private.tmp_narrow(t, p, '(SELECT private.can(''settings.edit''::public.permission))') from (values
  ('rfi_templates', 'rfi_templates_insert'), ('rfi_templates', 'rfi_templates_update'), ('rfi_templates', 'rfi_templates_delete')) v(t, p);
select private.tmp_patch('public.import_jobber_jobs(jsonb, jsonb)', 'if not private.is_office() then',
  'if not (private.is_office() and private.can(''settings.edit'')) then');
select private.tmp_patch('public.import_jobber_job_details(text[], jsonb, jsonb, jsonb, jsonb, jsonb)', 'if not private.is_office() then',
  'if not (private.is_office() and private.can(''settings.edit'')) then');

-- Purchasing: POs and vendors are read by the office as before; writing them needs Send POs.
select private.tmp_narrow(t, p, '(SELECT private.can(''purchasing.po''::public.permission))') from (values
  ('suppliers', 'suppliers_office'), ('job_purchase_orders', 'job_pos_office'), ('job_purchase_order_items', 'job_po_items_office')) v(t, p);
create policy suppliers_select on public.suppliers for select to authenticated using (private.is_office());
create policy job_pos_office_select on public.job_purchase_orders for select to authenticated using (private.is_office());
create policy job_po_items_office_select on public.job_purchase_order_items for select to authenticated using (private.is_office());
select private.tmp_patch('public.generate_job_pos_from_bom(uuid)', 'if not private.is_office() then',
  'if not (private.is_office() and private.can(''purchasing.po'')) then');
select private.tmp_patch('public.mark_po_sent(uuid, text, date, text, text, text, date, text, timestamptz, text, text)', 'if not private.is_office() then',
  'if not (private.is_office() and private.can(''purchasing.po'')) then');
-- Stock: read by the office as before; receiving, adjusting and stock edits need Receive and adjust stock.
select private.tmp_narrow(t, p, '(SELECT private.can(''purchasing.receive''::public.permission))') from (values
  ('inventory_locations', 'inventory_locations_office'), ('inventory_stock', 'inventory_stock_office'),
  ('inventory_transactions', 'inventory_transactions_office')) v(t, p);
create policy inventory_locations_office_select on public.inventory_locations for select to authenticated using (private.is_office());
create policy inventory_stock_office_select on public.inventory_stock for select to authenticated using (private.is_office());
create policy inventory_transactions_office_select on public.inventory_transactions for select to authenticated using (private.is_office());
select private.tmp_patch('public.record_inventory_transaction(text, uuid, numeric, uuid, uuid, uuid, text, numeric, text, uuid)',
  'if p_type in (''receive'', ''adjust'') and not (private.is_office() or private.is_supervisor()) then',
  'if p_type in (''receive'', ''adjust'') and not ((private.is_office() or private.is_supervisor()) and private.can(''purchasing.receive'')) then');

-- Material requests (widen): the office with Answer material requests, or a supervisor given it, on a job a supervisor sees
-- (supervisor_sees_job: inside a definer function can_see_job would see every job).
drop policy material_requests_update on public.material_requests;
create policy material_requests_update on public.material_requests for update to authenticated
  using ((private.is_office() and (select private.can('purchasing.requests')))
         or (private.is_supervisor() and (select private.can('purchasing.requests')) and private.supervisor_sees_job(job_id)))
  with check ((private.is_office() and (select private.can('purchasing.requests')))
         or (private.is_supervisor() and (select private.can('purchasing.requests')) and private.supervisor_sees_job(job_id)));
-- ...and they read the requests they may answer (requests carry no price: description, unit, quantity, notes).
drop policy material_requests_select on public.material_requests;
create policy material_requests_select on public.material_requests for select to authenticated
  using (private.is_office() or author_id = auth.uid() or private.leads_job(job_id)
         or (private.is_supervisor() and (select private.can('purchasing.requests')) and private.supervisor_sees_job(job_id)));
-- Mark ordered on job materials (widen, same rule; a cancelled job is still refused inside)
select private.tmp_patch('public.mark_materials_ordered(uuid[], text)', 'if not private.is_office() then',
  'if not ((private.is_office() and private.can(''purchasing.requests''))
          or (private.is_supervisor() and private.can(''purchasing.requests'')
              and not exists (select 1 from public.job_materials m where m.id = any(p_ids) and not private.supervisor_sees_job(m.job_id)))) then');
select private.tmp_patch('public.unmark_materials_ordered(uuid[])', 'if not private.is_office() then',
  'if not ((private.is_office() and private.can(''purchasing.requests''))
          or (private.is_supervisor() and private.can(''purchasing.requests'')
              and not exists (select 1 from public.job_materials m where m.id = any(p_ids) and not private.supervisor_sees_job(m.job_id)))) then');

-- Definer reads that return material costs: job_budget and job_bom (office arm and supervisor arm).
select private.tmp_patch('public.job_budget(uuid)',
  'where case when p_job_id is null then j.status = ''active'' and (private.is_office() or private.is_supervisor())',
  'where private.can(''money.costs'') and case when p_job_id is null then j.status = ''active'' and (private.is_office() or private.is_supervisor())');
select private.tmp_patch('public.job_bom(uuid)',
  'and (private.is_office() or (private.is_supervisor() and j.status = ''active''))',
  'and (private.is_office() or (private.is_supervisor() and j.status = ''active'')) and private.can(''money.costs'')');
select private.tmp_patch('public.convert_job_walk_to_estimate(uuid)', 'if not private.is_office() then',
  'if not (private.is_office() and private.sees_bids()) then');

drop function private.tmp_narrow(text, text, text);
drop function private.tmp_patch(regprocedure, text, text);
