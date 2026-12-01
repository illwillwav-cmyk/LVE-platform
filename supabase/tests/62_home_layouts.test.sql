begin;
create extension if not exists pgtap with schema extensions;
select plan(15);

-- 20261201020000_home_layouts.sql. A and B = office, T = tech. Each person reads and writes only their own layout.
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'a@example.test'),
  ('00000000-0000-0000-0000-00000000000e', 'b@example.test'),
  ('00000000-0000-0000-0000-00000000000b', 't@example.test');
insert into profiles (id, full_name, role) values
  ('00000000-0000-0000-0000-00000000000a', 'A', 'office'),
  ('00000000-0000-0000-0000-00000000000e', 'B', 'office'),
  ('00000000-0000-0000-0000-00000000000b', 'T', 'tech');

select is_empty($$select privilege_type from information_schema.role_table_grants
                  where table_schema = 'public' and table_name = 'home_layouts' and grantee = 'anon'$$, 'anon has no privilege on home_layouts');

-- as A: save a layout (user_id defaults to the caller), then save again (the upsert)
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select lives_ok($$insert into home_layouts (widgets) values ('{schedule:f,labor:f,todo:l}')$$, 'A saves a layout');
select lives_ok($$insert into home_layouts (user_id, widgets) values ('00000000-0000-0000-0000-00000000000a', '{schedule:f,todo:l}')
                  on conflict (user_id) do update set widgets = excluded.widgets, updated_at = now()$$, 'A saves again over it');
select results_eq('select user_id, widgets from home_layouts',
  $$values ('00000000-0000-0000-0000-00000000000a'::uuid, '{schedule:f,todo:l}'::text[])$$, 'A reads their own layout');

-- as B: sees none of A's, and cannot write A's
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000e","role":"authenticated"}';
select is((select count(*)::int from home_layouts), 0, 'B, also office, reads no other person''s layout');
select throws_ok($$insert into home_layouts (user_id, widgets) values ('00000000-0000-0000-0000-00000000000b', '{todo:s}')$$,
  '42501', null, 'B cannot save a layout for someone else');
select throws_ok($$insert into home_layouts (user_id, widgets) values ('00000000-0000-0000-0000-00000000000a', '{todo:s}')
                   on conflict (user_id) do update set widgets = excluded.widgets$$,
  '42501', null, 'nor overwrite A''s through an upsert');
update home_layouts set widgets = '{money:s}' where user_id = '00000000-0000-0000-0000-00000000000a';
delete from home_layouts where user_id = '00000000-0000-0000-0000-00000000000a';
select lives_ok($$insert into home_layouts (widgets) values ('{money:m}')$$, 'B saves their own');
select is((select count(*)::int from home_layouts), 1, 'and reads only that one');
select throws_ok($$update home_layouts set widgets = array_fill('todo:s'::text, array[31])$$,
  '23514', null, 'a layout of more than 30 entries is refused');
select throws_ok($$update home_layouts set widgets = '{"todo:s,<script>"}'$$,
  '23514', null, 'an entry that is not "<id>:<size>" is refused');

-- as T: a tech reads nothing of the office's layouts
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select is((select count(*)::int from home_layouts), 0, 'a tech reads no office layout');

-- as postgres: B's update and delete of A's row changed nothing
reset role;
select results_eq($$select widgets from home_layouts where user_id = '00000000-0000-0000-0000-00000000000a'$$,
  $$values ('{schedule:f,todo:l}'::text[])$$, 'B''s update and delete left A''s layout as it was');
select is((select count(*)::int from home_layouts), 2, 'two layouts, one each');
delete from profiles where id = '00000000-0000-0000-0000-00000000000e';
select is((select count(*)::int from home_layouts where user_id = '00000000-0000-0000-0000-00000000000e'), 0,
  'a deleted person''s layout goes with them');

select * from finish();
rollback;
