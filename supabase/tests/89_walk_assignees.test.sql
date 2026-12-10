-- 20261209050000_walk_assignees.sql: many people on one walk. Each tech on the list reads and edits it like a single
-- assignee did; one not on it can't; only office and supervisors change the list; each person added is told once.
-- O = office, S = supervisor, T, U, V = techs. W1 starts with T (old column, backfilled), W2 with nobody.
begin;
create extension if not exists pgtap with schema extensions;
select plan(32);

\set o '00000000-0000-0000-0000-00000000000a'
\set s '00000000-0000-0000-0000-00000000000f'
\set t '00000000-0000-0000-0000-00000000000b'
\set u '00000000-0000-0000-0000-00000000000c'
\set v '00000000-0000-0000-0000-00000000000d'
\set w1 '00000000-0000-0000-0000-0000000000a1'
\set w2 '00000000-0000-0000-0000-0000000000a2'

insert into auth.users (id, email) values (:'o', 'o@example.test'), (:'s', 's@example.test'), (:'t', 't@example.test'),
  (:'u', 'u@example.test'), (:'v', 'v@example.test');
insert into profiles (id, full_name, role) values (:'o', 'Olive Office', 'office'), (:'s', 'Sam Super', 'supervisor'),
  (:'t', 'Ana Tech', 'tech'), (:'u', 'Devon Tech', 'tech'), (:'v', 'Vic Tech', 'tech');
-- no user (like a migration): the old column still lands in the list, and nobody is told
insert into job_walks (id, title, visit_assignee_id) values (:'w1', 'Gate walk', :'t'), (:'w2', 'Barn walk', null);
insert into job_walk_photos (walk_id, storage_path) values (:'w1', :'w1' || '/a.jpg');
insert into storage.objects (bucket_id, name) values ('job-walk-photos', :'w1' || '/a.jpg');
create function pg_temp.notices() returns setof notifications language sql security definer as 'select * from public.notifications';

select results_eq($$select walk_id, user_id from job_walk_assignees$$, format($$values (%L::uuid, %L::uuid)$$, :'w1', :'t'),
  'a walk''s old assignee is on its list');
select is((select count(*)::int from pg_temp.notices()), 0, 'nobody told without a user');
select is((select relrowsecurity from pg_class where oid = 'public.job_walk_assignees'::regclass), true, 'RLS on');
select ok(not has_table_privilege('anon', 'public.job_walk_assignees', 'select'), 'anon reads nothing');

-- ---- the office adds U and S to W1 (T already on it)
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select lives_ok(format($$insert into job_walk_assignees (walk_id, user_id) values (%L, %L), (%L, %L)$$, :'w1', :'u', :'w1', :'s'),
  'the office adds two people');
select results_eq($$select recipient_id, kind::text, walk_id from pg_temp.notices() order by recipient_id$$,
  format($$values (%L::uuid, 'walk_assigned', %L::uuid), (%L::uuid, 'walk_assigned', %L::uuid)$$, :'u', :'w1', :'s', :'w1'),
  'each person added is told once');
insert into job_walk_assignees (walk_id, user_id) values (:'w1', :'u'), (:'w1', :'t') on conflict do nothing;
select is((select count(*)::int from pg_temp.notices()), 2, 'saving people already on it tells nobody again');
insert into job_walk_assignees (walk_id, user_id) values (:'w2', :'o');
select is((select count(*)::int from pg_temp.notices()), 2, 'adding myself tells nobody');
select is((select assigned_by from job_walk_assignees where walk_id = :'w1' and user_id = :'u'), :'o'::uuid, 'who added them is kept');
select throws_ok(format($$insert into job_walk_assignees (walk_id, user_id, assigned_by) values (%L, %L, %L)$$, :'w2', :'v', :'s'),
  '42501', null, 'cannot add someone in another''s name');

-- ---- T and U both work W1; V (not on it) can't
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select results_eq($$select title from job_walks$$, $$values ('Gate walk')$$, 'T sees the walk');
select lives_ok(format($$insert into job_walk_items (walk_id, description) values (%L, 'Camera')$$, :'w1'), 'T adds a device');
select results_eq($$select user_id from job_walk_assignees order by user_id$$, format($$values (%L::uuid), (%L::uuid), (%L::uuid)$$, :'t', :'u', :'s'),
  'T sees who else is on it');
select throws_ok(format($$insert into job_walk_assignees (walk_id, user_id) values (%L, %L)$$, :'w2', :'t'), '42501', null, 'T cannot add themselves to a walk');
select throws_ok(format($$insert into job_walk_assignees (walk_id, user_id) values (%L, %L)$$, :'w1', :'v'), '42501', null, 'T cannot add someone to their walk');
delete from job_walk_assignees where walk_id = :'w1' and user_id = :'u';
select throws_ok(format($$update job_walks set visit_assignee_id = %L where id = %L$$, :'v', :'w1'), '42501', null, 'T cannot reassign through the old column');

set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000c","role":"authenticated"}';
select is((select count(*)::int from job_walk_assignees where walk_id = :'w1'), 3, 'T could not take U off');
select results_eq($$select description from job_walk_items$$, $$values ('Camera')$$, 'U sees T''s device');
select lives_ok(format($$update job_walks set scope_notes = 'Two gates' where id = %L$$, :'w1'), 'U edits the notes');
select is((select count(*)::int from storage.objects where bucket_id = 'job-walk-photos'), 1, 'U reads the photo files');
delete from job_walk_assignees where walk_id = :'w1' and user_id = :'u';

set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000d","role":"authenticated"}';
select is((select count(*)::int from job_walks), 0, 'V sees no walk');
select is((select count(*)::int from job_walk_assignees), 0, 'nor anyone''s list');
select throws_ok(format($$insert into job_walk_items (walk_id, description) values (%L, 'Sneaky')$$, :'w1'), '42501', null, 'V cannot add to it');

-- ---- the supervisor takes U off; U loses it at once
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000f","role":"authenticated"}';
select lives_ok(format($$delete from job_walk_assignees where walk_id = %L and user_id = %L$$, :'w1', :'u'), 'a supervisor takes U off');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000c","role":"authenticated"}';
select is((select count(*)::int from job_walks), 0, 'U loses the walk');
select is((select count(*)::int from job_walk_items), 0, 'and its devices');
select is((select count(*)::int from storage.objects where bucket_id = 'job-walk-photos'), 0, 'and its photo files');

-- ---- an old tab still writing the column: the list follows (new person in, old one out) and the new one is told
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
update job_walks set visit_assignee_id = :'v' where id = :'w1';
select results_eq($$select user_id from job_walk_assignees where walk_id = '00000000-0000-0000-0000-0000000000a1' order by user_id$$,
  format($$values (%L::uuid), (%L::uuid)$$, :'v', :'s'), 'the old column swaps T for V');
select is((select count(*)::int from pg_temp.notices() where recipient_id = :'v'), 1, 'and V is told');
select is((select count(*)::int from pg_temp.notices()), 3, 'nobody else is');

-- ---- an estimate now: V still reads the photo files, but can't add or change one
update job_walks set status = 'converted' where id = :'w1';
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000d","role":"authenticated"}';
select is((select count(*)::int from storage.objects where bucket_id = 'job-walk-photos'), 1, 'V reads the files of the converted walk');
select throws_ok(format($$insert into storage.objects (bucket_id, name) values ('job-walk-photos', %L)$$, :'w1' || '/late.jpg'), '42501', null,
  'but cannot upload into it');

select * from finish();
rollback;
