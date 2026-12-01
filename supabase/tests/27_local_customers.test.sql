begin;
create extension if not exists pgtap with schema extensions;
select plan(17);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'o@example.test'),
  ('00000000-0000-0000-0000-00000000000b', 't@example.test');
insert into profiles (id, full_name, role) values
  ('00000000-0000-0000-0000-00000000000a', 'O', 'office'),
  ('00000000-0000-0000-0000-00000000000b', 'T', 'tech');

-- as O
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';

select lives_ok($$insert into customers (id, name) values ('00000000-0000-0000-0000-0000000000c1', 'Walk-in One')$$);
select lives_ok($$insert into customers (id, name) values ('00000000-0000-0000-0000-0000000000c2', 'Walk-in Two')$$,
  'a second customer added here is not refused');
select matches((select jobber_id from customers where id = '00000000-0000-0000-0000-0000000000c1'), '^local:[0-9a-f-]{36}$');
select lives_ok($$insert into properties (id, customer_id, street1)
  values ('00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000c1', '9 Side St')$$);
select lives_ok($$insert into properties (id, customer_id, street1)
  values ('00000000-0000-0000-0000-0000000000d2', '00000000-0000-0000-0000-0000000000c1', '10 Side St')$$);

-- Review Focus 7: a Jobber sync that has never heard of them
select lives_ok($$select * from apply_customer_sync('[{"jobber_id":"j1","name":"From Jobber","company_name":"","email":"","phone":"","is_archived":false}]',
  '[{"jobber_id":"jp1","customer_jobber_id":"j1","street1":"1 Main","street2":"","city":"","province":"","postal_code":"","country":""}]')$$);
select is((select count(*)::int from customers
  where id in ('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000c2') and not is_archived), 2,
  'a sync does not archive a customer added here');
select is((select count(*)::int from properties
  where id in ('00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000d2') and not is_archived), 2, 'nor its sites');
select is((select name from customers where id = '00000000-0000-0000-0000-0000000000c1'), 'Walk-in One', 'nor overwrite it');

-- the sync still archives what Jobber dropped: a second sync without j1
select lives_ok($$select * from apply_customer_sync('[{"jobber_id":"j2","name":"Other","company_name":"","email":"","phone":"","is_archived":false}]', '[]')$$);
select is((select is_archived from customers where jobber_id = 'j1'), true);
select is((select is_archived from properties where jobber_id = 'jp1'), true);

-- Review item 5: a blank jobber_id (the old default) is never written again; any there were became 'local:<id>'
select throws_ok($$insert into customers (name, jobber_id) values ('Blank', '')$$, '23514');
select throws_ok($$insert into properties (customer_id, street1, jobber_id) values ('00000000-0000-0000-0000-0000000000c1', '1 Blank St', '')$$, '23514');

-- as T
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select is_empty('select * from customers');
select is_empty('select * from properties');
select throws_ok($$insert into customers (name) values ('x')$$, '42501');

select * from finish();
rollback;
