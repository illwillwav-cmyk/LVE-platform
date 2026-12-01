begin;
create extension if not exists pgtap with schema extensions;
select plan(10);

-- The job's scope of work (Review Focus 8): the proposal's scope text and nothing else of the proposal, copied once.
-- fixtures, as postgres: O = office; T = tech on job JA. EA's version has a proposal; EB's has none.
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'o@example.test'),
  ('00000000-0000-0000-0000-00000000000b', 't@example.test');
insert into profiles (id, full_name, role) values
  ('00000000-0000-0000-0000-00000000000a', 'O', 'office'),
  ('00000000-0000-0000-0000-00000000000b', 'T', 'tech');
insert into customers (id, name, company_name) values ('00000000-0000-0000-0000-0000000000c1', 'Cust', 'Cust Co');
select '00000000-0000-0000-0000-00000000000b' as t \gset

-- as O
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select create_estimate('EA', '00000000-0000-0000-0000-0000000000c1');
select create_estimate('EB', '00000000-0000-0000-0000-0000000000c1');
select e.id as ea, e.current_version_id as va, s.id as gena from estimates e
  join estimate_sections s on s.version_id = e.current_version_id where e.title = 'EA' \gset
select e.id as eb, s.id as genb from estimates e
  join estimate_sections s on s.version_id = e.current_version_id where e.title = 'EB' \gset
insert into proposals (version_id, scope, inclusions, exclusions, terms)
  values (:'va', 'Install 14 dome cameras on levels 1 and 2', 'INCL-7781', 'EXCL-7782', 'TERMS-7783');
select accept_estimate_to_job(:'ea', '{}', 1000,
  format('[{"section_id":"%s","material_cost_cents":0,"labour_cost_cents":0,"labour_hours":8,"overhead_cents":0,"material_sell_cents":0,"labour_sell_cents":0,"sell_cents":1000}]', :'gena')::jsonb,
  '[]'::jsonb);
select accept_estimate_to_job(:'eb', '{}', 1000,
  format('[{"section_id":"%s","material_cost_cents":0,"labour_cost_cents":0,"labour_hours":8,"overhead_cents":0,"material_sell_cents":0,"labour_sell_cents":0,"sell_cents":1000}]', :'genb')::jsonb,
  '[]'::jsonb);
select id as ja from jobs where estimate_id = :'ea' \gset
select id as jb from jobs where estimate_id = :'eb' \gset
select id as t1 from tasks where job_id = :'ja' \gset
insert into task_assignees (task_id, job_id, user_id) values (:'t1', :'ja', :'t');

select is((select data_type::text from information_schema.columns where table_schema = 'public' and table_name = 'jobs' and column_name = 'scope_of_work'),
          'text', 'the scope of work is text, never a number');
select is((select scope_of_work from jobs where id = :'ja'), 'Install 14 dome cameras on levels 1 and 2',
          'a job starts with the scope text of the proposal it was accepted on');
select is((select scope_of_work from jobs where id = :'jb'), '', 'no proposal, an empty scope of work');
select is_empty(format($$select 1 from jobs where id = %L and (to_jsonb(jobs)::text ~ '(INCL-7781|EXCL-7782|TERMS-7783)')$$, :'ja'),
                'only the scope text is copied: no inclusions, exclusions or terms reach the job');
select lives_ok(format($$update jobs set scope_of_work = 'Install 16 dome cameras on levels 1 to 3' where id = %L$$, :'ja'),
                'the office edits the job''s scope of work');
select is((select p.scope from proposals p join jobs j on j.baseline_version_id = p.version_id where j.id = :'ja'),
          'Install 14 dome cameras on levels 1 and 2', 'and the proposal is not touched');

-- as T (assigned on JA)
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select is((select scope_of_work from jobs), 'Install 16 dome cameras on levels 1 to 3', 'the tech reads the scope of work of their job');
update jobs set scope_of_work = 'edited by a tech'; -- zero rows (jobs_update is office-only); proved as O below
select is_empty('select * from proposals', 'and still reads no proposal');
select is_empty('select * from estimates', 'or estimate');

-- as O
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select is((select scope_of_work from jobs where id = :'ja'), 'Install 16 dome cameras on levels 1 to 3', 'a tech changed nothing');

select * from finish();
rollback;
