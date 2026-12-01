begin;
create extension if not exists pgtap with schema extensions;
select plan(7);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'o@example.test'),
  ('00000000-0000-0000-0000-00000000000b', 't@example.test');
insert into profiles (id, full_name, role) values
  ('00000000-0000-0000-0000-00000000000a', 'O', 'office'),
  ('00000000-0000-0000-0000-00000000000b', 'T', 'tech');
insert into items (id, name, unit_cost_cents) values
  ('00000000-0000-0000-0000-0000000000d1', 'Dome camera', 18950),
  ('00000000-0000-0000-0000-0000000000d2', 'Cat6 plenum', 18.5);
insert into assemblies (id, name) values ('00000000-0000-0000-0000-0000000000e1', 'Camera drop');
insert into assembly_items (assembly_id, item_id, quantity) values
  ('00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-0000000000d1', 1),
  ('00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-0000000000d2', 15);

-- as T
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select is_empty('select * from assemblies', 'tech sees no assemblies');
select is_empty('select * from assembly_items', 'tech sees no assembly items');
select throws_ok($$insert into assemblies (name) values ('x')$$, '42501');
select throws_ok($$insert into assembly_items (assembly_id, item_id, quantity) values ('00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-0000000000d1', 1)$$, '42501');

-- as O
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select throws_ok($$delete from items where id = '00000000-0000-0000-0000-0000000000d1'$$, '23503', null, 'an item in use cannot be deleted');
delete from assemblies where id = '00000000-0000-0000-0000-0000000000e1';
select is((select count(*)::int from assembly_items), 0, 'deleting an assembly removes its rows');
select is((select count(*)::int from items), 2, 'items untouched');

select * from finish();
rollback;
