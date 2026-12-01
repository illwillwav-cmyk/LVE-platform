begin;
create extension if not exists pgtap with schema extensions;
select plan(10);

-- fixtures, as postgres
insert into auth.users (id, email) values ('00000000-0000-0000-0000-00000000000a', 'o@example.test');
insert into profiles (id, full_name, role) values ('00000000-0000-0000-0000-00000000000a', 'O', 'office');
insert into customers (id, name) values ('00000000-0000-0000-0000-0000000000c1', 'Cust');

-- as O
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select create_estimate('First', '00000000-0000-0000-0000-0000000000c1');
select current_version_id as v1 from estimates where title = 'First' \gset
select id as s1 from estimate_sections where version_id = :'v1' \gset
insert into estimate_lines (id, version_id, section_id, sort_order)
  values ('00000000-0000-0000-0000-000000000101', :'v1', :'s1', 1);

select throws_ok($$update estimate_lines set waste_bp = -1 where id = '00000000-0000-0000-0000-000000000101'$$, '23514');
select throws_ok($$update estimate_lines set waste_bp = 10001 where id = '00000000-0000-0000-0000-000000000101'$$, '23514');
select throws_ok(format($$insert into estimate_lines (version_id, section_id, sort_order, waste_bp) values (%L, %L, 2, 10001)$$,
                        :'v1', :'s1'), '23514');
select lives_ok($$update estimate_lines set waste_bp = 0 where id = '00000000-0000-0000-0000-000000000101'$$, 'a line takes a waste of 0%');
select lives_ok($$update estimate_lines set waste_bp = 10000 where id = '00000000-0000-0000-0000-000000000101'$$, 'a line takes a waste of 100%');
update estimate_lines set waste_bp = null where id = '00000000-0000-0000-0000-000000000101';
select is((select waste_bp from estimate_lines where id = '00000000-0000-0000-0000-000000000101'), null,
          'a line''s waste can be cleared back to the version''s');

-- A line saved before the bound existed (the column took any value) must not stop the migration, so the bound is not valid.
reset role;
select is((select convalidated from pg_constraint where conname = 'estimate_lines_waste_bp_check'), false,
          'the waste bound does not check lines saved before it');
-- The same thing acted out: an old line outside the range, then the bound added the way the migration adds it.
alter table estimate_lines drop constraint estimate_lines_waste_bp_check;
update estimate_lines set waste_bp = 15000 where id = '00000000-0000-0000-0000-000000000101';
alter table estimate_lines
  add constraint estimate_lines_waste_bp_check check (waste_bp is null or waste_bp between 0 and 10000) not valid;
select is((select waste_bp from estimate_lines where id = '00000000-0000-0000-0000-000000000101'), 15000,
          'the bound is added over a line already outside it, and that line keeps its waste');
select throws_ok($$update estimate_lines set waste_bp = 10001 where id = '00000000-0000-0000-0000-000000000101'$$, '23514');
select lives_ok($$update estimate_lines set waste_bp = 10000 where id = '00000000-0000-0000-0000-000000000101'$$,
                'a line outside the bound can be brought back inside it');

select * from finish();
rollback;
