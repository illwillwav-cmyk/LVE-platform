begin;
create extension if not exists pgtap with schema extensions;
select plan(8);

-- fixtures, as postgres: O = office, T = tech
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'o@example.test'),
  ('00000000-0000-0000-0000-00000000000b', 't@example.test');
insert into profiles (id, full_name, role) values
  ('00000000-0000-0000-0000-00000000000a', 'O', 'office'),
  ('00000000-0000-0000-0000-00000000000b', 'T', 'tech');
insert into labour_classes (id, name, cost_rate_cents) values
  ('00000000-0000-0000-0000-0000000000c1', 'Technician', 4500);
insert into items (name, unit_cost_cents, labour_class_id) values
  ('Dome camera', 18.5, '00000000-0000-0000-0000-0000000000c1');

-- as T
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select is_empty('select * from items', 'tech sees no items');
select is_empty('select * from labour_classes', 'tech sees no labour rates');
select is_empty('select * from company_settings', 'tech sees no markups');
select throws_ok($$insert into items (name) values ('x')$$, '42501');
update items set unit_cost_cents = 1;

-- as O
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select is((select unit_cost_cents from items limit 1), 18.5::numeric, 'tech update changed nothing; fractional cents kept');
select lives_ok($$insert into items (name, unit_cost_cents) values ('Cat6', 18.5)$$);
select is((select count(*)::int from company_settings), 1, 'settings row exists');
select throws_ok($$insert into company_settings (id) values (false)$$, '23514');

select * from finish();
rollback;
