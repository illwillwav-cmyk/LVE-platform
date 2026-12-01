begin;
create extension if not exists pgtap with schema extensions;
select plan(21);

-- Smart layer stage 1: check rules, their history and per-estimate dismissals. Office and supervisors edit rules
-- (a starter rule only on/off, severity and its numbers); dismissals are office only and Revise carries them onto the
-- new section ids (Review Focus 3). A tech reads none of it.

-- fixtures, as postgres: O = office, S = supervisor, T = tech
\set o '00000000-0000-0000-0000-00000000000a'
\set s '00000000-0000-0000-0000-00000000000d'
\set t '00000000-0000-0000-0000-00000000000b'
\set cust '00000000-0000-0000-0000-0000000038f1'
\set prop '00000000-0000-0000-0000-0000000038f2'
insert into auth.users (id, email) values (:'o', 'o@example.test'), (:'s', 's@example.test'), (:'t', 't@example.test');
insert into profiles (id, full_name, role) values (:'o', 'O', 'office'), (:'s', 'S', 'supervisor'), (:'t', 'T', 'tech');
insert into customers (id, name, company_name) values (:'cust', 'Cust', 'Cust Co');
insert into properties (id, customer_id, street1, city) values (:'prop', :'cust', '1 Main St', 'Austin');

select is((select count(*)::int from check_rules where starter_no between 1 and 27), 27, '27 starter rules');
select results_eq($$select starter_no::int from check_rules where severity = 'note' order by starter_no$$,
  $$values (8), (13), (17), (18), (27)$$, 'notes by default: 8, 13, 17, 18, 27');
select id as r1 from check_rules where starter_no = 1 \gset
select id as r8 from check_rules where starter_no = 8 \gset
select id as r13 from check_rules where starter_no = 13 \gset

-- as S
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000d","role":"authenticated"}';
select lives_ok($$update check_rules set enabled = false where starter_no = 24$$, 'a supervisor turns rule 24 off');
update check_rules set params = '{"feet":600}' where starter_no = 13;
select is((select params from check_rules where starter_no = 13), '{"feet":600}'::jsonb, 'and sets rule 13''s feet');
select throws_ok($$update check_rules set params = '{"miles":1}' where starter_no = 13$$, '23514',
  'a starter rule changes only on/off, severity and its numbers', 'but cannot rename a starter rule''s numbers');
select is_empty($$delete from check_rules where starter_no = 13 returning id$$, 'cannot delete a starter rule');
select lives_ok($$insert into check_rules (when_type, needs_qty, needs_type, scope) values ('camera', 1, 'mount', 'section')$$,
  'adds a typed rule');
select results_eq(format($$select action, changed_by, changed_by_name, old_row -> 'params', new_row -> 'params'
  from check_rule_changes where rule_id = %L$$, :'r13'),
  format($$values ('update'::text, %L::uuid, 'S'::text, '{"feet":500}'::jsonb, '{"feet":600}'::jsonb)$$, :'s'),
  'history keeps who changed rule 13');
-- one number at a time, merged on the server: the rule's other number is kept
update check_rules set params = '{"max_cents_per_ft":400,"min_feet":50}' where starter_no = 26;
select is(set_check_rule_param((select id from check_rules where starter_no = 26), 'min_feet', 100), true, 'set_check_rule_param saves');
select is((select params from check_rules where starter_no = 26), '{"max_cents_per_ft":400,"min_feet":100}'::jsonb,
  'set_check_rule_param keeps the other number');
select throws_ok(format($$select set_check_rule_param(%L, 'miles', 1)$$, :'r13'), '23514',
  'a starter rule changes only on/off, severity and its numbers', 'set_check_rule_param still cannot add a number');

-- as O: dismiss rule 1 on section A and rule 8 for the whole estimate, then Revise
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select create_estimate('C1', :'cust', :'prop');
select e.id as e1, e.current_version_id as v1, s.id as seca from estimates e
  join estimate_sections s on s.version_id = e.current_version_id where e.title = 'C1' \gset
insert into check_dismissals (estimate_id, rule_id, section_id, shortfall) values
  (:'e1', :'r1', :'seca', 8), (:'e1', :'r8', null, 1);
insert into check_dismissals (estimate_id, rule_id, section_id, part, shortfall) values (:'e1', :'r13', :'seca', 'watts', 20);
update estimate_versions set locked_at = now() where id = :'v1';
select revise_estimate(:'e1') as v2 \gset
select results_eq(format($$select s.version_id from check_dismissals d join estimate_sections s on s.id = d.section_id
  where d.rule_id = %L order by s.version_id = %L$$, :'r1', :'v2'),
  format($$values (%L::uuid), (%L::uuid)$$, :'v1', :'v2'), 'revise moves dismissals onto the new section ids');
select is((select d.shortfall from check_dismissals d join estimate_sections s on s.id = d.section_id
  where s.version_id = :'v2' and d.rule_id = :'r1'), 8.00::numeric, 'and keeps the shortfall');
select is((select count(*)::int from check_dismissals where section_id is null), 1, 'an estimate-level dismissal is not duplicated');
select is((select d.part from check_dismissals d join estimate_sections s on s.id = d.section_id
  where s.version_id = :'v2' and d.rule_id = :'r13'), 'watts', 'and keeps the part');
select lives_ok(format($$insert into check_dismissals (estimate_id, rule_id, section_id, part, shortfall)
  values (%L, %L, null, 'total', 5)$$, :'e1', :'r8'), 'an estimate-level result can be dismissed on its total');
-- Ignore here again after the result got worse: the app's upsert, on an estimate-level row (section_id null)
insert into check_dismissals (estimate_id, rule_id, section_id, part, shortfall) values (:'e1', :'r8', null, '', 3)
  on conflict (estimate_id, rule_id, section_id, part) do update set shortfall = excluded.shortfall;
select is((select shortfall from check_dismissals where rule_id = :'r8' and section_id is null and part = ''), 3.00::numeric,
  're-ignoring an estimate-level check updates its shortfall');

-- as S
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000d","role":"authenticated"}';
select is_empty($$select * from check_dismissals$$, 'a supervisor reads no dismissals');

-- as T, last, so rows exist in all three tables
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select is_empty($$select * from check_rules$$, 'a tech reads no rules');
select is_empty($$select * from check_rule_changes$$, 'no rule history');
select is_empty($$select * from check_dismissals$$, 'no dismissals');

select * from finish();
rollback;
