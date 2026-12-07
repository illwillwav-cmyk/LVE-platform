begin;
create extension if not exists pgtap with schema extensions;
select plan(22);

-- Field rules (20261207011000_field_rules.sql): one row everyone reads, edited with "Change company settings", recorded.
\set o  '00000000-0000-0000-0000-00000000000a'
\set a2 '00000000-0000-0000-0000-0000000000a2'
\set s  '00000000-0000-0000-0000-00000000000d'
\set t  '00000000-0000-0000-0000-00000000000b'
\set c1 '00000000-0000-0000-0000-0000000000c1'

insert into auth.users (id, email) values (:'o', 'o@example.test'), (:'a2', 'a2@example.test'), (:'s', 's@example.test'), (:'t', 't@example.test');
insert into profiles (id, full_name, role) values (:'o', 'O', 'office'), (:'a2', 'A2', 'office'), (:'s', 'S', 'supervisor'), (:'t', 'T', 'tech');
insert into customers (id, name) values (:'c1', 'Cust');
-- A2: an office-base role without "Change company settings"
insert into roles (id, name, base) values ('00000000-0000-0000-0000-0000000000f1', 'Buyer', 'office');
update profiles set role_id = '00000000-0000-0000-0000-0000000000f1' where id = :'a2';

select results_eq($$select workday_starts::text, workday_ends::text, overtime_after_hours, checkin_flag_ft, new_jobs_gc_daily_logs from field_rules$$,
  $$values ('08:00:00', '16:00:00', 40::numeric, null::int, false)$$, 'the defaults are today''s: 8 to 4, overtime after 40, no flag, no GC logs');

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select is((select count(*)::int from field_rules), 1, 'a tech reads the rules');
select is_empty($$update field_rules set overtime_after_hours = 50 returning id$$, 'and can''t change them');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000d","role":"authenticated"}';
select is((select count(*)::int from field_rules), 1, 'a supervisor reads the rules');
select is_empty($$update field_rules set overtime_after_hours = 50 returning id$$, 'and can''t change them');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a2","role":"authenticated"}';
select is_empty($$update field_rules set overtime_after_hours = 50 returning id$$, 'an office user without Change company settings can''t either');
select throws_ok($$insert into field_rules (id) values (true)$$, '42501', null, 'nobody adds a second row');
select throws_ok($$delete from field_rules$$, '42501', null, 'nor deletes it');

set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select lives_ok($$update field_rules set overtime_after_hours = 45, workday_starts = '07:00', checkin_flag_ft = 500$$, 'the office changes the rules');
select results_eq($$select overtime_after_hours, workday_starts::text, checkin_flag_ft from field_rules$$, $$values (45::numeric, '07:00:00', 500)$$, 'and they took');
select throws_ok($$update field_rules set overtime_after_hours = 0$$, '23514', null, 'overtime is 1 to 80 hours');
select throws_ok($$update field_rules set checkin_flag_ft = 50$$, '23514', null, 'the flag is 100 to 5280 ft');
select throws_ok($$update field_rules set workday_ends = '06:00'$$, '23514', null, 'the day ends after it starts');
select throws_ok($$insert into settings_audit (area) values ('field_rules')$$, '42501', null, 'the history is still written only by the database');

reset role;
select is((select count(*)::int from settings_audit where area = 'field_rules' and actor_id = :'o'), 1, 'the change is one history line naming the office user');
select results_eq($$select (old->>'overtime_after_hours')::numeric, (new->>'overtime_after_hours')::numeric, new->>'checkin_flag_ft' from settings_audit where area = 'field_rules'$$,
  $$values (40::numeric, 45::numeric, '500')$$, 'with the old and new values');

-- jobs.gc_daily_logs: off by default; the field rule switches new jobs on; the office changes one job
insert into jobs (id, job_number, customer_id, title) values ('00000000-0000-0000-0000-00000000a001', 98301, :'c1', 'A');
select is((select gc_daily_logs from jobs where job_number = 98301), false, 'a new job has no GC daily logs by default');
update field_rules set new_jobs_gc_daily_logs = true;
insert into jobs (id, job_number, customer_id, title) values ('00000000-0000-0000-0000-00000000a002', 98302, :'c1', 'B');
select is((select gc_daily_logs from jobs where job_number = 98302), true, 'with the rule on, a new job starts with GC daily logs');
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select lives_ok($$update jobs set gc_daily_logs = false where job_number = 98302$$, 'the office turns it off for one job');
select is((select gc_daily_logs from jobs where job_number = 98302), false, 'and it stays off');
select is((select gc_daily_logs from jobs where job_number = 98301), false, 'other jobs are untouched');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select is((select count(*)::int from field_rules where new_jobs_gc_daily_logs), 1, 'a tech sees the rule (no money in it)');

select * from finish();
rollback;
