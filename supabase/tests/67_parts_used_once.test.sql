begin;
create extension if not exists pgtap with schema extensions;
select plan(6);

-- 20261201100000_parts_used_once.sql: a resend of the same submission (double tap, or a retry after a lost reply)
-- takes stock once. O = office; one item in Main warehouse.
insert into auth.users (id, email) values ('00000000-0000-0000-0000-00000000000a', 'o@example.test');
insert into profiles (id, full_name, role) values ('00000000-0000-0000-0000-00000000000a', 'O', 'office');
insert into items (id, name) values ('00000000-0000-0000-0000-0000000000d1', 'Dome camera');
insert into inventory_locations (id, name, location_type) values ('00000000-0000-0000-0000-0000000000e1', 'Main warehouse', 'warehouse');
select '00000000-0000-0000-0000-0000000000d1' as item, '00000000-0000-0000-0000-0000000000e1' as main,
       '00000000-0000-0000-0000-0000000000a9' as req \gset

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select record_inventory_transaction('receive', :'item', 10, null, :'main');

select has_column('public', 'inventory_transactions', 'request_id', 'a movement keeps the submission it came from');
select (record_inventory_transaction('consume', :'item', 2, :'main', p_request_id => :'req')).id as first \gset
select (record_inventory_transaction('consume', :'item', 2, :'main', p_request_id => :'req')).id as again \gset
select is(:'again'::uuid, :'first'::uuid, 'the resend gives back the first movement');
select is((select quantity from inventory_stock where location_id = :'main' and item_id = :'item'), 8::numeric, 'and takes the stock once');
select is((select count(*)::int from inventory_transactions where transaction_type = 'consume'), 1, 'one movement recorded');

select record_inventory_transaction('consume', :'item', 1, :'main');
select record_inventory_transaction('consume', :'item', 1, :'main');
select is((select quantity from inventory_stock where location_id = :'main' and item_id = :'item'), 6::numeric,
  'with no submission key (the Stock tab) every call still counts');
select is((select count(*)::int from inventory_transactions where transaction_type = 'consume'), 3, 'three movements in all');

select * from finish();
rollback;
