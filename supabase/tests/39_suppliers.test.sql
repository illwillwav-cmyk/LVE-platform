begin;
create extension if not exists pgtap with schema extensions;
select plan(20);

-- Vendors (the database says suppliers): office only. Names are trimmed and unique ignoring case; deleting one
-- leaves its items with no vendor. A supervisor reads items' supplier_id but never a vendor name (Review Focus 1, 2).

-- fixtures, as postgres: O = office, S = supervisor, T = tech
\set o '00000000-0000-0000-0000-00000000000a'
\set s '00000000-0000-0000-0000-00000000000d'
\set t '00000000-0000-0000-0000-00000000000b'
\set i1 '00000000-0000-0000-0000-0000000039e1'
insert into auth.users (id, email) values (:'o', 'o@example.test'), (:'s', 's@example.test'), (:'t', 't@example.test');
insert into profiles (id, full_name, role) values (:'o', 'O', 'office'), (:'s', 'S', 'supervisor'), (:'t', 'T', 'tech');
insert into items (id, name, unit_cost_cents) values (:'i1', 'Dome camera', 18950);

-- as O
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select lives_ok($$insert into suppliers (name) values ('ADI')$$, 'the office adds ADI');
select throws_ok($$insert into suppliers (name) values (' adi ')$$, '23505', null, '" adi " is the same vendor as ADI');
select throws_ok($$insert into suppliers (name) values ('   ')$$, '23514', null, 'a blank name is refused');
select lives_ok($$insert into suppliers (name) values ('Anixter')$$, 'the office adds Anixter');
select id as adi from suppliers where name = 'ADI' \gset
select id as anx from suppliers where name = 'Anixter' \gset
update items set supplier_id = :'adi' where id = :'i1';
select is((select supplier_id from items where id = :'i1'), :'adi'::uuid, 'an item takes a vendor');
update suppliers set name = 'ADI Global' where id = :'adi';
select is((select name from suppliers where id = :'adi'), 'ADI Global', 'the office renames a vendor');

-- as S
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000d","role":"authenticated"}';
select is((select count(*)::int from suppliers), 0, 'a supervisor reads no vendor');
select throws_ok($$insert into suppliers (name) values ('Graybar')$$, '42501', null, 'and adds none');
select is_empty(format($$update suppliers set name = 'X' where id = %L returning id$$, :'adi'), 'and renames none');
select is_empty(format($$delete from suppliers where id = %L returning id$$, :'anx'), 'and deletes none');
select is((select supplier_id from items where id = :'i1'), :'adi'::uuid, 'a supervisor reads an item''s supplier_id');
-- what items?select=*,suppliers(*) does: a left join under the supervisor's RLS
select is((select s.name from items i left join suppliers s on s.id = i.supplier_id where i.id = :'i1'), null,
  'but a join to suppliers gives no vendor name');

-- as T
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select is((select count(*)::int from suppliers), 0, 'a tech reads no vendor');
select throws_ok($$insert into suppliers (name) values ('Graybar')$$, '42501', null, 'and adds none');

-- as anon
set local role anon;
set local request.jwt.claims = '{"role":"anon"}';
select throws_ok('select * from suppliers', '42501', null, 'anon has no access');

-- as O: deleting a vendor leaves its items with no vendor
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select lives_ok(format($$delete from suppliers where id = %L$$, :'adi'), 'the office deletes a vendor');
reset role;
select is((select count(*)::int from suppliers where id = :'adi'), 0, 'the office deleted ADI Global');
select is((select supplier_id from items where id = :'i1'), null, 'and the item now has no vendor');
select is((select count(*)::int from items where id = :'i1'), 1, 'the item itself stays');
select is((select count(*)::int from suppliers where id = :'anx'), 1, 'Anixter is untouched');

select * from finish();
rollback;
