begin;
create extension if not exists pgtap with schema extensions;
select plan(8);

-- An open phase takes its customer and site from its project: changing the project's site in the picker
-- must reach every open phase, or the proposal quotes one address and the jobs go to another.
insert into auth.users (id, email) values ('00000000-0000-0000-0000-00000000000a', 'o@example.test');
insert into profiles (id, full_name, role) values ('00000000-0000-0000-0000-00000000000a', 'O', 'office');
insert into customers (id, name) values
  ('00000000-0000-0000-0000-0000000000c1', 'Cust'),
  ('00000000-0000-0000-0000-0000000000c2', 'Other');
insert into properties (id, customer_id, street1) values
  ('00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-0000000000c1', '1 Old St'),
  ('00000000-0000-0000-0000-0000000000f2', '00000000-0000-0000-0000-0000000000c1', '2 New Ave'),
  ('00000000-0000-0000-0000-0000000000f3', '00000000-0000-0000-0000-0000000000c2', '3 Far Rd');

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select create_project('P', '00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000f1');
select id as "P" from estimates where title = 'P' \gset
select add_phase(:'P', 'A');
select add_phase(:'P', 'B');
select add_phase(:'P', 'C');
select id as p1 from estimates where title = 'A' \gset
select id as p2 from estimates where title = 'B' \gset
select id as p3 from estimates where title = 'C' \gset
update estimates set status = 'declined' where id = :'p3';

-- what the project page's picker does
update estimates set property_id = '00000000-0000-0000-0000-0000000000f2' where id = :'P';
select results_eq(format($$select property_id::text from estimates where id in (%L, %L) order by phase_no$$, :'p1', :'p2'),
                  $$values ('00000000-0000-0000-0000-0000000000f2'), ('00000000-0000-0000-0000-0000000000f2')$$,
                  'a new site on the project reaches its open phases');
select is((select property_id::text from estimates where id = :'p3'), '00000000-0000-0000-0000-0000000000f1',
          'a closed phase keeps the site it had');

update estimates set customer_id = '00000000-0000-0000-0000-0000000000c2', property_id = '00000000-0000-0000-0000-0000000000f3' where id = :'P';
select results_eq(format($$select customer_id::text, property_id::text from estimates where id in (%L, %L) order by phase_no$$, :'p1', :'p2'),
                  $$values ('00000000-0000-0000-0000-0000000000c2', '00000000-0000-0000-0000-0000000000f3'),
                           ('00000000-0000-0000-0000-0000000000c2', '00000000-0000-0000-0000-0000000000f3')$$,
                  'a new customer on the project reaches its open phases');

-- a phase cannot be moved away from its project on its own
select throws_ok(format($$update estimates set property_id = '00000000-0000-0000-0000-0000000000f1' where id = %L$$, :'p1'),
                 'P0001', 'a phase takes its customer and site from its project');
select throws_ok(format($$update estimates set customer_id = '00000000-0000-0000-0000-0000000000c1' where id = %L$$, :'p1'),
                 'P0001', 'a phase takes its customer and site from its project');
select lives_ok(format($$update estimates set title = 'A2' where id = %L$$, :'p1'), 'other edits to a phase still work');

-- the jobs go to the site the proposal quoted
select s.id as g1 from estimate_sections s join estimates e on e.current_version_id = s.version_id where e.id = :'p1' \gset
select s.id as g2 from estimate_sections s join estimates e on e.current_version_id = s.version_id where e.id = :'p2' \gset
select '{"estimate_id":"%s","alternate_ids":[],"value_cents":0,"materials":[],"baseline":[{"section_id":"%s","material_cost_cents":0,"labour_cost_cents":0,"labour_hours":0,"overhead_cents":0,"material_sell_cents":0,"labour_sell_cents":0,"sell_cents":0}]}' as ph \gset
select lives_ok(format($$select accept_project_to_jobs(%L, %L)$$, :'P',
  format('[%s,%s]', format(:'ph', :'p1', :'g1'), format(:'ph', :'p2', :'g2'))));
select results_eq($$select site_address from jobs order by job_number$$,
                  $$values ('3 Far Rd'), ('3 Far Rd')$$, 'every phase job goes to the project''s site');

select * from finish();
