begin;
create extension if not exists pgtap with schema extensions;
select plan(59);

-- Time on site (Review Focus 6): hours that are wrong, doubled or invented.
-- fixtures, as postgres: O = office; T on task K1 of job J1 and K2 of job J2; T2 on K3 of J1; T3 on nothing; J3 has no tech.
-- Entries E1 … E6 are inserted as O or as a tech, never as postgres: with no signed-in user the guard and the
-- history trigger stand aside, which would prove nothing.
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'o@example.test'),
  ('00000000-0000-0000-0000-00000000000b', 't@example.test'),
  ('00000000-0000-0000-0000-00000000000c', 't2@example.test'),
  ('00000000-0000-0000-0000-00000000000d', 't3@example.test');
insert into profiles (id, full_name, role) values
  ('00000000-0000-0000-0000-00000000000a', 'O', 'office'),
  ('00000000-0000-0000-0000-00000000000b', 'T', 'tech'),
  ('00000000-0000-0000-0000-00000000000c', 'T2', 'tech'),
  ('00000000-0000-0000-0000-00000000000d', 'T3', 'tech');
insert into customers (id, name, company_name) values ('00000000-0000-0000-0000-0000000000c1', 'Cust', 'Cust Co');
select '00000000-0000-0000-0000-00000000000a' as o, '00000000-0000-0000-0000-00000000000b' as t,
       '00000000-0000-0000-0000-00000000000c' as t2, '00000000-0000-0000-0000-00000000000d' as t3,
       '00000000-0000-0000-0000-0000000000b3' as k3, '00000000-0000-0000-0000-0000000000b9' as k9,
       '00000000-0000-0000-0000-0000000000d1' as e1, '00000000-0000-0000-0000-0000000000d2' as e2,
       '00000000-0000-0000-0000-0000000000d3' as e3, '00000000-0000-0000-0000-0000000000d4' as e4,
       '00000000-0000-0000-0000-0000000000d5' as e5, '00000000-0000-0000-0000-0000000000d6' as e6 \gset
-- BL(section id): a one-section baseline for accept_estimate_to_job
select '[{"section_id":"%s","material_cost_cents":0,"labour_cost_cents":0,"labour_hours":8,"overhead_cents":0,"material_sell_cents":0,"labour_sell_cents":0,"sell_cents":1000}]' as bl \gset

-- as O: three jobs through accept_estimate_to_job, and who is on what
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select create_estimate('H1', '00000000-0000-0000-0000-0000000000c1');
select create_estimate('H2', '00000000-0000-0000-0000-0000000000c1');
select create_estimate('H3', '00000000-0000-0000-0000-0000000000c1');
select e.id as est1, s.id as sec1 from estimates e join estimate_sections s on s.version_id = e.current_version_id where e.title = 'H1' \gset
select e.id as est2, s.id as sec2 from estimates e join estimate_sections s on s.version_id = e.current_version_id where e.title = 'H2' \gset
select e.id as est3, s.id as sec3 from estimates e join estimate_sections s on s.version_id = e.current_version_id where e.title = 'H3' \gset
select accept_estimate_to_job(:'est1', '{}', 1000, format(:'bl', :'sec1')::jsonb, '[]');
select accept_estimate_to_job(:'est2', '{}', 1000, format(:'bl', :'sec2')::jsonb, '[]');
select accept_estimate_to_job(:'est3', '{}', 1000, format(:'bl', :'sec3')::jsonb, '[]');
select id as j1 from jobs where estimate_id = :'est1' \gset
select id as j2 from jobs where estimate_id = :'est2' \gset
select id as j3 from jobs where estimate_id = :'est3' \gset
select id as k1 from tasks where job_id = :'j1' \gset
select id as k2 from tasks where job_id = :'j2' \gset
insert into tasks (id, job_id, title) values (:'k3', :'j1', 'T2''s task');
insert into task_assignees (task_id, job_id, user_id) values (:'k1', :'j1', :'t'), (:'k2', :'j2', :'t'), (:'k3', :'j1', :'t2');
-- IN(job id): a plain check-in
select 'insert into time_entries (job_id) values (%L)' as chk \gset

-- as T: server time
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select lives_ok(format($$insert into time_entries (id, job_id, user_id, user_name, started_at, ended_at, end_was_entered, correction_note)
                         values (%L, %L, %L, 'Boss', now() - interval '5 hours', now(), true, 'forged')$$, :'e1', :'j1', :'t2'), 'a check-in');
select results_eq(format($$select user_id, user_name, started_at >= now(), ended_at is null, end_was_entered, correction_note from time_entries where id = %L$$, :'e1'),
                  format($$values (%L::uuid, 'T', true, true, false, '')$$, :'t'),
                  'server time: the person, the start and "still open" are stamped, whatever was sent');
-- one open check-in
select throws_ok(format(:'chk', :'j2'), '23P01', null, 'one open check-in per person');
-- a tech cannot rewrite their start, pick someone else's task, or leave in the future
select throws_ok(format($$update time_entries set started_at = started_at - interval '2 hours' where id = %L$$, :'e1'),
                 '42501', 'only the time you left, the task and the note can be changed');
select throws_ok(format($$update time_entries set id = gen_random_uuid() where id = %L$$, :'e1'),
                 '42501', 'a time entry keeps its id', 'the id is fixed: a tech cannot cut an entry loose from its history');
select throws_ok(format($$update time_entries set created_at = created_at - interval '1 day' where id = %L$$, :'e1'),
                 '42501', 'only the time you left, the task and the note can be changed');
select throws_ok(format($$update time_entries set task_id = %L where id = %L$$, :'k3', :'e1'), '42501', 'that task is not yours');
select throws_ok(format($$select check_out(%L, clock_timestamp() + interval '1 hour')$$, :'e1'),
                 '23514', 'the time you left cannot be in the future');
select lives_ok(format($$update time_entries set task_id = %L, note = 'rack room' where id = %L$$, :'k1', :'e1'),
                'the task and a note can be set while on site');
-- check out
select is((select (check_out(:'e1')).id), :'e1'::uuid, 'check-out returns the entry');
select results_eq(format($$select ended_at > started_at, ended_at <= clock_timestamp(), end_was_entered from time_entries where id = %L$$, :'e1'),
                  $$values (true, true, false)$$, 'closed at the database clock');
select is((select (check_out(:'e1')).id), null, 'a second check-out changes nothing');
-- closed is closed: this changes zero rows (the update policy hides a closed entry from its tech); proved by value as O below
update time_entries set ended_at = ended_at - interval '1 minute', note = 'edited' where id = :'e1';
-- several visits in a day
select lives_ok(format($$insert into time_entries (id, job_id) values (%L, %L)$$, :'e2', :'j1'), 'a second visit the same day');
select lives_ok(format($$select check_out(%L)$$, :'e2'));
-- the tech wall
select throws_ok(format(:'chk', :'j3'), '42501', null, 'not on a job that is not theirs');
select throws_ok(format($$insert into time_entries (job_id, task_id) values (%L, %L)$$, :'j1', :'k3'), '42501', null,
                 'not against another tech''s task');
select throws_ok(format($$insert into time_entries (job_id, task_id) values (%L, %L)$$, :'j1', :'k2'), '23503', null,
                 'a task from another job is not this job''s');
delete from time_entries;   -- zero rows (RLS: only the office deletes); proved by the count read as O below
select is_empty('select * from time_entry_changes', 'a tech reads no history');

-- as T2
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000c","role":"authenticated"}';
select is_empty('select * from time_entries', 'a tech reads only their own time');
select is((select (check_out(:'e2')).id), null, 'and cannot check another tech out');

-- as T3
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000d","role":"authenticated"}';
select throws_ok(format(:'chk', :'j1'), '42501');

-- as O: forgotten check-out. T2 checked in 17 hours ago and never checked out
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select lives_ok(format($$insert into time_entries (id, job_id, user_id, started_at) values (%L, %L, %L, clock_timestamp() - interval '17 hours')$$,
                       :'e3', :'j1', :'t2'));

-- as T2
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000c","role":"authenticated"}';
select throws_ok(format($$select check_out(%L)$$, :'e3'), '23514', null,
                 'forgotten check-out: a check-in left open is never closed at "now": no hours are invented');
select throws_ok(format(:'chk', :'j1'), '23P01', null, 'and nothing new starts until it is answered');
select throws_ok(format($$select check_out(%1$L, (select started_at - interval '1 minute' from time_entries where id = %1$L))$$, :'e3'),
                 '23514', null, 'not before the check-in');
select lives_ok(format($$select check_out(%1$L, (select started_at + interval '8 hours' from time_entries where id = %1$L))$$, :'e3'),
                'the tech says when they left');
select is((select end_was_entered from time_entries where id = :'e3'), true, 'and the entry says the time was entered later');
select lives_ok(format($$insert into time_entries (id, job_id) values (%L, %L)$$, :'e4', :'j1'), 'then they can check in again');

-- as O: corrections are kept
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select is((select note from time_entries where id = :'e1'), 'rack room', 'closed is closed: a tech changed nothing on a closed entry');
select is((select count(*)::int from time_entries), 4, 'and deleted nothing');
select results_eq(format($$select action, changed_by, old_row is null from time_entry_changes where time_entry_id = %L$$, :'e3'),
                  format($$values ('insert', %L::uuid, true)$$, :'o'), 'an office insert is kept');
select isnt((select corrected_at from time_entries where id = :'e3'), null, 'and the entry itself says the office entered it');
select is((select corrected_at from time_entries where id = :'e2'), null, 'a tech''s own check-in carries no such mark');
-- nothing in the future
select throws_ok(format($$insert into time_entries (job_id, user_id, started_at, ended_at)
                          values (%L, %L, clock_timestamp() - interval '1 hour', clock_timestamp() + interval '4 hours')$$, :'j1', :'t3'),
                 '23514', 'a time entry cannot be in the future',
                 'nothing in the future: the office cannot enter hours that have not happened');
select throws_ok(format($$insert into time_entries (job_id, user_id, started_at) values (%L, %L, clock_timestamp() + interval '1 hour')$$, :'j1', :'t3'),
                 '23514', 'a time entry cannot be in the future');
select throws_ok(format($$update time_entries set ended_at = clock_timestamp() + interval '1 hour', correction_note = 'x' where id = %L$$, :'e1'),
                 '23514', 'a time entry cannot be in the future');
select throws_ok(format($$update time_entries set id = gen_random_uuid(), correction_note = 'x' where id = %L$$, :'e1'),
                 '42501', 'a time entry keeps its id');
select throws_ok(format($$update time_entries set started_at = started_at - interval '1 hour' where id = %L$$, :'e1'),
                 '23514', 'say why the time was changed');
select lives_ok(format($$update time_entries set started_at = started_at - interval '1 hour', correction_note = 'On site from 6, forgot to tap' where id = %L$$, :'e1'));
select results_eq(format($$select action, changed_by, changed_by_name, (old_row->>'started_at') <> (new_row->>'started_at') from time_entry_changes where time_entry_id = %L$$, :'e1'),
                  format($$values ('update', %L::uuid, 'O', true)$$, :'o'), 'corrections are kept: who changed what, with the old and the new value');
select isnt((select corrected_at from time_entries where id = :'e1'), null);
select throws_ok(format($$update time_entries set user_id = %L, correction_note = 'x' where id = %L$$, :'t2', :'e1'),
                 '42501', 'a time entry cannot be moved to another person');
select throws_ok(format($$insert into time_entries (job_id, user_id, started_at, ended_at)
                          select %L, %L, started_at + interval '1 minute', started_at + interval '10 minutes' from time_entries where id = %L$$,
                        :'j2', :'t', :'e1'), '23P01', null,
                 'no overlap: not even the office can put one person in two places');
select throws_ok(format($$insert into time_entries (job_id, user_id, started_at, ended_at) values (%L, %L, now() - interval '20 hours', now())$$, :'j1', :'t3'),
                 '23514', null, 'no entry is longer than 16 hours');
select throws_ok(format($$insert into time_entries (job_id, user_id, started_at, ended_at) values (%L, %L, now(), now() - interval '1 hour')$$, :'j1', :'t3'),
                 '23514');
select lives_ok(format($$delete from time_entries where id = %L$$, :'e2'));
select results_eq(format($$select action, old_row->>'id', new_row is null from time_entry_changes where time_entry_id = %L$$, :'e2'),
                  format($$values ('delete', %L, true)$$, :'e2'), 'a deleted entry is still in the history');
select throws_ok('update time_entry_changes set changed_by_name = $$x$$', '42501');   -- no update grant for anyone
select throws_ok('delete from time_entry_changes', '42501');

-- off the job with the clock running: T checks in on J2, the office takes T off J2
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
insert into time_entries (id, job_id) values (:'e5', :'j2');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
delete from task_assignees where user_id = :'t' and job_id = :'j2';
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select is((select (check_out(:'e5')).id), :'e5'::uuid, 'taken off the job, a tech can still check out');
select throws_ok(format(:'chk', :'j2'), '42501', null, 'but not back in');

-- a cancelled job: E4 (T2's) is still open on J1
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
update jobs set status = 'cancelled' where id = :'j1';
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000c","role":"authenticated"}';
select is_empty('select * from tasks', 'a cancelled job''s tasks are gone from the crew');
select throws_ok(format($$update time_entries set task_id = %L where id = %L$$, :'k3', :'e4'), '42501', 'that task is not yours',
                 'and none can be put on the open entry');
select is((select (check_out(:'e4')).id), :'e4'::uuid, 'a cancelled job still lets its tech check out');
select throws_ok(format(:'chk', :'j1'), '42501', null, 'a cancelled job takes no new check-in');

-- deleting a task keeps the time: a hand-made task K9 on J2 that entry E6 (entered by O for T3) names
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
insert into tasks (id, job_id, title) values (:'k9', :'j2', 'Extra');
insert into time_entries (id, job_id, user_id, task_id, started_at, ended_at)
  values (:'e6', :'j2', :'t3', :'k9', now() - interval '2 hours', now() - interval '1 hour');
delete from tasks where id = :'k9';
select is((select task_id from time_entries where id = :'e6'), null, 'the entry stays, without its task');

-- as anon
set local role anon;
select throws_ok('select * from time_entries', '42501');
select throws_ok('select * from time_entry_changes', '42501');
select throws_ok(format('select check_out(%L)', :'e1'), '42501');

reset role;
select * from finish();
rollback;
