begin;
create extension if not exists pgtap with schema extensions;
select plan(24);

-- 20261207030000_receive_inventory.sql: Receive items, many lines to one location in one call. Security invoker; the role
-- rule is the single receive's (office or supervisor with Receive and adjust stock), and every line goes through
-- record_inventory_transaction.
-- O = office, S = supervisor, T = tech. Two catalogue items (one with a cost); Main warehouse.
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'o@example.test'),
  ('00000000-0000-0000-0000-00000000000b', 's@example.test'),
  ('00000000-0000-0000-0000-00000000000c', 't@example.test');
insert into profiles (id, full_name, role) values
  ('00000000-0000-0000-0000-00000000000a', 'O', 'office'),
  ('00000000-0000-0000-0000-00000000000b', 'S', 'supervisor'),
  ('00000000-0000-0000-0000-00000000000c', 'T', 'tech');
insert into items (id, name, part_number, unit_cost_cents) values
  ('00000000-0000-0000-0000-0000000000d1', 'Dome camera', 'DC-1', 12500),
  ('00000000-0000-0000-0000-0000000000d2', 'Cat6 jack', 'J6', 0);
insert into inventory_locations (id, name, location_type) values ('00000000-0000-0000-0000-0000000000e1', 'Main warehouse', 'warehouse');
select '00000000-0000-0000-0000-0000000000d1' as d1, '00000000-0000-0000-0000-0000000000d2' as d2,
       '00000000-0000-0000-0000-0000000000e1' as main \gset

select is((select prosecdef from pg_proc where oid = 'public.receive_inventory(uuid, jsonb)'::regprocedure), false,
  'receive_inventory is security invoker: row-level security decides');
select function_returns('public', 'receive_inventory', array['uuid', 'jsonb'], 'integer', 'it gives back a count of lines, nothing about the items');
select is(has_function_privilege('anon', 'public.receive_inventory(uuid, jsonb)', 'execute'), false, 'anon cannot call it');

-- as O
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select is(receive_inventory(:'main', format('[{"item_id":"%s","quantity":4,"bin":"A1"},{"item_id":"%s","quantity":10},{"item_id":"%s","quantity":2}]', :'d1', :'d2', :'d1')::jsonb),
  3, 'the office receives three lines in one call');
select is((select quantity from inventory_stock where location_id = :'main' and item_id = :'d1'), 6::numeric, 'both lines of one item add up');
select is((select bin_location from inventory_stock where location_id = :'main' and item_id = :'d1'), 'A1', 'with the bin given');
select is((select quantity from inventory_stock where location_id = :'main' and item_id = :'d2'), 10::numeric, 'and the other item');
select is((select count(*)::int from inventory_transactions where transaction_type = 'receive' and to_location_id = :'main' and performed_by_name = 'O'),
  3, 'one normal receive movement per line, by O');

select throws_ok(format($$select receive_inventory(%L, '[{"item_id":"%s","quantity":5},{"item_id":"%s","quantity":0}]')$$, :'main', :'d1', :'d2'),
  '22023', 'Line 2: quantity must be greater than zero', 'a quantity of 0 is refused, naming the line');
select is((select quantity from inventory_stock where location_id = :'main' and item_id = :'d1'), 6::numeric, 'and the good line before it is not kept (all or nothing)');
select throws_ok(format($$select receive_inventory(%L, '[{"item_id":"%s","quantity":-1}]')$$, :'main', :'d1'),
  '22023', 'Line 1: quantity must be greater than zero', 'a negative quantity is refused');
select throws_ok(format($$select receive_inventory(%L, '[{"item_id":"%s","quantity":1},{"item_id":"00000000-0000-0000-0000-0000000000ff","quantity":1}]')$$, :'main', :'d1'),
  '22023', 'Line 2: unknown item', 'an unknown item is refused');
select throws_ok(format($$select receive_inventory(%L, '[{"quantity":1}]')$$, :'main'), '22023', 'Line 1: unknown item', 'a line with no item is refused');
select throws_ok(format($$select receive_inventory('00000000-0000-0000-0000-0000000000ef', '[{"item_id":"%s","quantity":1}]')$$, :'d1'),
  '22023', 'Unknown location', 'an unknown location is refused');
select throws_ok(format($$select receive_inventory(%L, '[]')$$, :'main'), '22023', 'Nothing to receive', 'no lines is refused');
select throws_ok(format($$select receive_inventory(%L, '{"item_id":"x"}')$$, :'main'), '22023', 'Nothing to receive', 'lines that are not a list are refused');
select is((select count(*)::int from inventory_transactions), 3, 'the refused calls recorded nothing');

-- as S: allowed, like the single receive
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select is(receive_inventory(:'main', format('[{"item_id":"%s","quantity":1}]', :'d2')::jsonb), 1, 'a supervisor may receive, as with the single receive');

-- S with Receive and adjust stock switched off (20261207012000 migration C): refused, many or one
reset role;
insert into person_permissions (user_id, perm, allowed) values ('00000000-0000-0000-0000-00000000000b', 'purchasing.receive', false);
set local role authenticated;
select throws_ok(format($$select receive_inventory(%L, '[{"item_id":"%s","quantity":1}]')$$, :'main', :'d2'),
  '42501', 'Office or supervisor access required for receive', 'without Receive and adjust stock a supervisor cannot receive many');
select throws_ok($$select record_inventory_transaction('receive', '00000000-0000-0000-0000-0000000000d2', 1, null, '00000000-0000-0000-0000-0000000000e1')$$,
  '42501', 'Office or supervisor access required for receive', 'nor one');

-- as T: refused with the single receive's words, and no cost through any new path
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000c","role":"authenticated"}';
select throws_ok($$select record_inventory_transaction('receive', '00000000-0000-0000-0000-0000000000d1', 1, null, '00000000-0000-0000-0000-0000000000e1')$$,
  '42501', 'Office or supervisor access required for receive', 'today a tech cannot receive one item');
select throws_ok(format($$select receive_inventory(%L, '[{"item_id":"%s","quantity":1}]')$$, :'main', :'d1'),
  '42501', 'Office or supervisor access required for receive', 'nor many, with the same refusal');
select is((select count(*)::int from items) + (select count(*)::int from item_vendor_prices), 0, 'a tech reads no catalogue cost or vendor part');
select is((select count(*)::int from inventory_stock where location_id = :'main'), 2, 'the tech still sees warehouse quantities (no cost columns on stock)');

select * from finish();
rollback;
