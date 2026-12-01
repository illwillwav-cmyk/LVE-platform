begin;
create extension if not exists pgtap with schema extensions;
select plan(23);

-- fixtures, as postgres
insert into auth.users (id, email) values ('00000000-0000-0000-0000-00000000000a', 'o@example.test');
insert into profiles (id, full_name, role) values ('00000000-0000-0000-0000-00000000000a', 'O', 'office');
insert into customers (id, name) values ('00000000-0000-0000-0000-0000000000c1', 'Cust');

-- the columns and their checks
select col_type_is('estimate_versions', 'material_waste_bp', 'integer');
select col_type_is('estimate_versions', 'labour_difficulty', 'numeric(4,2)');
select col_not_null('estimate_versions', 'labour_difficulty');
select col_type_is('estimate_lines', 'labour_difficulty', 'numeric(4,2)');
select col_is_null('estimate_lines', 'labour_difficulty');
select col_type_is('company_settings', 'default_material_waste_bp', 'integer');
select is((select default_material_waste_bp from company_settings), 0, 'company material waste starts at 0');
select throws_ok($$update company_settings set default_material_waste_bp = -1$$, '23514');
select throws_ok($$update company_settings set default_material_waste_bp = 10001$$, '23514');
update company_settings set default_cable_waste_bp = 1000, default_material_waste_bp = 300;

-- as O
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select create_estimate('First', '00000000-0000-0000-0000-0000000000c1');
select id as e1, current_version_id as v1 from estimates where title = 'First' \gset
select id as s1 from estimate_sections where version_id = :'v1' \gset
select results_eq(format($$select cable_waste_bp, material_waste_bp, labour_difficulty from estimate_versions where id = %L$$, :'v1'),
                  $$values (1000, 300, 1::numeric)$$, 'a new estimate takes the company material waste; difficulty starts at 1');

select throws_ok(format($$update estimate_versions set material_waste_bp = -1 where id = %L$$, :'v1'), '23514');
select throws_ok(format($$update estimate_versions set material_waste_bp = 10001 where id = %L$$, :'v1'), '23514');
select throws_ok(format($$update estimate_versions set labour_difficulty = 0 where id = %L$$, :'v1'), '23514');
select throws_ok(format($$update estimate_versions set labour_difficulty = 5.01 where id = %L$$, :'v1'), '23514');
insert into estimate_lines (id, version_id, section_id, sort_order, waste_bp, labour_difficulty)
  values ('00000000-0000-0000-0000-000000000101', :'v1', :'s1', 1, 250, 1.5);
select throws_ok($$update estimate_lines set labour_difficulty = 0 where id = '00000000-0000-0000-0000-000000000101'$$, '23514');
select throws_ok($$update estimate_lines set labour_difficulty = 5.01 where id = '00000000-0000-0000-0000-000000000101'$$, '23514');

update estimate_versions set material_waste_bp = 500, labour_difficulty = 1.25 where id = :'v1';

-- a template copy keeps both, on the version and on the line
select create_estimate('Tpl', null, null, :'e1', true);
select results_eq($$select v.material_waste_bp, v.labour_difficulty, l.waste_bp, l.labour_difficulty
                    from estimates e join estimate_versions v on v.id = e.current_version_id
                    join estimate_lines l on l.version_id = v.id where e.title = 'Tpl'$$,
                  $$values (500, 1.25::numeric, 250, 1.5::numeric)$$, 'save-as-template keeps waste and difficulty');
-- and so does a new estimate started from that template
select create_estimate('From tpl', '00000000-0000-0000-0000-0000000000c1', null, (select id from estimates where title = 'Tpl'));
select results_eq($$select v.material_waste_bp, v.labour_difficulty, l.waste_bp, l.labour_difficulty
                    from estimates e join estimate_versions v on v.id = e.current_version_id
                    join estimate_lines l on l.version_id = v.id where e.title = 'From tpl'$$,
                  $$values (500, 1.25::numeric, 250, 1.5::numeric)$$, 'new-from-template keeps waste and difficulty');

-- a locked version rejects changes to them (silently: zero rows, as for every other column)
update estimate_versions set locked_at = now() where id = :'v1';
update estimate_versions set material_waste_bp = 0, labour_difficulty = 3 where id = :'v1';
select results_eq(format($$select material_waste_bp, labour_difficulty from estimate_versions where id = %L$$, :'v1'),
                  $$values (500, 1.25::numeric)$$, 'a locked version keeps its material waste and difficulty');
update estimate_lines set labour_difficulty = 3, waste_bp = 0 where version_id = :'v1';
select results_eq(format($$select waste_bp, labour_difficulty from estimate_lines where version_id = %L$$, :'v1'),
                  $$values (250, 1.5::numeric)$$, 'a locked line keeps its waste and difficulty');
select throws_ok(format($$insert into estimate_lines (version_id, section_id, sort_order, labour_difficulty) values (%L, %L, 9, 2)$$,
                        :'v1', :'s1'), '42501');

-- a revision keeps both, and is editable again
select revise_estimate(:'e1');
select current_version_id as v2 from estimates where id = :'e1' \gset
select results_eq(format($$select v.material_waste_bp, v.labour_difficulty, l.waste_bp, l.labour_difficulty
                           from estimate_versions v join estimate_lines l on l.version_id = v.id where v.id = %L$$, :'v2'),
                  $$values (500, 1.25::numeric, 250, 1.5::numeric)$$, 'a revision keeps waste and difficulty');
update estimate_versions set labour_difficulty = 2 where id = :'v2';
select is((select labour_difficulty from estimate_versions where id = :'v2'), 2::numeric, 'the revision''s difficulty can be changed');

select * from finish();
rollback;
