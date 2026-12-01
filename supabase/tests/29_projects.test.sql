begin;
create extension if not exists pgtap with schema extensions;
select plan(31);

-- fixtures, as postgres: O = office, T = tech. Generated ids are captured with \gset.
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'o@example.test'),
  ('00000000-0000-0000-0000-00000000000b', 't@example.test');
insert into profiles (id, full_name, role) values
  ('00000000-0000-0000-0000-00000000000a', 'O', 'office'),
  ('00000000-0000-0000-0000-00000000000b', 'T', 'tech');
insert into customers (id, name) values ('00000000-0000-0000-0000-0000000000c1', 'Cust');
insert into properties (id, customer_id, street1)
  values ('00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-0000000000c1', '1 Main St');
insert into items (id, name) values ('00000000-0000-0000-0000-0000000000e1', 'Dome camera');

-- as O
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select create_estimate('TPL', null, null, null, true);
insert into estimate_lines (version_id, section_id, sort_order, item_id, description)
  select e.current_version_id, s.id, 1, '00000000-0000-0000-0000-0000000000e1', 'Dome camera'
  from estimates e join estimate_sections s on s.version_id = e.current_version_id where e.title = 'TPL';
select create_estimate('S1', '00000000-0000-0000-0000-0000000000c1');
select create_estimate('S2', '00000000-0000-0000-0000-0000000000c1');
update estimates set status = 'sent' where title = 'S2';
select id as tpl from estimates where title = 'TPL' \gset
select id as s1 from estimates where title = 'S1' \gset
select id as s2 from estimates where title = 'S2' \gset

-- shape (Review Focus 5)
select lives_ok($$select create_project('Campus', '00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000f1')$$);
select id as p, current_version_id as pv from estimates where title = 'Campus' \gset
select results_eq(format($$select is_project, value_cents, status::text, estimate_number is not null, parent_estimate_id is null
                           from estimates where id = %L$$, :'p'),
                  $$values (true, 0::bigint, 'draft', true, true)$$);
select is((select count(*)::int from estimate_versions where estimate_id = :'p'), 1);
select is((select count(*)::int from estimate_sections s join estimate_versions v on v.id = s.version_id where v.estimate_id = :'p'), 0,
          'a project has no section');
select throws_ok(format($$insert into estimate_sections (version_id, name, sort_order) values (%L, 'X', 1)$$, :'pv'),
                 'P0001', 'a project estimate has no lines of its own');
select throws_ok(format($$update estimates set value_cents = 5 where id = %L$$, :'p'), '23514');
select throws_ok(format($$update estimates set status = 'declined' where id = %L$$, :'p'), '23514');
select throws_ok(format($$select accept_estimate(%L, '{}', 0)$$, :'p'), '23514', null, 'a project is never Accepted itself');
select throws_ok(format($$update estimates set is_project = false where id = %L$$, :'p'), 'P0001', 'project and phase links cannot change');

-- phases
select lives_ok(format($$select add_phase(%L, 'Building A')$$, :'p'));
select lives_ok(format($$select add_phase(%L, 'Building B', %L)$$, :'p', :'tpl'));
select id as ph1 from estimates where title = 'Building A' \gset
select id as ph2 from estimates where title = 'Building B' \gset
select results_eq(format($$select title, phase_no, customer_id, property_id, status::text, is_project
                           from estimates where parent_estimate_id = %L order by phase_no$$, :'p'),
                  $$values ('Building A', 1, '00000000-0000-0000-0000-0000000000c1'::uuid, '00000000-0000-0000-0000-0000000000f1'::uuid, 'draft', false),
                           ('Building B', 2, '00000000-0000-0000-0000-0000000000c1'::uuid, '00000000-0000-0000-0000-0000000000f1'::uuid, 'draft', false)$$);
select isnt((select estimate_number from estimates where id = :'ph1'), (select estimate_number from estimates where id = :'p'),
            'a phase has its own estimate number');
select is((select count(*)::int from estimate_lines l join estimate_versions v on v.id = l.version_id where v.estimate_id = :'ph2'), 1,
          'a phase can start from a template');
select is((select count(*)::int from estimate_sections s join estimate_versions v on v.id = s.version_id where v.estimate_id = :'ph1'), 1,
          'a blank phase gets its General section');
select throws_ok(format($$select add_phase(%L, 'x')$$, :'s1'), 'P0001', 'project not found');
select throws_ok(format($$select add_phase(%L, 'x')$$, :'ph1'), 'P0001', 'project not found', 'a phase cannot have phases');
select throws_ok(format($$update estimates set phase_no = 9 where id = %L$$, :'ph1'), 'P0001', 'project and phase links cannot change');
select throws_ok(format($$update estimates set parent_estimate_id = null, phase_no = null where id = %L$$, :'ph1'),
                 'P0001', 'project and phase links cannot change');
select throws_ok(format($$update estimates set parent_estimate_id = %L, phase_no = 1 where id = %L$$, :'s1', :'s2'),
                 'P0001', 'parent is not a project');
select throws_ok(format($$update estimates set parent_estimate_id = %L, phase_no = 3 where id = %L$$, :'p', :'s2'),
                 'P0001', 'only a draft estimate with no job can become a phase');   -- S2 is Sent
select throws_ok(format($$update estimates set parent_estimate_id = %L, phase_no = 7 where id = %L$$, :'p', :'s1'),
                 'P0001', 'phase numbers run in order', 'no gaps: there is never a J-1001-7 without phases 3 to 6');

-- numbers are never reused
delete from estimates where id = :'ph2';   -- zero rows: only templates can be deleted
select is((select count(*)::int from estimates where id = :'ph2'), 1, 'a phase cannot be deleted');
select lives_ok(format($$update estimates set status = 'declined' where id = %L$$, :'ph2'));
select lives_ok(format($$select add_phase(%L, 'Building C')$$, :'p'));
select is((select phase_no from estimates where title = 'Building C'), 3, 'a declined phase keeps its number; the next phase is 3');

-- as T
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select throws_ok($$select create_project('x', '00000000-0000-0000-0000-0000000000c1')$$, '42501');
select throws_ok(format($$select add_phase(%L, 'x')$$, :'p'), '42501');
select is_empty('select * from estimates');

-- as anon
set local role anon;
select throws_ok($$select create_project('x', '00000000-0000-0000-0000-0000000000c1')$$, '42501');

-- schema
reset role;
select fk_ok('public', 'estimates', 'parent_estimate_id', 'public', 'estimates', 'id');

select * from finish();
rollback;
