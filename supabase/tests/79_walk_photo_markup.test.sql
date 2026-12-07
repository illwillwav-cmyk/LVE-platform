begin;
create extension if not exists pgtap with schema extensions;
select plan(8);

-- Job walk photo markup: the original's path stays in the walk's folder, marks are a bounded array, techs see nothing.

\set o '00000000-0000-0000-0000-00000000000a'
\set t '00000000-0000-0000-0000-00000000000b'
insert into auth.users (id, email) values (:'o', 'o@example.test'), (:'t', 't@example.test');
insert into profiles (id, full_name, role) values (:'o', 'O', 'office'), (:'t', 'Tess', 'tech');

select has_column('public', 'job_walk_photos', 'original_path', 'photos keep the original''s path');
select has_column('public', 'job_walk_photos', 'markup', 'photos keep their marks');

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
insert into job_walks (title) values ('Walk') returning id as w \gset
insert into job_walk_photos (walk_id, storage_path) values (:'w', :'w' || '/a.jpg') returning id as p \gset

select lives_ok(format($$update job_walk_photos set storage_path = %L, original_path = %L,
  markup = '[{"kind":"box","color":"#ef4444","thick":false,"points":[[0.1,0.1],[0.5,0.5]]}]' where id = %L$$,
  :'w' || '/b-marked.jpg', :'w' || '/a.jpg', :'p'), 'a marked photo keeps its original in the walk''s folder');
select throws_ok(format($$update job_walk_photos set original_path = 'other-walk/a.jpg' where id = %L$$, :'p'), '23514', null,
  'the original must be in this walk''s folder');
select throws_ok(format($$update job_walk_photos set markup = '{"kind":"box"}' where id = %L$$, :'p'), '23514', null,
  'marks are an array');
select throws_ok(format($$update job_walk_photos set markup = (select jsonb_agg('{}'::jsonb) from generate_series(1, 201)) where id = %L$$, :'p'),
  '23514', null, 'at most 200 marks');
select lives_ok(format($$update job_walk_photos set markup = (select jsonb_agg('{}'::jsonb) from generate_series(1, 200)) where id = %L$$, :'p'),
  '200 marks are fine');

set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select is((select count(*)::int from job_walk_photos), 0, 'a tech reads no walk photos');

select * from finish();
rollback;
