-- Item MSRP (20261206120000_item_msrp.sql): reference only, as private as the item's cost; no crew view or RPC carries it.
begin;
create extension if not exists pgtap with schema extensions;
select plan(9);

\set o '00000000-0000-0000-0000-00000000000a'
\set t '00000000-0000-0000-0000-00000000000b'
\set i1 '00000000-0000-0000-0000-0000000000e1'

insert into auth.users (id, email) values (:'o', 'o@example.test'), (:'t', 't@example.test');
insert into profiles (id, full_name, role) values (:'o', 'O', 'office'), (:'t', 'T', 'tech');
insert into items (id, name, unit_cost_cents) values (:'i1', 'Dome camera', 18950);

select has_column('public', 'items', 'msrp_cents', 'items has msrp_cents');
select col_type_is('public', 'items', 'msrp_cents', 'bigint', 'msrp_cents is whole cents');
select is((select msrp_cents from items where id = :'i1'), null::bigint, 'an item has no MSRP until one is set');
select throws_ok($$update items set msrp_cents = -1$$, '23514', null, 'a negative MSRP is refused');

-- as O: sets and reads it
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
update items set msrp_cents = 124000 where id = :'i1';
select is((select msrp_cents from items where id = :'i1'), 124000::bigint, 'the office sets and reads the MSRP');

-- as T: reads nothing and changes nothing
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select is_empty($$select msrp_cents from items$$, 'a tech cannot read msrp_cents');
update items set msrp_cents = 1;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select is((select msrp_cents from items where id = :'i1'), 124000::bigint, 'a tech update changed nothing');

reset role;
select is_empty($$select table_name::text from information_schema.columns
                  where table_schema = 'public' and column_name ~ 'msrp' and table_name <> 'items'$$,
                'no view or other table carries the MSRP');
select is_empty($$select proname::text from pg_proc where pronamespace = 'public'::regnamespace
                  and (prosrc ~* 'msrp' or 'msrp_cents' = any(coalesce(proargnames, '{}')))$$,
                'no public function (crew RPCs included) reads or returns the MSRP');

select * from finish();
rollback;
