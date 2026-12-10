-- 20261209020000_walk_assignee.sql: a tech reads and edits only the walks assigned to them (rows, items, photos, photo
-- files), never reassigns, rebooks, converts or deletes them; assigning someone else sends them a walk_assigned notice.
-- O = office, S = supervisor, T and U = techs. W1 is T's, W2 is U's, W3 is T's and converted.
begin;
create extension if not exists pgtap with schema extensions;
select plan(38);

\set o '00000000-0000-0000-0000-00000000000a'
\set s '00000000-0000-0000-0000-00000000000f'
\set t '00000000-0000-0000-0000-00000000000b'
\set u '00000000-0000-0000-0000-00000000000c'
\set w1 '00000000-0000-0000-0000-0000000000a1'
\set w2 '00000000-0000-0000-0000-0000000000a2'
\set w3 '00000000-0000-0000-0000-0000000000a3'
\set i1 '00000000-0000-0000-0000-0000000000b1'
\set i2 '00000000-0000-0000-0000-0000000000b2'

insert into auth.users (id, email) values (:'o', 'o@example.test'), (:'s', 's@example.test'), (:'t', 't@example.test'), (:'u', 'u@example.test');
insert into profiles (id, full_name, role) values (:'o', 'Olive Office', 'office'), (:'s', 'Sam Super', 'supervisor'),
  (:'t', 'Ana Tech', 'tech'), (:'u', 'Devon Tech', 'tech');
insert into customers (id, name) values ('00000000-0000-0000-0000-0000000000c1', 'Cust');
insert into job_walks (id, title, visit_assignee_id) values (:'w1', 'Gate walk', :'t'), (:'w2', 'Barn walk', :'u'), (:'w3', 'Old walk', :'t');
update job_walks set status = 'converted' where id = :'w3';
insert into job_walk_items (id, walk_id, description) values (:'i1', :'w1', 'Camera'), (:'i2', :'w2', 'Reader');
insert into job_walk_photos (walk_id, storage_path) values (:'w1', :'w1' || '/a.jpg'), (:'w2', :'w2' || '/b.jpg');
-- every notice, whoever reads it (the office's bell shows only its own)
create function pg_temp.notices() returns setof notifications language sql security definer as 'select * from public.notifications';
insert into storage.objects (bucket_id, name) values ('job-walk-photos', :'w1' || '/a.jpg'), ('job-walk-photos', :'w2' || '/b.jpg');

-- ---- the tech
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select results_eq($$select title from job_walks order by title$$, $$values ('Gate walk'), ('Old walk')$$, 'a tech sees only the walks assigned to them');
select results_eq($$select description from job_walk_items$$, $$values ('Camera')$$, 'and only their walks'' items');
select is((select count(*)::int from job_walk_photos), 1, 'and only their walks'' photos');
select results_eq($$select name from storage.objects where bucket_id = 'job-walk-photos'$$, format($$values (%L)$$, :'w1' || '/a.jpg'),
  'and only their walks'' photo files');
select lives_ok(format($$update job_walks set scope_notes = 'Two gates', site_conditions = 'Dirt road' where id = %L$$, :'w1'), 'edits the notes of their walk');
select lives_ok(format($$update job_walks set status = 'ready_to_quote' where id = %L$$, :'w1'), 'marks it Ready to quote');
select lives_ok(format($$update job_walks set status = 'draft' where id = %L$$, :'w1'), 'and back to Walking site');
select throws_ok(format($$update job_walks set visit_assignee_id = %L where id = %L$$, :'u', :'w1'), '42501', null, 'cannot reassign it');
select throws_ok(format($$update job_walks set visit_assignee_id = null where id = %L$$, :'w1'), '42501', null, 'cannot unassign it');
select throws_ok(format($$update job_walks set visit_starts_at = now(), visit_ends_at = now() + interval '1 hour' where id = %L$$, :'w1'),
  '42501', null, 'cannot book it');
select throws_ok(format($$update job_walks set status = 'converted' where id = %L$$, :'w1'), '42501', null, 'cannot mark it converted');
select throws_ok(format($$update job_walks set scope_notes = 'x' where id = %L$$, :'w3'), '42501', null, 'cannot change a converted walk');
update job_walks set scope_notes = 'x' where id = :'w2';   -- RLS: no row to change; checked as the office below
select throws_ok($$insert into job_walks (title) values ('Mine')$$, '42501', null, 'cannot create a walk');
delete from job_walks where id = :'w1';
select is((select count(*)::int from job_walks where id = :'w1'), 1, 'cannot delete their walk');
select lives_ok(format($$insert into job_walk_items (walk_id, description) values (%L, 'Reader')$$, :'w1'), 'adds an item to their walk');
select throws_ok(format($$insert into job_walk_items (walk_id, description) values (%L, 'Sneaky')$$, :'w2'), '42501', null,
  'cannot add an item to another''s walk');
select throws_ok(format($$update job_walk_items set walk_id = %L where id = %L$$, :'w2', :'i1'), '42501', null,
  'cannot move an item onto another''s walk');
select lives_ok(format($$update job_walk_items set quantity = 3 where id = %L$$, :'i1'), 'edits an item of their walk');
select lives_ok(format($$insert into job_walk_photos (walk_id, storage_path) values (%L, %L)$$, :'w1', :'w1' || '/c.jpg'), 'adds a photo row');
select lives_ok(format($$insert into storage.objects (bucket_id, name) values ('job-walk-photos', %L)$$, :'w1' || '/c.jpg'), 'uploads a photo file');
select throws_ok(format($$insert into storage.objects (bucket_id, name) values ('job-walk-photos', %L)$$, :'w2' || '/d.jpg'), '42501', null,
  'cannot upload into another''s walk');
select throws_ok($$insert into storage.objects (bucket_id, name) values ('job-walk-photos', 'not-a-walk/e.jpg')$$, '42501', null,
  'cannot upload outside any walk');
select throws_ok(format($$update job_walks set customer_id = '00000000-0000-0000-0000-0000000000c1' where id = %L$$, :'w1'), '42501', null,
  'cannot point their walk at a customer');
select lives_ok(format($$update job_walks set site_address = '9 Gate Rd', lat = 33.4, lng = -111.9 where id = %L$$, :'w1'), 'fills in the address and GPS pin');
select throws_ok(format($$insert into job_walk_photos (walk_id, storage_path) values (%L, %L)$$, :'w1', :'w2' || '/b.jpg'), '23514', null,
  'a photo row cannot name another walk''s file');
select throws_ok(format($$insert into job_walk_photos (walk_id, walk_item_id, storage_path) values (%L, %L, %L)$$, :'w1', :'i2', :'w1' || '/z.jpg'), '42501', null,
  'a photo cannot hang on another walk''s item');
select throws_ok(format($$insert into job_walk_items (walk_id, description) values (%L, 'Late')$$, :'w3'), '42501', null,
  'cannot add an item to a walk that is already an estimate');
select lives_ok(format($$insert into job_walk_photos (walk_id, walk_item_id, storage_path) values (%L, %L, %L)$$, :'w1', :'i1', :'w1' || '/y.jpg'),
  'a photo on their own item');
select is((select count(*)::int from notifications), 0, 'no notices so far');

-- ---- the office assigns
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select is((select scope_notes from job_walks where id = :'w2'), '', 'the tech could not change another''s walk');
update job_walks set visit_assignee_id = :'t' where id = :'w2';
select results_eq($$select recipient_id, kind::text, walk_id from pg_temp.notices()$$,
  format($$values (%L::uuid, 'walk_assigned', %L::uuid)$$, :'t', :'w2'), 'assigning a walk tells the new assignee');
update job_walks set title = 'Barn walk 2', visit_assignee_id = :'t' where id = :'w2';
select is((select count(*)::int from pg_temp.notices()), 1, 'saving without a change of assignee tells nobody again');
update job_walks set visit_assignee_id = :'o' where id = :'w2';
select is((select count(*)::int from pg_temp.notices()), 1, 'assigning myself tells nobody');
insert into job_walks (title, visit_assignee_id) values ('New walk', :'u');
select is((select count(*)::int from pg_temp.notices() where recipient_id = :'u' and kind = 'walk_assigned'), 1, 'a new walk with an assignee tells them');
update job_walks set visit_assignee_id = :'u' where id = :'w1';

-- ---- the supervisor (rules unchanged) assigns too
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000f","role":"authenticated"}';
select lives_ok(format($$update job_walks set visit_assignee_id = %L, visit_starts_at = now(), visit_ends_at = now() + interval '1 hour' where id = %L$$, :'t', :'w2'),
  'a supervisor books and assigns as before');
select is((select count(*)::int from pg_temp.notices() where recipient_id = :'t' and walk_id = :'w2'), 2, 'and the tech is told');

-- ---- the tech, reassigned off W1
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select results_eq($$select title from job_walks order by title$$, $$values ('Barn walk 2'), ('Old walk')$$, 'reassigned off a walk, the tech loses it at once');
select is((select count(*)::int from job_walk_items where walk_id = :'w1'), 0, 'and its items');

select * from finish();
rollback;
