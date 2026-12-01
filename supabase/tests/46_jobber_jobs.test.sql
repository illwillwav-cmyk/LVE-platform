begin;
create extension if not exists pgtap with schema extensions;
select plan(46);

-- Jobber jobs and notes stored in LVE, and Jobber's job numbers kept apart from LVE's.
-- O = office; T on job J1 at P1; T2 on job J2 at P2. Both sites are customer C1's.
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'o@example.test'),
  ('00000000-0000-0000-0000-00000000000b', 't@example.test'),
  ('00000000-0000-0000-0000-00000000000c', 't2@example.test');
insert into profiles (id, full_name, role) values
  ('00000000-0000-0000-0000-00000000000a', 'O', 'office'),
  ('00000000-0000-0000-0000-00000000000b', 'T', 'tech'),
  ('00000000-0000-0000-0000-00000000000c', 'T2', 'tech');
insert into customers (id, jobber_id, name) values ('00000000-0000-0000-0000-0000000000c1', 'c1', 'Cust');
insert into properties (id, jobber_id, customer_id, street1) values
  ('00000000-0000-0000-0000-0000000000f1', 'p1', '00000000-0000-0000-0000-0000000000c1', '1 Main St'),
  ('00000000-0000-0000-0000-0000000000f2', 'p2', '00000000-0000-0000-0000-0000000000c1', '2 Side St');
select '00000000-0000-0000-0000-00000000000a' as o, '00000000-0000-0000-0000-00000000000b' as t,
       '00000000-0000-0000-0000-00000000000c' as t2, '00000000-0000-0000-0000-0000000000c1' as c1,
       '00000000-0000-0000-0000-0000000000f1' as p1, '00000000-0000-0000-0000-0000000000f2' as p2 \gset
-- one page: 2297 at P1, 2298 at P2, 2299 with no site, and job 9 whose client LVE does not know
select $$[
  {"jobber_id":"jj-2297","job_number":2297,"client_jobber_id":"c1","property_jobber_id":"p1","title":"Cameras","status":"active",
   "start_at":"2026-01-02T15:00:00Z","end_at":null,"completed_at":null,"total_cents":50000,"instructions":"Use the side door",
   "jobber_url":"https://secure.getjobber.com/work_orders/1","jobber_updated_at":"2026-02-01T00:00:00Z"},
  {"jobber_id":"jj-2298","job_number":2298,"client_jobber_id":"c1","property_jobber_id":"p2","title":"Wi-Fi","status":"late",
   "start_at":null,"end_at":null,"completed_at":null,"total_cents":0,"instructions":"",
   "jobber_url":"https://secure.getjobber.com/work_orders/2","jobber_updated_at":"2026-02-01T00:00:00Z"},
  {"jobber_id":"jj-2299","job_number":2299,"client_jobber_id":"c1","property_jobber_id":null,"title":"Phones","status":"archived",
   "start_at":null,"end_at":null,"completed_at":"2026-03-01T00:00:00Z","total_cents":1200,"instructions":"",
   "jobber_url":"https://secure.getjobber.com/work_orders/3","jobber_updated_at":"2026-02-01T00:00:00Z"},
  {"jobber_id":"jj-9","job_number":9,"client_jobber_id":"nobody","property_jobber_id":null,"title":"Lost","status":"active",
   "start_at":null,"end_at":null,"completed_at":null,"total_cents":0,"instructions":"",
   "jobber_url":"","jobber_updated_at":"2026-02-01T00:00:00Z"}]$$ as pjobs,
$$[
  {"jobber_id":"instructions:jj-2297","kind":"instructions","job_jobber_id":"jj-2297","client_jobber_id":null,"body":"Use the side door",
   "author_name":"","created_at":"2026-01-01T00:00:00Z","jobber_url":"https://secure.getjobber.com/work_orders/1"},
  {"jobber_id":"n-a","kind":"job","job_jobber_id":"jj-2297","client_jobber_id":null,"body":"Ladder in van 2",
   "author_name":"Sam","created_at":"2026-01-03T00:00:00Z","jobber_url":"https://secure.getjobber.com/work_orders/1"},
  {"jobber_id":"n-b","kind":"visit","job_jobber_id":"jj-2298","client_jobber_id":null,"body":"AP on 3rd floor",
   "author_name":"Sam","created_at":"2026-01-04T00:00:00Z","jobber_url":"https://secure.getjobber.com/work_orders/2"},
  {"jobber_id":"n-c","kind":"job","job_jobber_id":"jj-2299","client_jobber_id":null,"body":"No site on this one",
   "author_name":"Sam","created_at":"2026-01-05T00:00:00Z","jobber_url":"https://secure.getjobber.com/work_orders/3"},
  {"jobber_id":"n-cust","kind":"customer","job_jobber_id":null,"client_jobber_id":"c1","body":"Pays net 30, call Pat first",
   "author_name":"Pat","created_at":"2026-01-06T00:00:00Z","jobber_url":""},
  {"jobber_id":"n-lost","kind":"job","job_jobber_id":"jj-9","client_jobber_id":null,"body":"skipped with its job",
   "author_name":"","created_at":"2026-01-06T00:00:00Z","jobber_url":""},
  {"jobber_id":"n-lost-cust","kind":"customer","job_jobber_id":null,"client_jobber_id":"nobody","body":"skipped, client unknown",
   "author_name":"","created_at":"2026-01-06T00:00:00Z","jobber_url":""}]$$ as pnotes \gset

-- as O: J1 at P1 (T), J2 at P2 (T2), and S3 with no site, left unaccepted
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select create_estimate('S1', :'c1', :'p1');
select create_estimate('S2', :'c1', :'p2');
select create_estimate('S3', :'c1');
select accept_estimate_to_job(e.id, '{}', 1000, format('[{"section_id":"%s","material_cost_cents":0,"labour_cost_cents":0,"labour_hours":8,"overhead_cents":0,"material_sell_cents":0,"labour_sell_cents":0,"sell_cents":1000}]', s.id)::jsonb, '[]')
  from estimates e join estimate_sections s on s.version_id = e.current_version_id where e.title in ('S1', 'S2');
select j.id as j1, t.id as task1 from jobs j join tasks t on t.job_id = j.id join estimates e on e.id = j.estimate_id where e.title = 'S1' \gset
select j.id as j2, t.id as task2 from jobs j join tasks t on t.job_id = j.id join estimates e on e.id = j.estimate_id where e.title = 'S2' \gset
insert into task_assignees (task_id, job_id, user_id) values (:'task1', :'j1', :'t'), (:'task2', :'j2', :'t2');

-- the import
select is((select imported from import_jobber_jobs(:'pjobs'::jsonb, :'pnotes'::jsonb)), 3, 'three jobs imported; the one with an unknown client is skipped');
select array_agg(id order by jobber_id) as note_ids from jobber_notes \gset
select is((select imported from import_jobber_jobs(:'pjobs'::jsonb, :'pnotes'::jsonb)), 3, 'a second run reports the same count');
select is((select count(*)::int from jobber_jobs), 3, 'and stores no duplicate job');
select is((select array_agg(id order by jobber_id) from jobber_notes)::text, :'note_ids', 'and keeps the same five notes, same ids');
select is((select count(*)::int from jobber_notes), 5, 'five notes: the two belonging to unknown clients are skipped');
select is((select property_id from jobber_jobs where jobber_id = 'jj-2297'), :'p1'::uuid, 'a job lands on its site');
select is((select customer_id from jobber_jobs where jobber_id = 'jj-2297'), :'c1'::uuid, 'and under its customer');
select ok((select property_id is null and customer_id = :'c1'::uuid from jobber_jobs where jobber_id = 'jj-2299'),
          'a job with no site is kept, with no site');
select results_eq($$select kind, property_id, job_number from jobber_notes where jobber_id in ('instructions:jj-2297', 'n-b', 'n-cust') order by jobber_id$$,
  format($$values ('instructions', %L::uuid, 2297), ('visit', %L::uuid, 2298), ('customer', null::uuid, null::int)$$, :'p1', :'p2'),
  'notes take their job''s site and number; a customer note has neither');

-- an update is taken only when Jobber says the job changed
select import_jobber_jobs(jsonb_build_array(jsonb_set(:'pjobs'::jsonb -> 0, '{title}', '"Stale"')), '[]');
select is((select title from jobber_jobs where jobber_id = 'jj-2297'), 'Cameras', 'same updated time: the stored job is kept');
select import_jobber_jobs(jsonb_build_array(jsonb_set(jsonb_set(:'pjobs'::jsonb -> 0, '{title}', '"Cameras v2"'),
                                                      '{jobber_updated_at}', '"2026-02-02T00:00:00Z"')), '[]');
select is((select title from jobber_jobs where jobber_id = 'jj-2297'), 'Cameras v2', 'newer updated time: the job is updated');

-- numbers
select is(next_job_number(), 2300, 'the next number follows the highest Jobber job');
select throws_ok(format($$select accept_estimate_to_job(e.id, '{}', 1000, format('[{"section_id":"%%s","material_cost_cents":0,"labour_cost_cents":0,"labour_hours":8,"overhead_cents":0,"material_sell_cents":0,"labour_sell_cents":0,"sell_cents":1000}]', s.id)::jsonb, '[]', 2298)
  from estimates e join estimate_sections s on s.version_id = e.current_version_id where e.title = 'S3'$$),
  'job number belongs to Jobber job #2298', 'a new number held by an unlinked Jobber job is refused');
select throws_ok($$insert into jobs (job_number, estimate_id, baseline_version_id, customer_id, jobber_job_id)
  select 2297, id, current_version_id, customer_id, 'jj-2298' from estimates where title = 'S3'$$,
  'job number does not match Jobber job #2298', 'linking with another number is refused');
select throws_ok($$insert into jobs (job_number, estimate_id, baseline_version_id, customer_id, jobber_job_id)
  select 5555, id, current_version_id, customer_id, 'jj-nope' from estimates where title = 'S3'$$,
  'no such Jobber job', 'linking to an unknown Jobber job is refused');
select lives_ok($$insert into jobs (job_number, estimate_id, baseline_version_id, customer_id, jobber_job_id)
  select 2298, id, current_version_id, customer_id, 'jj-2298' from estimates where title = 'S3'$$,
  'linking to Jobber job 2298 with number 2298 works');
select throws_ok(format($$update jobs set jobber_job_id = 'jj-2297' where id = %L$$, :'j1'),
  'job number and baseline cannot change', 'a job cannot be linked after it is made');
select throws_ok($$update jobs set jobber_job_id = null where jobber_job_id = 'jj-2298'$$,
  'job number and baseline cannot change', 'nor unlinked');
select is(private.jobber_number_free(2400, null), true, 'a number no one holds is free');
select is(private.jobber_number_free(2299, null), false, 'a number an unlinked Jobber job holds is not');
select is(private.jobber_number_free(1001, null), true, 'a number an LVE job already uses stays usable (phases, projects)');

-- as T: notes at their site, the customer's notes, nothing from jobber_jobs, no writes
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select results_eq($$select jobber_id from jobber_notes order by jobber_id$$,
  $$values ('instructions:jj-2297'), ('n-a'), ('n-cust')$$, 'a tech reads the notes at their site and the customer''s notes');
select is((select count(*)::int from jobber_jobs), 0, 'a tech reads no Jobber job (they carry totals)');
select throws_ok($$insert into jobber_notes (jobber_id, kind, customer_id, body, created_at) values ('x', 'customer', '00000000-0000-0000-0000-0000000000c1', 'x', now())$$,
  '42501', null, 'a tech cannot write a Jobber note');
select throws_ok($$select import_jobber_jobs('[]', '[]')$$, '42501', null, 'a tech cannot run the import');
select throws_ok($$select next_job_number()$$, '42501', null, 'a tech cannot ask for the next number');
-- as T2: the customer note shows from the customer's other site too
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000c","role":"authenticated"}';
select results_eq($$select jobber_id from jobber_notes order by jobber_id$$,
  $$values ('n-b'), ('n-cust')$$, 'another site of the customer shows the customer note; a job note with no site stays office-only');

-- search_sites (as O): job number, note, customer note on every site, wildcards literal, tech refused
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select is((select matched from search_sites('J-2298')), 'job #2298', 'a Jobber job number finds its site');
select is((select property_id from search_sites('2298')), :'p2'::uuid, 'a bare number finds the same site');
select is((select property_id from search_sites('ladder')), :'p1'::uuid, 'a job note finds its site');
select is((select count(*)::int from search_sites('call pat')), 2, 'a customer note finds every site of the customer');
select is((select matched from search_sites('side st')), 'address', 'an address match says so');
select is((select count(*)::int from search_sites('%%')), 0, 'a percent sign is literal, not a wildcard');
select is((select count(*)::int from search_sites('a')), 0, 'one character finds nothing');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select throws_ok($$select * from search_sites('2298')$$, '42501', null, 'a tech cannot search sites');

-- search_sites kinds and priority
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select is((select matched from search_sites('ladder')), 'note', 'a note-only match says note');
select is((select job_number from jobs where id = :'j1') || '', (select substring(matched from 6) from search_sites('J-' || (select job_number from jobs where id = :'j1')::text)), 'an LVE job number finds its site as job #N');
select is((select property_id from search_sites((select job_number from jobs where id = :'j1')::text)), :'p1'::uuid, 'and it is the right site');
reset role;
insert into site_notes (property_id, body, author_id) values (:'p1', 'main st gate code', :'o'), (:'p2', 'a_b meter', :'o'), (:'p2', 'axb meter', :'o'), (:'p2', 'x\y valve', :'o');
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select is((select matched from search_sites('main st')), 'address', 'address and note on one site: the address wins');
select is((select count(*)::int from search_sites('a_b')), 1, 'an underscore is literal');
select is((select count(*)::int from search_sites('x\y')), 1, 'a backslash is literal');
reset role;
update jobber_jobs set title = 'Cust wiring' where jobber_id = 'jj-2298';
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select results_eq($$select property_id, matched from search_sites('cust') order by matched$$,
  format($$values (%L::uuid, 'customer'), (%L::uuid, 'job #2298')$$, :'p1', :'p2'), 'a customer-name search says customer, and a job title match on the other site says job');
reset role;
insert into properties (customer_id, street1) select :'c1', '23' || g || ' Broad St' from generate_series(10, 70) g;
insert into properties (id, customer_id, street1) values ('00000000-0000-0000-0000-0000000000f9', :'c1', '99 Zed St');
insert into jobber_jobs (jobber_id, job_number, customer_id, property_id) values ('jj-23', 23, :'c1', '00000000-0000-0000-0000-0000000000f9');
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select is((select property_id from search_sites('23') limit 1), '00000000-0000-0000-0000-0000000000f9'::uuid, 'with 60 addresses matching, the job number site is still first');

select import_jobber_jobs('[]', '[{"jobber_id":"n-nodate","kind":"job","job_jobber_id":"jj-2297","client_jobber_id":null,"body":"x","author_name":"A","created_at":null,"jobber_url":""}]');
select is((select created_at from jobber_notes where jobber_id = 'n-nodate'), (select jobber_updated_at from jobber_jobs where jobber_id = 'jj-2297'),
          'a note with no created time is kept, dated from its job');

-- as postgres: grants
reset role;
select ok(not has_table_privilege('authenticated', 'jobber_jobs', 'insert') and not has_table_privilege('authenticated', 'jobber_notes', 'update'),
          'nobody writes Jobber jobs or notes except the import');
select ok(not has_function_privilege('anon', 'import_jobber_jobs(jsonb, jsonb)', 'execute'), 'anon cannot run the import');

select * from finish();
rollback;
