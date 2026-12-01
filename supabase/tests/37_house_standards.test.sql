begin;
create extension if not exists pgtap with schema extensions;
select plan(12);

-- Smart layer stage 1: house standards. Office and supervisors read and save the nine standards; a supervisor never
-- saves or sees in history labour markup or overhead (Review Focus 6), and a tech reaches none of it.

-- fixtures, as postgres: O = office, S = supervisor, T = tech
\set o '00000000-0000-0000-0000-00000000000a'
\set s '00000000-0000-0000-0000-00000000000d'
\set t '00000000-0000-0000-0000-00000000000b'
insert into auth.users (id, email) values (:'o', 'o@example.test'), (:'s', 's@example.test'), (:'t', 't@example.test');
insert into profiles (id, full_name, role) values (:'o', 'O', 'office'), (:'s', 'S', 'supervisor'), (:'t', 'T', 'tech');
-- seed.sql's values
update company_settings set default_cable_waste_bp = 1000, default_material_waste_bp = 0, default_material_markup_bp = 3000;

-- as S
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000d","role":"authenticated"}';
select results_eq($$select * from house_standards()$$,
  $$values (150, 150, 150, 150, 10, 1000, 0, 3000, 2000)$$, 'house_standards returns the nine standards');
select ok(pg_get_function_result('public.house_standards()'::regprocedure) !~ '(labour|overhead|rate)',
  'and no labour markup, overhead or class rate');
select save_house_standards('{"cable_ft_per_camera":175}');
reset role;
select is((select cable_ft_per_camera from company_settings), 175, 'a supervisor saves cable feet');
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000d","role":"authenticated"}';
select throws_ok($$select save_house_standards('{"default_labour_markup_bp":1}')$$, '22023',
  'not a house standard: default_labour_markup_bp', 'but not labour markup');
select results_eq($$select field, old_value, new_value, changed_by, changed_by_name from house_standard_changes$$,
  format($$values ('cable_ft_per_camera'::text, 150::numeric, 175::numeric, %L::uuid, 'S'::text)$$, :'s'),
  'history names the supervisor');
select is_empty($$select * from company_settings$$, 'company_settings still hidden from S');

-- as O: an office-only change
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
update company_settings set default_labour_markup_bp = 4000;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000d","role":"authenticated"}';
select is_empty($$select * from house_standard_changes where field = 'default_labour_markup_bp'$$,
  'a supervisor never sees an office-only change');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select is((select count(*)::int from house_standard_changes where field = 'default_labour_markup_bp' and office_only), 1,
  'the office sees it');

-- as T
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select is_empty($$select * from house_standards()$$, 'a tech reads no standards');
select throws_ok($$select save_house_standards('{"cable_ft_per_wap":1}')$$, '42501', 'office or supervisor only', 'nor saves');
select is_empty($$select * from house_standard_changes$$, 'a tech reads no house-standard history');
reset role;
select is((select count(*)::int from house_standard_changes), 2, 'with the rows above present');

select * from finish();
rollback;
