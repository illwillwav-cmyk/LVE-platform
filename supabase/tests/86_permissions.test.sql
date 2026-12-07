begin;
create extension if not exists pgtap with schema extensions;
select plan(168);

-- Permissions, phase 1 (20261207010000_permissions.sql; spec section 9.1).
-- O = office with an Allow "Manage people" (as the office people present at setup get), O2 = office, S = supervisor, T = tech,
-- A2 = office moved onto a custom "Purchasing" role (costs and purchasing only), R = office whose access was removed,
-- S2 = a supervisor whose role is changed.

\set o  '00000000-0000-0000-0000-00000000000a'
\set o2 '00000000-0000-0000-0000-00000000000f'
\set s  '00000000-0000-0000-0000-00000000000d'
\set s2 '00000000-0000-0000-0000-0000000000d2'
\set t  '00000000-0000-0000-0000-00000000000b'
\set a2 '00000000-0000-0000-0000-0000000000a2'
\set r  '00000000-0000-0000-0000-00000000000e'
\set n  '00000000-0000-0000-0000-0000000000ee'

insert into auth.users (id, email) values
  (:'o', 'o@example.test'), (:'o2', 'o2@example.test'), (:'s', 's@example.test'), (:'s2', 's2@example.test'),
  (:'t', 't@example.test'), (:'a2', 'a2@example.test'), (:'n', 'n@example.test');
insert into auth.users (id, email, banned_until) values (:'r', 'r@example.test', now() + interval '1 day');
insert into profiles (id, full_name, role) values
  (:'o', 'O', 'office'), (:'o2', 'O2', 'office'), (:'s', 'S', 'supervisor'), (:'s2', 'S2', 'supervisor'),
  (:'t', 'T', 'tech'), (:'a2', 'A2', 'office'), (:'r', 'R', 'office');
insert into person_permissions (user_id, perm, allowed) values (:'o', 'people.manage', true), (:'r', 'people.manage', true);
select id as r_office from roles where built_in and base = 'office' \gset
select id as r_sup from roles where built_in and base = 'supervisor' \gset
select id as r_tech from roles where built_in and base = 'tech' \gset

-- the shape
select results_eq($$select name, base::text, built_in from roles order by name$$,
  $$values ('Office', 'office', true), ('Supervisor', 'supervisor', true), ('Tech', 'tech', true)$$, 'three built-in roles, one per app');
select is((select count(*)::int from profiles p join roles r on r.id = p.role_id and r.built_in and r.base = p.role), 7,
  'base sync: a profile inserted with only a role gets that app''s built-in role');
select is_empty($$select r.perm from private.permission_rules r, unnest(r.requires) q join private.permission_rules r2 on r2.perm = q
  where cardinality(r2.requires) > 0$$, 'a requirement requires nothing itself (one level)');
select is_empty($$select perm from private.permission_rules where 'tech' = any (bases)$$, 'no permission can ever be given to the Tech app');
select is_empty($$select perm from private.permission_rules where perm::text like 'money.%' and perm <> 'money.costs' and 'supervisor' = any (bases)$$,
  'field roles can only ever hold See costs among the money permissions');
select results_eq($$select r.name, rp.perm::text from role_permissions rp join roles r on r.id = rp.role_id order by r.name, rp.perm$$,
  $$values ('Office', 'settings.edit'), ('Office', 'money.costs'), ('Office', 'money.labor'), ('Office', 'money.sell'),
           ('Office', 'purchasing.requests'), ('Office', 'purchasing.po'), ('Office', 'purchasing.receive'),
           ('Supervisor', 'money.costs'), ('Supervisor', 'purchasing.receive')$$,
  'the defaults are today''s behaviour; Manage people is given to named people only');
select is(has_function_privilege('authenticated', 'private.has_perm(uuid, public.permission)', 'execute'), false, 'nobody can probe another person''s permissions');
select is(has_function_privilege('authenticated', 'private.can_for(uuid, public.permission)', 'execute'), false, 'nor through can_for');
select is(has_table_privilege('authenticated', 'private.permission_rules', 'select'), false, 'the rules table is not readable');

-- parity
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select is(my_permissions(), '{people.manage,settings.edit,money.costs,money.labor,money.sell,purchasing.requests,purchasing.po,purchasing.receive}'::permission[],
  'O (an admin) holds every permission');
select is(effective_permissions(:'s'), '{money.costs,purchasing.receive}'::permission[], 'an office user reads a supervisor''s set (View as)');
select is((select count(*)::int from roles), 3, 'the office reads every role');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000f","role":"authenticated"}';
select is(my_permissions(), '{settings.edit,money.costs,money.labor,money.sell,purchasing.requests,purchasing.po,purchasing.receive}'::permission[],
  'O2 (office) holds everything but Manage people');
select is((select count(*)::int from role_permissions) + (select count(*)::int from person_permissions) + (select count(*)::int from settings_audit), 0,
  'without Manage people the office reads no checklist, override or history');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000d","role":"authenticated"}';
select is(my_permissions(), '{money.costs,purchasing.receive}'::permission[], 'S holds costs and receiving, as today');
select is(effective_permissions(:'o'), '{}'::permission[], 'a supervisor can''t read someone else''s set');
select is((select count(*)::int from roles), 1, 'a supervisor reads only their own role');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select is(my_permissions(), '{}'::permission[], 'T holds nothing');
select is(private.can('money.costs'), false, 'a tech can''t see costs');
select is((select count(*)::int from roles), 1, 'a tech reads only their own role');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000e","role":"authenticated"}';
select is(my_permissions(), '{}'::permission[], 'R (access removed) holds nothing, not even their Allow');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000ff","role":"authenticated"}';
select is(private.can('settings.edit'), false, 'a login with no profile: false, never null');

-- as O: a custom office-base role, and A2 moved onto it
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select save_role(null, 'Purchasing', 'office', null) as purch \gset
select lives_ok(format($$select set_role_permissions(%L, '{money.costs,purchasing.requests,purchasing.po,purchasing.receive}')$$, :'purch'),
  'O ticks costs and purchasing for Purchasing');
select lives_ok(format($$select set_person_role(%L, %L)$$, :'a2', :'purch'), 'O moves A2 onto Purchasing');
select throws_ok($$select save_role(null, 'purchasing', 'supervisor', null)$$, '23505', 'There is already a role named purchasing', 'role names are unique, any case');
select throws_ok(format($$select save_role(%L, 'Buyers', 'supervisor', null)$$, :'purch'), '22023', null, 'a role''s app never changes');
select throws_ok($$select save_role(null, '   ', 'office', null)$$, '22023', null, 'a role needs a name');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a2","role":"authenticated"}';
select is(my_permissions(), '{money.costs,purchasing.requests,purchasing.po,purchasing.receive}'::permission[], 'A2 holds what Purchasing ticks');
select is(private.is_office(), true, 'and is still an office user (the base)');

-- the wall, as an admin: refused as a role permission and as an override
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select throws_ok(format($$select set_role_permissions(%L, '{money.costs,money.labor}')$$, :'r_sup'), '42501', 'Field roles can''t see labor or sell prices', 'Supervisor can''t get labor');
select throws_ok(format($$select set_role_permissions(%L, '{money.costs,money.sell}')$$, :'r_sup'), '42501', null, 'nor sell');
select throws_ok(format($$select set_role_permissions(%L, '{people.manage}')$$, :'r_sup'), '42501', null, 'nor Manage people');
select throws_ok(format($$select set_role_permissions(%L, '{money.costs}')$$, :'r_tech'), '42501', null, 'Tech can''t get costs');
select throws_ok(format($$select set_role_permissions(%L, '{money.labor}')$$, :'r_tech'), '42501', null, 'nor labor');
select throws_ok(format($$select set_role_permissions(%L, '{money.sell}')$$, :'r_tech'), '42501', null, 'nor sell');
select throws_ok(format($$select set_role_permissions(%L, '{purchasing.receive}')$$, :'r_tech'), '42501', null, 'nor anything else');
select throws_ok(format($$select set_person_permissions(%L, '{money.labor}', '{}')$$, :'s'), '42501', null, 'an Allow labor override on S is refused');
select throws_ok(format($$select set_person_permissions(%L, '{money.sell}', '{}')$$, :'s'), '42501', null, 'and sell');
select throws_ok(format($$select set_person_permissions(%L, '{money.costs}', '{}')$$, :'t'), '42501', null, 'an Allow costs override on T is refused');
select throws_ok(format($$select set_person_permissions(%L, '{money.labor}', '{}')$$, :'t'), '42501', null, 'labor on T');
select throws_ok(format($$select set_person_permissions(%L, '{money.sell}', '{}')$$, :'t'), '42501', null, 'sell on T');
select is((select count(*)::int from role_permissions where role_id in (:'r_sup', :'r_tech')), 2, 'the refused saves changed nothing');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000d","role":"authenticated"}';
select is(private.can('money.labor'), false, 'S still can''t see labor');

-- defense in depth: rows written around the RPC and the trigger still give false
reset role;
set local session_replication_role = replica;
insert into role_permissions (role_id, perm) values (:'r_tech', 'money.costs'), (:'r_sup', 'money.labor');
insert into person_permissions (user_id, perm, allowed) values (:'t', 'money.sell', true), (:'s', 'money.sell', true);
set local session_replication_role = origin;
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select is(private.can('money.costs'), false, 'a stray Tech costs row: still false');
select is(private.can('money.sell'), false, 'a stray tech sell override: still false');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000d","role":"authenticated"}';
select is(private.can('money.labor'), false, 'a stray Supervisor labor row: still false');
select is(private.can('money.sell'), false, 'a stray supervisor sell override: still false');
reset role;
set local session_replication_role = replica;
delete from role_permissions where (role_id, perm) in ((:'r_tech', 'money.costs'), (:'r_sup', 'money.labor'));
delete from person_permissions where perm = 'money.sell';
set local session_replication_role = origin;

-- requirements
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select throws_ok(format($$select set_role_permissions(%L, '{purchasing.po}')$$, :'purch'), '22023', 'purchasing.po needs money.costs',
  'Send POs without See costs is refused');
select lives_ok(format($$select set_person_permissions(%L, '{}', '{money.costs}')$$, :'a2'), 'O denies A2 costs');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a2","role":"authenticated"}';
select is(private.can('purchasing.po'), false, 'with costs off, purchasing.po is off too');
select is(my_permissions(), '{purchasing.requests,purchasing.receive}'::permission[], 'A2''s set without costs');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select lives_ok(format($$select set_person_permissions(%L, '{}', '{}')$$, :'a2'), 'O clears A2''s overrides');
select throws_ok(format($$select set_person_permissions(%L, '{money.costs}', '{money.costs}')$$, :'a2'), '22023', null, 'allow and deny at once is refused');

-- who edits: A2 has no Manage people
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a2","role":"authenticated"}';
select throws_ok($$select save_role(null, 'X', 'office', null)$$, '42501', null, 'A2 can''t add a role');
select throws_ok(format($$select delete_role(%L)$$, :'purch'), '42501', null, 'nor delete one');
select throws_ok(format($$select set_role_permissions(%L, '{money.costs,money.labor,money.sell}')$$, :'purch'), '42501', null, 'nor tick their own role');
select throws_ok(format($$select set_person_permissions(%L, '{people.manage}', '{}')$$, :'o2'), '42501', null, 'nor give an override');
select throws_ok(format($$select set_person_role(%L, %L)$$, :'o2', :'purch'), '42501', null, 'nor move a person');
select throws_ok(format($$select add_person_profile(%L, 'N', %L)$$, :'n', :'r_office'), '42501', null, 'nor add a person');
select throws_ok(format($$select record_access_change(%L, true)$$, :'t'), '42501', null, 'nor remove access');
select throws_ok(format($$insert into roles (name, base) values ('X', 'office')$$), '42501', null, 'A2 can''t write roles directly');
select throws_ok(format($$insert into role_permissions values (%L, 'money.labor')$$, :'purch'), '42501', null, 'nor role permissions');
select throws_ok(format($$insert into person_permissions values (%L, 'money.labor', true)$$, :'a2'), '42501', null, 'nor overrides');
select throws_ok($$insert into settings_audit (area) values ('role')$$, '42501', null, 'nor the history');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000d","role":"authenticated"}';
select throws_ok(format($$insert into role_permissions values (%L, 'purchasing.requests')$$, :'r_sup'), '42501', null, 'S can''t write role permissions');
select throws_ok(format($$insert into person_permissions values (%L, 'purchasing.requests', true)$$, :'s'), '42501', null, 'nor give themselves an override');
select throws_ok($$update roles set base = 'office'$$, '42501', null, 'nor change a role''s app');
select throws_ok($$delete from settings_audit$$, '42501', null, 'nor delete history');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select throws_ok(format($$insert into person_permissions values (%L, 'money.costs', true)$$, :'t'), '42501', null, 'T can''t write an override');
select throws_ok($$insert into roles (name, base) values ('Boss', 'office')$$, '42501', null, 'nor a role');
select throws_ok(format($$update profiles set role_id = %L where id = %L$$, :'r_office', :'t'), '42501', null, 'nor move themselves');
-- the column privilege: even an admin can't write role or role_id from the browser
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select throws_ok(format($$update profiles set role = 'office' where id = %L$$, :'t'), '42501', null, 'O can''t write profiles.role');
select throws_ok(format($$update profiles set role_id = %L where id = %L$$, :'r_office', :'t'), '42501', null, 'nor profiles.role_id');
select throws_ok(format($$insert into profiles (id, full_name) values (%L, 'N')$$, :'n'), '42501', null, 'nor insert a profile');
select throws_ok(format($$delete from profiles where id = %L$$, :'t'), '42501', null, 'nor delete one');
select throws_ok($$update role_permissions set perm = 'money.labor'$$, '42501', null, 'nor update a checklist row');
select lives_ok(format($$update profiles set full_name = 'Tee' where id = %L$$, :'t'), 'a name still changes');
select is((select full_name from profiles where id = :'t'), 'Tee', 'and it took');

-- self-edit
select throws_ok(format($$select set_person_role(%L, %L)$$, :'o', :'purch'), '42501', 'Ask another admin to change your role', 'O can''t change their own role');
select throws_ok(format($$select set_person_permissions(%L, '{}', '{}')$$, :'o'), '42501', null, 'nor their own permissions');
select throws_ok(format($$select record_access_change(%L, true)$$, :'o'), '42501', null, 'nor remove their own access');

-- base sync through the RPC: S2 with overrides moves to Tech, loses them, and they don't come back
reset role;
insert into person_permissions (user_id, perm, allowed) values (:'s2', 'purchasing.requests', true), (:'s2', 'money.costs', false);
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select lives_ok(format($$select set_person_role(%L, %L)$$, :'s2', :'r_tech'), 'O moves S2 to Tech');
select is((select role::text from profiles where id = :'s2'), 'tech', 'the base follows the role');
select is((select count(*)::int from person_permissions where user_id = :'s2'), 0, 'the overrides a tech can''t hold are deleted');
select lives_ok(format($$select set_person_role(%L, %L)$$, :'s2', :'r_sup'), 'and back to Supervisor');
select is((select count(*)::int from person_permissions where user_id = :'s2'), 0, 'the overrides do not come back');
select lives_ok(format($$select set_person_role(%L, %L)$$, :'t', :'purch'), 'O moves T to the office-base Purchasing');
select is((select role::text from profiles where id = :'t'), 'office', 'T is now office-base');
select lives_ok(format($$select set_person_role(%L, %L)$$, :'t', :'r_tech'), 'and back to Tech');

-- add a person and record access, as the admin
select lives_ok(format($$select add_person_profile(%L, ' New Tech ', %L)$$, :'n', :'r_tech'), 'O adds a person through the RPC');
select results_eq(format($$select full_name, role::text from profiles where id = %L$$, :'n'), $$values ('New Tech', 'tech')$$, 'trimmed, on Tech');
select lives_ok(format($$select record_access_change(%L, true)$$, :'n'), 'O records removing their access');

-- delete_role
select throws_ok(format($$select delete_role(%L)$$, :'purch'), '22023', 'Move its 1 person first', 'a role with people can''t be deleted');
select throws_ok(format($$select delete_role(%L)$$, :'r_tech'), '22023', null, 'nor a built-in role');
select save_role(null, 'Temp', 'supervisor', :'r_sup') as tmp \gset
select is((select array_agg(perm order by perm) from role_permissions where role_id = :'tmp'), '{money.costs,purchasing.receive}'::permission[],
  'a copied role starts with the source''s checklist');
select lives_ok(format($$select delete_role(%L)$$, :'tmp'), 'an empty custom role is deleted');

-- lockout: move O's Manage people onto the Office role, deny O2, then try to take it off the role
reset role;
delete from person_permissions where user_id = :'o';
insert into role_permissions (role_id, perm) values (:'r_office', 'people.manage');
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select lives_ok(format($$select set_person_permissions(%L, '{}', '{people.manage}')$$, :'o2'), 'O2 is denied Manage people');
select throws_ok(format($$select set_role_permissions(%L, '{settings.edit,money.costs,money.labor,money.sell,purchasing.requests,purchasing.po,purchasing.receive}')$$, :'r_office'),
  '23514', 'Someone must still be able to manage people', 'taking Manage people off Office when O is the last holder is refused');
reset role;
insert into person_permissions (user_id, perm, allowed) values (:'o', 'people.manage', true);
set local role authenticated;
select lives_ok(format($$select set_role_permissions(%L, '{settings.edit,money.costs,money.labor,money.sell,purchasing.requests,purchasing.po,purchasing.receive}')$$, :'r_office'),
  'with an Allow on O it succeeds');

-- the history
select is((select count(*)::int from settings_audit where area = 'role' and new->>'name' = 'Purchasing' and actor_id = :'o'), 1, 'making a role is recorded with its actor');
select is((select count(*)::int from settings_audit where area = 'role_permission' and role_id = :'purch' and actor_id = :'o'), 4, 'each ticked box is a line');
select is((select count(*)::int from settings_audit where area = 'person_role' and user_id = :'a2' and new->>'name' = 'Purchasing' and old->>'name' = 'Office' and actor_name = 'O'), 1,
  'moving A2 is recorded with the old and new role');
select is((select count(*)::int from settings_audit where area = 'person_permission' and user_id = :'a2' and actor_id = :'o'), 2, 'A2''s deny and its clearing');
select is((select count(*)::int from settings_audit where area = 'person_permission' and user_id = :'s2' and new is null), 2, 'the dropped overrides are recorded');
select is((select count(*)::int from settings_audit where area = 'access' and user_id = :'n' and (new->>'removed')::boolean), 1, 'removing access is recorded');
select is((select count(*)::int from settings_audit where area = 'role' and old->>'name' = 'Temp' and new is null), 1, 'deleting a role is recorded');
select is((select count(*)::int from settings_audit where area = 'role_permission' and role_id = :'r_office' and perm = 'people.manage' and (new->>'on')::boolean = false), 1,
  'the lockout-refused save left no line; the good one did');
reset role;
select throws_ok($$update settings_audit set actor_name = 'x'$$, '42501', null, 'the history can''t be changed, even by the owner');
select throws_ok($$delete from settings_audit$$, '42501', null, 'nor deleted');

-- ── Part 2: the phase 1 gates (20261207012000_money_purchasing_gates.sql) ──
reset role;
\set c1 '00000000-0000-0000-0000-0000000000c1'
\set ja '00000000-0000-0000-0000-00000000a001'
\set jx '00000000-0000-0000-0000-00000000a002'
insert into labour_classes (id, name, cost_rate_cents) values ('00000000-0000-0000-0000-0000000000b1', 'Technician', 4500);
insert into items (id, name, unit_cost_cents) values ('00000000-0000-0000-0000-0000000000e1', 'Dome camera', 18950);
insert into suppliers (id, name) values ('00000000-0000-0000-0000-0000000000e9', 'ADI');
insert into item_vendor_prices (item_id, supplier_id, unit_cost_cents) values ('00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-0000000000e9', 18000);
insert into customers (id, name) values (:'c1', 'Cust');
insert into jobs (id, job_number, customer_id, title) values (:'ja', 98601, :'c1', 'Active'), (:'jx', 98602, :'c1', 'Cancelled');
set local session_replication_role = replica;
update jobs set status = 'cancelled' where id = :'jx';
set local session_replication_role = origin;
insert into job_materials (id, job_id, description, quantity) values
  ('00000000-0000-0000-0000-0000000000f1', :'ja', 'Cable', 1), ('00000000-0000-0000-0000-0000000000f2', :'jx', 'Cable', 1);
insert into job_billed (job_id, billed_cents, as_of) values (:'ja', 100000, current_date);
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select create_estimate('W1', :'c1', null);
select current_version_id as v1 from estimates where title = 'W1' \gset
insert into proposals (version_id, scope) values (:'v1', 'Scope');
select is((select count(*)::int from estimates) + (select count(*)::int from proposals) + (select count(*)::int from job_billed)
          + (select count(*)::int from labour_classes), 4, 'the office reads bids, billed and labor as before');

-- narrowing: A2 (Purchasing: costs and purchasing only)
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a2","role":"authenticated"}';
select is((select count(*)::int from estimates), 0, 'A2 reads no estimate');
select is((select count(*)::int from estimate_versions) + (select count(*)::int from estimate_lines) + (select count(*)::int from estimate_labour_rates), 0,
  'nor its versions, lines or labor rates');
select is((select count(*)::int from proposals), 0, 'nor a proposal');
select is((select count(*)::int from labour_classes), 0, 'nor a labor class');
select is((select count(*)::int from job_billed), 0, 'nor what was billed');
select is((select count(*)::int from items), 1, 'A2 reads the catalog with its costs');
select is((select count(*)::int from item_vendor_prices), 1, 'and vendor prices');
select is((select count(*)::int from job_budget()), 1, 'and job_budget still works');
select throws_ok(format($$insert into estimates (title, customer_id) values ('x', %L)$$, :'c1'), '42501', null, 'A2 can''t make an estimate');
select throws_ok($$insert into labour_classes (name, cost_rate_cents) values ('x', 1)$$, '42501', null, 'nor a labor class');
select is_empty($$update company_settings set company_name = 'x' returning id$$, 'nor change company settings');
select is((select count(*)::int from company_settings), 1, 'company settings stay readable to the office (the phase 1 ceiling)');
select lives_ok($$insert into suppliers (name) values ('Wesco')$$, 'A2 adds a vendor (Send POs)');
-- O2 with sell denied
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select lives_ok(format($$select set_person_permissions(%L, '{}', '{money.sell}')$$, :'o2'), 'O denies O2 sell prices');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000f","role":"authenticated"}';
select is((select count(*)::int from job_billed) + (select count(*)::int from estimates), 0, 'without sell: no billed amount and no bid');
select is((select count(*)::int from labour_classes), 1, 'labor rates still show (labor allowed)');
-- T2-like check: someone with costs but no Send POs can read vendor prices and not change them
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select lives_ok(format($$select set_person_permissions(%L, '{}', '{purchasing.po}')$$, :'a2'), 'O takes Send POs off A2');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a2","role":"authenticated"}';
select is((select count(*)::int from item_vendor_prices), 1, 'A2 still reads vendor prices');
select is_empty($$update item_vendor_prices set unit_cost_cents = 1 returning item_id$$, 'but can''t change one');
select throws_ok($$select generate_job_pos_from_bom('00000000-0000-0000-0000-00000000a001')$$, '42501', null, 'nor generate POs');
select throws_ok($$insert into suppliers (name) values ('Graybar')$$, '42501', null, 'nor add a vendor');

-- widening: Mark ordered for a supervisor, only when given Answer material requests
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000d","role":"authenticated"}';
select throws_ok($$select mark_materials_ordered('{00000000-0000-0000-0000-0000000000f1}')$$, '42501', null, 'S can''t mark ordered by default');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select lives_ok(format($$select set_person_permissions(%L, '{purchasing.requests}', '{}')$$, :'s'), 'O gives S Answer material requests');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000d","role":"authenticated"}';
select is(mark_materials_ordered('{00000000-0000-0000-0000-0000000000f1}'), 1, 'now S marks a line on an active job ordered');
select throws_ok($$select mark_materials_ordered('{00000000-0000-0000-0000-0000000000f2}')$$, '42501', null, 'but not on a cancelled job');
select is(unmark_materials_ordered('{00000000-0000-0000-0000-0000000000f1}'), 1, 'and can undo it');
-- can_see_prices follows See costs
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select lives_ok(format($$select set_person_permissions(%L, '{}', '{money.costs}')$$, :'s'), 'O denies S costs');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000d","role":"authenticated"}';
select is(private.can_see_prices(), false, 'S without costs: no price arm');
select is((select count(*)::int from items), 0, 'S reads no item');
select is((select count(*)::int from job_budget()), 0, 'and nothing from job_budget');
select cmp_ok((select count(*)::int from profiles), '>', 1, 'but still reads people (to assign them)');

-- every can( use is on these fixed lists: a new one is a test edit, so a review
reset role;
select results_eq($$select (tablename::text || '.' || policyname::text) collate "default" from pg_policies where schemaname = 'public'
    and coalesce(qual, '') || coalesce(with_check, '') ~ 'can\(' order by 1$$,
  $$values
    ('check_dismissals.check_dismissals_office'), ('company_settings.company_settings_office'),
    ('customer_item_costs.customer_item_costs_office'), ('field_rules.field_rules_update'),
    ('inventory_locations.inventory_locations_office'), ('inventory_stock.inventory_stock_office'),
    ('inventory_transactions.inventory_transactions_office'), ('item_vendor_prices.item_vendor_prices_office'),
    ('item_vendor_prices.item_vendor_prices_select'), ('items.items_office'), ('job_billed.job_billed_office'),
    ('job_purchase_order_item_costs.job_po_item_costs_office'), ('job_purchase_order_item_costs.job_po_item_costs_select'),
    ('job_purchase_order_items.job_po_items_office'), ('job_purchase_orders.job_pos_office'),
    ('jobber_expenses.jobber_expenses_select'), ('jobber_jobs.jobber_jobs_select'),
    ('jobber_line_items.jobber_line_items_select'), ('labour_classes.labour_classes_office'),
    ('labour_classes.labour_classes_select'), ('material_requests.material_requests_select'), ('material_requests.material_requests_update'),
    ('person_permissions.person_permissions_select'), ('profiles.profiles_update'), ('rfi_templates.rfi_templates_delete'),
    ('rfi_templates.rfi_templates_insert'), ('rfi_templates.rfi_templates_update'), ('role_permissions.role_permissions_select'),
    ('settings_audit.settings_audit_select'), ('suppliers.suppliers_office')$$,
  'the policies that use can() are exactly these');
select results_eq($$select proname::text collate "default" from pg_proc where pronamespace in ('public'::regnamespace, 'private'::regnamespace)
    and prosrc ~ 'private\.can(_for)?\(' order by 1$$, $$values
    ('assert_manager'), ('can'), ('can_see_prices'), ('effective_permissions'), ('generate_job_pos_from_bom'),
    ('import_jobber_job_details'), ('import_jobber_jobs'), ('job_bom'), ('job_budget'), ('mark_materials_ordered'),
    ('mark_po_sent'), ('my_permissions'), ('receive_inventory'), ('record_inventory_transaction'), ('sees_bids'), ('unmark_materials_ordered')$$,
  'the functions that use can() are exactly these');
-- widen-shaped policies (a can( arm beside is_supervisor) name only permissions the supervisor base may hold
select is_empty($$select p.tablename, m[1] from pg_policies p,
    regexp_matches(coalesce(p.qual, '') || coalesce(p.with_check, ''), 'can\(''([a-z.]+)''', 'g') m
  where p.schemaname = 'public' and coalesce(p.qual, '') || coalesce(p.with_check, '') ~ 'is_supervisor'
    and not exists (select 1 from private.permission_rules r where r.perm::text = m[1] and 'supervisor' = any (r.bases))$$,
  'a supervisor arm is only opened by a permission the supervisor base may hold, never labor or sell');
select isnt_empty($$select 1 from pg_policies where policyname = 'material_requests_update' and qual ~ 'is_supervisor' and qual ~ 'purchasing\.requests'$$,
  'and the one phase 1 widen policy is shaped that way');

-- ── Part 3: review cases ──
reset role;
select id as e1 from estimates where title = 'W1' \gset
set local session_replication_role = replica;
update jobs set estimate_id = :'e1', baseline_version_id = :'v1' where id = :'ja';
set local session_replication_role = origin;
insert into storage.objects (bucket_id, name) values ('proposal-signatures', 'x/signed.pdf');
insert into material_requests (id, job_id, author_id, author_name, description, unit, quantity, note, status, status_note, status_changed_by_name) values
  ('00000000-0000-0000-0000-0000000000d1', :'ja', :'t', 'T', 'Ties', 'ea', 10, '', 'requested', '', ''),
  ('00000000-0000-0000-0000-0000000000d2', :'jx', :'t', 'T', 'Ties', 'ea', 10, '', 'requested', '', '');
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000aa', 'will@example.test');
insert into profiles (id, full_name, role) values ('00000000-0000-0000-0000-0000000000aa', 'will', 'office');
select is(private.can_for('00000000-0000-0000-0000-0000000000aa', 'people.manage'), false,
  'Manage people is seeded by profile id, never by name: a new office user named will gets nothing');
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select is((select count(*)::int from storage.objects where bucket_id = 'proposal-signatures'), 1, 'the office reads signed proposal PDFs');
select isnt(job_bom(:'e1'), null, 'and the job''s BOM');
select lives_ok(format($$select set_person_permissions(%L, '{purchasing.requests}', '{money.costs}')$$, :'s'), 'S: requests allowed, costs denied');
select lives_ok(format($$select set_person_permissions(%L, '{}', '{money.costs,money.sell,purchasing.receive,settings.edit}')$$, :'o2'),
  'O narrows O2: no costs, sell, receiving or settings');
select ok((select count(*) from pg_locks where locktype = 'advisory' and pid = pg_backend_pid()) > 0, 'a permission write holds the one advisory lock to the end of its transaction');
select lives_ok(format($$update profiles set full_name = 'Tee Two' where id = %L$$, :'t'), 'an admin renames someone');
reset role;
select is((select count(*)::int from settings_audit where area = 'name' and user_id = :'t' and actor_id = :'o' and new->>'full_name' = 'Tee Two'), 1,
  'and the rename is in the history');
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000f","role":"authenticated"}';
select is((select count(*)::int from storage.objects where bucket_id = 'proposal-signatures'), 0, 'O2 without sell can''t download a signed proposal');
select is(job_bom(:'e1'), null, 'O2 without costs gets no BOM');
select throws_ok($$select mark_po_sent('00000000-0000-0000-0000-0000000000ff', 'PO-1', current_date, 'email', '', '', null, '', null, '', '')$$,
  '42501', null, 'without See costs (so without Send POs), no PO marked sent');
select throws_ok($$select record_inventory_transaction('receive', '00000000-0000-0000-0000-0000000000e1', 1)$$, '42501', null, 'without receiving, no receive');
select throws_ok($$select record_inventory_transaction('adjust', '00000000-0000-0000-0000-0000000000e1', 1)$$, '42501', null, 'nor an adjust');
select throws_ok($$select import_jobber_jobs('[]', '[]')$$, '42501', null, 'without Change company settings, no Jobber import');
select throws_ok($$select convert_job_walk_to_estimate('00000000-0000-0000-0000-0000000000ff')$$, '42501', null, 'without all three money permissions, no job walk to estimate');
select is_empty($$update field_rules set overtime_after_hours = 50 returning id$$, 'nor a field rule change');
select is_empty(format($$update profiles set full_name = 'X' where id = %L returning id$$, :'t'), 'an office user without Manage people can''t rename someone else');
select lives_ok(format($$update profiles set full_name = 'Oh Two' where id = %L$$, :'o2'), 'but still renames themselves, as today');
select is(effective_permissions(:'s'), '{purchasing.requests,purchasing.receive}'::permission[],
  'an office user without Manage people still reads a field user''s set (View as needs it; data stays their own)');
-- a supervisor given Answer material requests, on an active job they don't lead
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000d","role":"authenticated"}';
select is((select count(*)::int from material_requests where id = '00000000-0000-0000-0000-0000000000d1'), 1, 'S sees the request on an active job');
select isnt_empty($$update material_requests set status = 'ordered' where id = '00000000-0000-0000-0000-0000000000d1' returning id$$, 'and marks it ordered');
select is_empty($$update material_requests set status = 'ordered' where id = '00000000-0000-0000-0000-0000000000d2' returning id$$, 'not on a cancelled job');
select is_empty(format($$update profiles set full_name = 'X' where id = %L returning id$$, :'s'), 'a supervisor can''t rename even themselves (as today)');

select * from finish();
rollback;
