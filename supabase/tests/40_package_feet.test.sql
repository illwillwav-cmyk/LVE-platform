begin;
create extension if not exists pgtap with schema extensions;
select plan(7);

-- Cable sold by the box or reel: items.package_feet is the feet in one, more than 0 or null. The crew reads it for
-- their job's items through job_package_feet, never the item itself (a tech reads no items).

-- fixtures, as postgres: O = office, T = tech on job J, T2 = tech on nothing
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'o@example.test'),
  ('00000000-0000-0000-0000-00000000000b', 't@example.test'),
  ('00000000-0000-0000-0000-00000000000c', 't2@example.test');
insert into profiles (id, full_name, role) values
  ('00000000-0000-0000-0000-00000000000a', 'O', 'office'),
  ('00000000-0000-0000-0000-00000000000b', 'T', 'tech'),
  ('00000000-0000-0000-0000-00000000000c', 'T2', 'tech');
insert into customers (id, name, company_name) values ('00000000-0000-0000-0000-0000000000c1', 'Cust', 'Cust Co');
\set cable '00000000-0000-0000-0000-0000000040e1'
\set other '00000000-0000-0000-0000-0000000040e2'
insert into items (id, name, measure, unit, unit_cost_cents) values
  (:'cable', 'Cat6 riser', 'length', 'ft', 9.749), (:'other', 'Cat6 plenum', 'length', 'ft', 20);

select throws_ok(format($$update items set package_feet = 0 where id = %L$$, :'cable'), '23514', null, '0 feet per box is refused');
select throws_ok(format($$update items set package_feet = -1 where id = %L$$, :'cable'), '23514', null, 'so is -1');
select lives_ok(format($$update items set package_feet = null where id = %L$$, :'cable'), 'null is sold by the foot');
update items set package_feet = 1000 where id in (:'cable', :'other');

-- as O: job J, T on its task, the cable on J's material list (not the other item)
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select create_estimate('P1', '00000000-0000-0000-0000-0000000000c1');
select e.id as e1, s.id as gen1 from estimates e
  join estimate_sections s on s.version_id = e.current_version_id where e.title = 'P1' \gset
select accept_estimate_to_job(:'e1', '{}', 1000, format('[{"section_id":"%s","material_cost_cents":0,"labour_cost_cents":0,"labour_hours":8,"overhead_cents":0,"material_sell_cents":0,"labour_sell_cents":0,"sell_cents":1000}]', :'gen1')::jsonb, '[]');
select id as j from jobs where estimate_id = :'e1' \gset
select id as t1 from tasks where job_id = :'j' \gset
insert into task_assignees (task_id, job_id, user_id) values (:'t1', :'j', '00000000-0000-0000-0000-00000000000b');
insert into job_materials (job_id, task_id, item_id, description, unit, quantity) values (:'j', :'t1', :'cable', 'Cat6 riser', 'ft', 2340);
select results_eq(format('select item_id, package_feet from job_package_feet(%L)', :'j'),
  format($$values (%L::uuid, 1000::numeric)$$, :'cable'), 'the office reads the job''s box sizes');

-- as T
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select is_empty(format('select * from items where id = %L', :'cable'), 'a tech reads no item');
select results_eq(format('select item_id, package_feet from job_package_feet(%L)', :'j'),
  format($$values (%L::uuid, 1000::numeric)$$, :'cable'), 'but reads the box size of their job''s cable');

-- as T2
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000c","role":"authenticated"}';
select is_empty(format('select * from job_package_feet(%L)', :'j'), 'a tech not on the job reads none');

select * from finish();
rollback;
