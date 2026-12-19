import type { Tool } from './rpc'

export const INSTRUCTIONS = `LVE (Acme Low Voltage) office data. You act as the signed-in office person; row-level security decides what you can see and change.
Call lve_guide first, before touching estimates, scopes, jobs or anything else. Read before you write, and say what you changed.
Money is integer cents, percentages are basis points. For estimates and jobs use the smart tools (catalog_search, estimate_get, estimate_add_item, estimate_add_assembly, proposal_send, proposal_email, estimate_accept_to_job, change_order_approve, scope_to_tasks), not raw lve_insert/lve_update. Use lve_schema to see tables and functions.
Before adding catalog lines, use catalog_search and ask the person which pricing to use when there's a choice (the preferred vendor is the default).`

const g = (...lines: string[]) => lines.join('\n')

export const GUIDE = {
  overview: g(
    'LVE is the office system for Acme Low Voltage (low-voltage installs): customers and sites, estimates, proposals, jobs, tasks, schedule, purchasing, inventory.',
    'You act as the signed-in office person. Row-level security (RLS) decides what you see and change; a table with no rows for you usually means you lack the permission.',
    '',
    'Tools:',
    '- lve_guide: this guide. Topics: overview, estimates, scope_and_tasks, walks, jobs, schedule, purchasing, money_units, rules.',
    '- lve_schema: tables, columns and functions. Check it before guessing a name.',
    '- lve_select / lve_insert / lve_update / lve_delete: raw table access. lve_call: run a database function.',
    '- Smart tools (use these, they reuse the app\'s own pricing and code):',
    '  catalog_search, estimate_get, estimate_add_item, estimate_add_assembly, proposal_send, proposal_email, estimate_accept_to_job, change_order_approve, scope_to_tasks.',
    '',
    'Habits:',
    '- Read first, then write. Say what you changed afterwards.',
    '- If a raw call is refused and names a smart tool, use that tool.',
    '- Money is in cents (see money_units). Read the rules topic before writing anything.',
  ),

  estimates: g(
    'Tables:',
    '- estimates: title, customer_id, property_id, status (draft|sent|viewed|accepted|declined|expired), current_version_id, accepted_alternate_ids, value_cents (cached selected sell), is_project, is_template, parent_estimate_id + phase_no (phases), change_order_job_id (change orders), estimate_number.',
    '- estimate_versions: material_markup_bp, labour_markup_bp, overhead_bp, tax_bp, tax_labour, cable_waste_bp, material_waste_bp, labour_difficulty, default_labour_class_id, locked_at, version_no.',
    '- estimate_sections: name, sort_order, is_alternate, kind (cameras|access_control|data_wap|intrusion_av_intercom|head_end|other), uses_existing_cabling, door_hardware_by_others.',
    '- estimate_lines: item_id or assembly_id, description, unit, measure (count|length), quantity, run_count, drop_per_run (length lines: feet = quantity + run_count*drop_per_run), waste_bp, unit_cost_cents, labour_hours_per_unit, labour_class_id, device_type, cable_kind.',
    '  unit_cost_cents is a SNAPSHOT copied from the item (or the customer\'s special cost in customer_item_costs) when the line is added.',
    '  Per-line overrides (null = use the version\'s): labour_rate_cents, material_markup_bp, labour_markup_bp, labour_difficulty.',
    '- estimate_line_components: the parts of an assembly line (item_id, quantity_per, unit_cost_cents, labour_hours_per_unit, labour_class_id).',
    '- estimate_labour_rates: (version_id, labour_class_id, cost_rate_cents). labour_classes.cost_rate_cents is the default.',
    '',
    'Pricing is computed, never stored (lib/pricing.ts):',
    '- Waste defaults to cable_waste_bp for length lines, material_waste_bp otherwise.',
    '- Labour rate: line override, else the version\'s rate for the class, else the default class.',
    '- Overhead = cost x overhead_bp. Sell = (cost + overhead) x (1 + markup). Assembly lines price from their components.',
    '- Base = non-alternate sections; selected = base + accepted alternates (is_alternate=true; accepted ids in estimates.accepted_alternate_ids).',
    '- Tax = (material sell + labour sell if tax_labour) x tax_bp.',
    '',
    'Do this:',
    '- Read an estimate with estimate_get (it prices it for you).',
    '- Pricing conversation: before adding catalogue lines, call catalog_search with estimate_id. It shows each item\'s preferred vendor, every vendor price (cheapest first, with age_days) and the customer\'s special cost.',
    '  If an item has more than one vendor price, a special cost, or a price older than 90 days, ask the person which to use (the preferred vendor is the default) and mention the price age. Then pass price_from (preferred|special|vendor) and vendor_id to estimate_add_item. The result says price_source.',
    '  Assemblies always price from their components\' item costs (special cost when there is one), as the app does.',
    '- Add lines with estimate_add_item or estimate_add_assembly so costs, waste and snapshots are right. Do not hand-insert estimate_lines.',
    '- A locked version (estimate_versions.locked_at set) refuses inserts and silently changes 0 rows on update/delete. Check locked_at; lve_call revise_estimate(p_estimate_id) makes a new editable version.',
    '- Create with lve_call create_estimate(p_title, p_customer_id?, p_property_id?, p_source_estimate_id?, p_is_template?). "Create similar": copy_estimate(p_estimate_id, p_customer_id, p_property_id, p_title). Projects: create_project(p_title, p_customer_id, p_property_id?), add_phase(p_project_id, p_title, p_source_estimate_id?). save_lines_as_assembly also exists.',
    '',
    'Proposals:',
    '- proposals has one row per version: price_display (lump_sum|by_section|itemised), options, scope, inclusions, exclusions, terms.',
    '- The scope of work text is proposals.scope. It is copied into jobs.scope_of_work when the job is created.',
    '- The proposal row is created when the Proposal tab is first opened. With none, sending refuses ("Open the Proposal tab...").',
    '- proposal_send prices the estimate, freezes a snapshot, locks the version and sets status sent. Never do this with raw calls. It does not return the customer link: it is on the estimate\'s Proposal tab.',
    '- proposal_email emails the PDF and sign link to the customer. Customers e-sign on the public page. Both ask the person first.',
    '- Accepting: estimate_accept_to_job (see jobs). Change orders: change_order_approve.',
  ),

  scope_and_tasks: g(
    'Scope text lives in jobs.scope_of_work (copied from proposals.scope at accept time).',
    'Tasks: tasks, task_assignees, task_line_items (materials on a task).',
    '',
    'Use scope_to_tasks to turn scope into tasks:',
    '- It reads jobs.scope_of_work and job_materials and proposes crew-safe tasks.',
    '- Modes: smart (bullets + matched materials), scope (bullets only), phases (rough-in, devices, head-end, general).',
    '- Without apply it only proposes. Show the proposal to the person. With apply it creates tasks, task_assignees and task_line_items.',
    '- Prices are stripped from any crew text it writes.',
    '',
    'Crew can read task title, description, materials, schedule and job scope. If you write or edit those fields yourself (lve_update on tasks or jobs.scope_of_work), keep them free of $, prices, markup, margin and tax. The server also scrubs obvious prices from crew text, but do not rely on it.',
    'A job gets one task per estimate section when accepted; scope_to_tasks adds more detailed ones.',
  ),

  walks: g(
    'Job walks are site visits before an estimate.',
    'Tables: job_walks, job_walk_items, job_walk_photos, job_walk_assignees.',
    '- Photos and markup are app-only; you cannot add or view them here.',
    '- convert_job_walk_to_estimate(p_walk_id) (lve_call) creates the estimate from the walk.',
    '  The walk needs a customer first. Running it twice returns the same estimate, so it is safe to retry.',
    '- Then continue with the estimates topic.',
  ),

  jobs: g(
    'Accepting an estimate:',
    '- estimate_accept_to_job builds the frozen budget (job_baseline, one row per section) and job_materials (assemblies exploded, waste included) from the app\'s own pricing.',
    '- The database does not re-price. Never hand-build job_baseline or job_materials, and never call accept_estimate_to_job / accept_project_to_jobs / create_job directly (blocked).',
    '- An estimate already accepted with no live job (accepted before jobs existed, or its job was cancelled): estimate_accept_to_job makes the job from the alternates accepted then.',
    '- A project accepts all open phases. Job numbers come from next_job_number unless you give one.',
    '- A job gets one task per section. Scope text comes from proposals.scope into jobs.scope_of_work.',
    '- Accepting creates a job and is hard to undo: confirm with the person that the estimate is right first.',
    '',
    'Change orders:',
    '- An estimate with change_order_job_id set is a change order for that job. Approve with change_order_approve, never approve_change_order (blocked).',
    '',
    'Billing/money on jobs: job_billed and Jobber totals need money.sell. No rows means you lack it.',
    'After accepting, see scope_and_tasks to turn the scope into tasks.',
  ),

  schedule: g(
    'Schedule tables: job_schedules (visits), job_schedule_assignees (people), job_schedule_tasks (tasks on a visit).',
    '- Move or re-staff a visit with lve_call apply_look_ahead_move(p_visit_id, p_starts_at|null, p_ends_at|null, p_add_people, p_remove_people, p_add_tasks[{taskId,userId}], p_remove_tasks). Null times mean unchanged.',
    '',
    'Meetings: meeting_reports, meeting_action_items, meeting_action_owners.',
    '- import_meeting_report(p jsonb) takes {schema:"alv-lve-actions/v1", source:{report,reportType,reportDate,file}, items:[...]}.',
    '- set_action_item_done(p_id, p_done) ticks an action item.',
    '',
    'Crew read the schedule: no prices in anything you write there.',
  ),

  purchasing: g(
    'Purchase orders and materials:',
    '- generate_job_pos_from_bom(p_job_id) creates POs from the job\'s bill of materials; generate_job_pos_for_new_material(p_job_id) covers materials added later. The database picks PO line costs; do not set them.',
    '- mark_po_sent(p_po_id, p_po_number, p_sent_on, p_how "shipping"|"pickup", ...) records a PO as sent.',
    '- confirm_material_fulfillment(p_po_id, "picked_up"|"on_site").',
    '- mark_materials_ordered(p_ids, p_note).',
    'PO costs need purchasing.po permission; without it you see no rows.',
    '',
    'Inventory:',
    '- record_inventory_transaction(p_type, p_item_id, p_quantity, p_from_location_id?, p_to_location_id?, p_job_id?, p_bin_location?, p_min_quantity?, p_note, p_request_id?).',
    '- receive_inventory(p_location, p_lines[{item_id, quantity, bin}]).',
    'Call all of these with lve_call. Use lve_schema for exact argument names.',
  ),

  money_units: g(
    'Money is integer cents. Columns end in _cents. 12500 = $125.00. Never send decimals or dollars.',
    'Percentages are basis points (bp), columns end in _bp. 10000 = 100%, 2500 = 25%, 825 = 8.25%.',
    'labour_difficulty is a multiplier (1 = normal).',
    'Totals (cost, sell, tax, margin) are computed by the app\'s pricing code and are not stored; estimates.value_cents is a cached selected sell. Use estimate_get for current numbers.',
    '',
    'Who sees money (RLS):',
    '- Bids (estimates and everything under them, job_baseline, proposals) need money.costs + money.labor + money.sell.',
    '- Items and special costs need money.costs. Labour classes need money.labor. job_billed and Jobber totals need money.sell. PO costs need purchasing.po.',
    '- An office user without a permission simply gets no rows. Say so instead of guessing.',
  ),

  rules: g(
    'Rules:',
    '- Blocked tables: jobber_connection, webauthn_credentials, site_credentials, site_credential_versions, credential_events, anything starting vault_. Do not ask for them.',
    '- Blocked functions (use the smart tool instead): publish_proposal / publish_project_proposal -> proposal_send; accept_estimate_to_job / accept_project_to_jobs / create_job -> estimate_accept_to_job; approve_change_order -> change_order_approve. sign_proposal, send_rfi, claim_jobber_*, vault_* and the customer-side link functions (answer_rfi, get_proposal_by_token, get_rfi_by_token, mark_proposal_viewed, mark_rfi_viewed) are never available.',
    '- Link tokens never come back. If asked for a public proposal or RFI link, say it is on the estimate\'s Proposal tab in the app.',
    '- Crew wall: crew (techs and supervisors) read tasks, task materials, schedules, job scope, guides and roadblocks. Never put $, prices, markup, margin or tax in any of those.',
    '- lve_update / lve_delete need filters; one with none is refused. An update that changes 0 rows did NOT work (locked version or RLS): tell the person.',
    '',
    'Deleting:',
    '- lve_delete moves estimates, jobs, customers, sites (properties), job walks, meeting reports and purchase orders to LVE\'s Trash. Restore with lve_call restore_record { p_kind, p_id } (kind: estimate, job, customer, site, walk, meeting_report, purchase_order); lve_call trash_list lists what is in the Trash.',
    '- Other tables hard-delete (RLS decides); there is no undo.',
    '- Delete, send and email tools ask the person first. Do not try to work around the question.',
    '',
    'Say what you changed after every write.',
  ),
}

export type Topic = keyof typeof GUIDE
const TOPICS = Object.keys(GUIDE)

export const guideTool: Tool = {
  description: 'How LVE works: data model, pricing, proposals, jobs, schedule, purchasing, units and rules. Call with no topic first for the overview and topic list.',
  inputSchema: { type: 'object', properties: { topic: { type: 'string', enum: TOPICS, description: 'Optional topic; omit for the overview and topic list.' } } },
  annotations: { readOnlyHint: true },
  run: async (_ctx, args: { topic?: string }) => {
    if (!args.topic) return { guide: GUIDE.overview, topics: TOPICS }
    if (!Object.hasOwn(GUIDE, args.topic)) throw new Error(`Unknown topic "${args.topic}". Valid topics: ${TOPICS.join(', ')}`)
    return GUIDE[args.topic as Topic]
  },
}
