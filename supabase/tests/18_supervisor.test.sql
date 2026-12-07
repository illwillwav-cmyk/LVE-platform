begin;
create extension if not exists pgtap with schema extensions;
select plan(71);

-- The field supervisor (Review Focus 1 and 2): reads every active job, its tasks and the pricing; changes and adds
-- tasks and assignments; deletes no task and gets no office admin. Reads no bid labour, rate or sell total (Q17).

-- fixtures, as postgres: O = office, S = supervisor, T and T2 = tech, RS = a supervisor whose access was removed
\set o '00000000-0000-0000-0000-00000000000a'
\set t '00000000-0000-0000-0000-00000000000b'
\set t2 '00000000-0000-0000-0000-00000000000c'
\set s '00000000-0000-0000-0000-00000000000d'
\set a '00000000-0000-0000-0000-0000000001a1'
\set b '00000000-0000-0000-0000-0000000001b1'
\set c '00000000-0000-0000-0000-0000000001c1'
insert into auth.users (id, email, banned_until) values
  (:'o', 'o@example.test', null), (:'t', 't@example.test', null), (:'t2', 't2@example.test', null),
  (:'s', 's@example.test', null),
  ('00000000-0000-0000-0000-00000000000e', 'rs@example.test', now() + interval '100 years');
insert into profiles (id, full_name, role) values
  (:'o', 'O', 'office'), (:'t', 'T', 'tech'), (:'t2', 'T2', 'tech'), (:'s', 'S', 'supervisor'),
  ('00000000-0000-0000-0000-00000000000e', 'RS', 'supervisor');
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
  values ('00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-0000000000c1', '1 Main St', 'Austin');

-- as O: estimate W1 (a line, an assembly line with a component, a proposal) accepted into job J;
-- W2 into job K, then cancelled (W2 back to Draft); W3 into job M, then complete; W4 Sent. W1's figures are distinct,
-- so no material read can hit them by chance.
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select create_estimate('W1', '00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000f1');
select create_estimate('W2', '00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000f1');
select create_estimate('W3', '00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000f1');
select create_estimate('W4', '00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000f1');
select e.id as e1, e.current_version_id as v1, s.id as gen1 from estimates e
  join estimate_sections s on s.version_id = e.current_version_id where e.title = 'W1' \gset
select e.id as e2, s.id as sec_k from estimates e
  join estimate_sections s on s.version_id = e.current_version_id where e.title = 'W2' \gset
select e.id as e3, s.id as gen3 from estimates e
  join estimate_sections s on s.version_id = e.current_version_id where e.title = 'W3' \gset
insert into estimate_lines (id, version_id, section_id, sort_order, item_id, description, quantity, unit_cost_cents)
  values ('00000000-0000-0000-0000-0000000000b1', :'v1', :'gen1', 1, '00000000-0000-0000-0000-0000000000e1', 'Dome camera', 12, 18950);
insert into estimate_lines (id, version_id, section_id, sort_order, assembly_id, description, quantity)
  values ('00000000-0000-0000-0000-0000000000b2', :'v1', :'gen1', 2, '00000000-0000-0000-0000-0000000000a2', 'Camera drop', 4);
insert into estimate_line_components (line_id, item_id, description, quantity_per, unit_cost_cents, labour_hours_per_unit)
  values ('00000000-0000-0000-0000-0000000000b2', '00000000-0000-0000-0000-0000000000e1', 'Dome camera', 1, 18950, 1.5);
insert into proposals (version_id, scope) values (:'v1', 'Scope text');
select accept_estimate_to_job(:'e1', '{}', 10048,
  format('[{"section_id":"%s","material_cost_cents":6011,"labour_cost_cents":2003,"labour_hours":8,"overhead_cents":409,"material_sell_cents":7517,"labour_sell_cents":2531,"sell_cents":10048}]', :'gen1')::jsonb,
  format('[{"section_id":"%s","item_id":"00000000-0000-0000-0000-0000000000e1","description":"Dome camera","unit":"ea","quantity":16,"sort_order":1}]', :'gen1')::jsonb);
select accept_estimate_to_job(:'e2', '{}', 1000,
  format('[{"section_id":"%s","material_cost_cents":600,"labour_cost_cents":200,"labour_hours":8,"overhead_cents":0,"material_sell_cents":750,"labour_sell_cents":250,"sell_cents":1000}]', :'sec_k')::jsonb,
  '[]'::jsonb);
select accept_estimate_to_job(:'e3', '{}', 1000,
  format('[{"section_id":"%s","material_cost_cents":600,"labour_cost_cents":200,"labour_hours":8,"overhead_cents":0,"material_sell_cents":750,"labour_sell_cents":250,"sell_cents":1000}]', :'gen3')::jsonb,
  '[]'::jsonb);
select id as j from jobs where estimate_id = :'e1' \gset
select id as k from jobs where estimate_id = :'e2' \gset
select id as m from jobs where estimate_id = :'e3' \gset
update jobs set status = 'cancelled' where id = :'k';
insert into closeout_signoffs (job_id, kind, not_needed, note) select :'m', k, true, 'Not needed in this test' from unnest(enum_range(null::closeout_check)) k;   -- slice 6: Complete needs a done closeout
update jobs set status = 'complete', warranty_start = current_date where id = :'m';
select id as s1 from tasks where job_id = :'j' \gset
insert into tasks (id, job_id, title) values (:'a', :'j', 'Pull cable'), (:'b', :'j', 'Site walk');
insert into task_assignees (task_id, job_id, user_id) values (:'a', :'j', :'t');
insert into job_files (job_id, kind, file_name, storage_path) values (:'j', 'print', 'plan.pdf', :'j' || '/f1/plan.pdf');
insert into job_files (job_id, kind, file_name, storage_path) values (:'j', 'office', 'po.pdf', :'j' || '/f2/po.pdf');
insert into time_entries (job_id, user_id, started_at, ended_at)
  values (:'j', :'t', now() - interval '3 hours', now() - interval '1 hour');

-- as T: a daily report and a material request of their own
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
insert into daily_reports (job_id, report_date, hours, work_done) values (:'j', current_date, 6.5, 'Pulled 12 drops');
insert into material_requests (job_id, description, quantity) values (:'j', 'Blue painter''s tape', 1);

-- as postgres: all three estimate statuses exist (guard_estimate_job lets W2 leave Accepted once K is cancelled),
-- and the figures nothing a supervisor reads may equal
reset role;
insert into job_purchase_orders (id, job_id, vendor_name) values ('00000000-0000-0000-0000-0000000000f9', :'j', 'ADI');
insert into job_purchase_order_items (po_id, job_id, item_id, description, quantity_ordered)
  values ('00000000-0000-0000-0000-0000000000f9', :'j', '00000000-0000-0000-0000-0000000000e1', 'Dome camera', 2);
insert into item_vendor_prices (item_id, supplier_id, unit_cost_cents)
  values ('00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-0000000000e9', 18950);
update estimates set status = 'draft' where id = :'e2';
update estimates set status = 'sent', value_cents = 5309 where title = 'W4';
select value_cents as val, (select tax_bp from estimate_versions where id = :'v1') as tax_bp from estimates where id = :'e1' \gset
set local role authenticated;

-- as S
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000d","role":"authenticated"}';
select is(private.is_supervisor(), true, 'a supervisor is a supervisor');
select is(private.is_office(), false, 'and not office');
select is(private.can_see_prices(), true, 'and sees prices');
select results_eq('select id from jobs', format('values (%L::uuid)', :'j'), 'a supervisor sees active jobs only');
select is((select count(*)::int from tasks where job_id = :'j'), 3, 'and every task on it, assigned or not');
select is((select count(*)::int from profiles), 5, 'and every person, to assign them');
select cmp_ok((select count(*)::int from items), '>', 0, 'the catalogue');
-- the bid wall (Review Focus 1)
select is_empty('select 1 from job_baseline', 'bid wall: job_baseline returns nothing');
select is_empty('select 1 from labour_classes', 'bid wall: labour_classes returns nothing');
select is_empty('select 1 from estimate_labour_rates', 'bid wall: estimate_labour_rates returns nothing');
select is_empty('select 1 from estimate_versions', 'bid wall: estimate_versions returns nothing');
select is_empty('select 1 from estimate_lines', 'bid wall: estimate_lines returns nothing');
select is_empty('select 1 from estimate_line_components', 'bid wall: estimate_line_components returns nothing');
select is_empty('select 1 from proposals', 'bid wall: proposals returns nothing');
select is_empty('select 1 from company_settings', 'bid wall: company_settings returns nothing');
select is_empty('select 1 from estimates', 'bid wall: estimates returns nothing');
select is_empty('select 1 from suppliers', 'vendors: suppliers returns nothing');
select is_empty('select 1 from job_purchase_order_item_costs', 'PO cost returns nothing');
select is_empty('select 1 from item_vendor_prices', 'vendor prices return nothing');
select is((select s.name from items i left join suppliers s on s.id = i.supplier_id
  where i.id = '00000000-0000-0000-0000-0000000000e1'), null, 'and an item joined to its vendor gives no name');
select is_empty($$select value_cents from estimates where status in ('draft','sent','accepted')$$, 'bid wall: value_cents unreadable for draft, sent and accepted');
select cmp_ok((select count(*)::int from estimate_sections), '>', 0, 'sections keep the arm');
-- the real guard on what job_budget returns: its exact signature
select is(pg_get_function_result('public.job_budget(uuid)'::regprocedure),
  'TABLE(job_id uuid, estimate_number integer, version_no integer, project_title text, section_id uuid, section_name text, sort_order double precision, is_alternate boolean, labour_hours numeric, material_cost_cents bigint)',
  'job_budget returns exactly hours and material columns');
select results_eq(format($$select labour_hours, material_cost_cents from job_budget(%L) where section_id is not null$$, :'j'),
  $$values (8::numeric, 6011::bigint)$$, 'job_budget: hours and material only');
select is((select count(*)::int from job_budget(:'k')), 0, 'job_budget: nothing for a cancelled job');
select is((select count(*)::int from job_budget(:'m')), 0, 'nor a complete one');
select is(job_bom(:'e3'), null, 'job_bom: nothing for an estimate whose job is complete');
select ok(job_bom(:'e1')::text !~ '"[a-z_]*(labour|rate|markup|sell|overhead|value|total|tax)[a-z_]*":', 'job_bom carries no labour key');
select is_empty(format($$
  with seen as (
    select unnest(array[labour_hours, material_cost_cents]::numeric[]) n from job_budget(%1$L)
    union all select (v #>> '{}')::numeric from jsonb_path_query(job_bom(%2$L), '$.** ? (@.type() == "number")') v)
  select n from seen where n in (%3$s, 7517 + 2531, 2531, 2003, 409, %3$s + round(%3$s * %4$s / 10000.0)) or n - 7517 = 2531 + round(%3$s * %4$s / 10000.0)$$,
  :'j', :'e1', :'val', :'tax_bp'), 'bid wall: no read equals the total, material plus labour sell, or gives labour by subtraction');
select md5((select json_agg(b)::text from job_budget(:'j') b) || job_bom(:'e1')::text) as before \gset
reset role;
update labour_classes set cost_rate_cents = cost_rate_cents + 777;
update company_settings set default_labour_markup_bp = default_labour_markup_bp + 1234;
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000d","role":"authenticated"}';
-- kept because the spec asks for it; job_baseline is frozen, so this is not the guard (the signature and value checks are)
select is(md5((select json_agg(b)::text from job_budget(:'j') b) || job_bom(:'e1')::text), :'before', 'bid wall: rate and markup changes move nothing a supervisor reads');
select is((select count(*)::int from time_entries), 1, 'everyone''s time on site');
select is((select count(*)::int from daily_reports), 1, 'every daily report');
select is((select count(*)::int from material_requests), 1, 'every material request');
select is((select count(*)::int from job_files where kind = 'print'), 1, 'the prints');
select is((select count(*)::int from job_files where kind = 'office'), 0, 'office files stay with the office');
select lives_ok(format($$insert into tasks (id, job_id, title) values (%L, %L, 'Label racks')$$, :'c', :'j'), 'a supervisor adds a task');
select throws_ok(format($$insert into tasks (job_id, section_id, title) values (%L, %L, 'x')$$, :'j', :'sec_k'), '42501', null, 'but not one posing as an estimate section');
select lives_ok(format($$insert into task_assignees (task_id, job_id, user_id) values (%L, %L, %L)$$, :'b', :'j', :'t2'), 'assigns a tech');
select lives_ok(format($$insert into task_assignees (task_id, job_id, user_id) values (%L, %L, %L)$$, :'c', :'j', :'s'), 'and a supervisor can be put on a task');
select lives_ok(format($$delete from task_assignees where task_id = %L and user_id = %L$$, :'a', :'t'), 'takes a tech off');
select lives_ok(format($$update tasks set title = 'Walk the site', due_date = '2026-11-20', priority = 'high' where id = %L$$, :'b'), 'edits a task');
select is((select title from tasks where id = :'b'), 'Walk the site', 'and the edit is saved');
select lives_ok(format($$update tasks set status = 'done' where id = %L$$, :'b'), 'sets any status, Done included');
select throws_ok(format($$update tasks set section_id = null where id = %L$$, :'s1'), '42501', 'a task''s job, section and maker are not changed', 'cannot move a task to another job or detach it from its section');
select throws_ok(format($$update tasks set job_id = %L where id = %L$$, :'m', :'b'), '42501', null, 'nor move it to another job');
select throws_ok(format($$update tasks set created_by = %L where id = %L$$, :'t2', :'b'), '42501', null, 'nor rewrite who made it');
select is_empty(format($$delete from tasks where id = %L returning id$$, :'c'), 'a supervisor cannot delete a task');
select is_empty($$update estimate_lines set quantity = 2 returning id$$, 'a supervisor cannot edit an estimate line');
select is_empty($$update estimates set title = 'x' returning id$$, 'cannot edit an estimate');
select throws_ok($$insert into items (name) values ('x')$$, '42501', null, 'cannot add a catalogue item');
select is_empty($$update labour_classes set cost_rate_cents = 1 returning id$$, 'cannot change a labour rate');
select throws_ok($$insert into labour_classes (name, cost_rate_cents) values ('x', 1)$$, '42501', null, 'cannot add a labour class');
select is_empty($$update company_settings set company_name = 'x' returning id$$, 'cannot change company settings');
select throws_ok($$update profiles set role = 'office'$$, '42501', null, 'cannot change anyone''s role');
select throws_ok($$insert into profiles (id, full_name, role) values (gen_random_uuid(), 'x', 'tech')$$, '42501', null, 'cannot add a person');
select is_empty(format($$update jobs set title = 'x' where id = %L returning id$$, :'j'), 'cannot edit the job');
select throws_ok(format($$insert into job_files (job_id, kind, file_name, storage_path) values (%L, 'print', 'p.pdf', %L)$$, :'j', :'j' || '/x/p.pdf'), '42501', null, 'cannot upload a print');
select is_empty($$update material_requests set status = 'ordered' returning id$$, 'cannot set a material request''s status');
select is_empty($$update time_entries set correction_note = 'x' returning id$$, 'cannot correct time');
select throws_ok($$select next_job_number()$$, '42501', null, 'cannot make a job');
select throws_ok($$select * from jobber_connection$$, '42501', null, 'cannot read the Jobber connection');
-- S is on task c: a supervisor on a task works it like a tech (the field job page's Check in card and request form)
select lives_ok(format($$insert into time_entries (job_id, task_id) values (%L, %L)$$, :'j', :'c'), 'a supervisor on a task checks in');
select isnt((select (check_out(id)).ended_at from time_entries where user_id = :'s' and ended_at is null), null, 'and checks out');
select lives_ok(format($$insert into material_requests (job_id, description, quantity) values (%L, 'Cable ties', 100)$$, :'j'), 'and asks for material');

-- as RS: a removed supervisor's unexpired token keeps no supervisor rights, like is_office
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000e","role":"authenticated"}';
select is(private.can_see_prices(), false, 'a supervisor whose access was removed sees no prices');

-- as T
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select is(private.can_see_prices(), false, 'a tech cannot see prices');
select is((select count(*)::int from job_budget()), 0, 'a tech gets no budget');
select is(job_bom(:'e1'), null, 'nor a BOM');
select is((select count(*)::int from tasks), 0, 'a tech taken off their task sees no task');   -- S removed T from a above
select throws_ok($$update profiles set role = 'supervisor' where id = '00000000-0000-0000-0000-00000000000b'$$, '42501');   -- no column privilege
reset role;
select is((select role::text from profiles where id = '00000000-0000-0000-0000-00000000000b'), 'tech', 'a tech cannot make themselves a supervisor');

select * from finish();
rollback;
