begin;
create extension if not exists pgtap with schema extensions;
select plan(11);

-- Folders in the field guide: a version's folder, edited, approved and carried like the category.

\set o '00000000-0000-0000-0000-00000000000a'
\set t '00000000-0000-0000-0000-00000000000b'
insert into auth.users (id, email) values (:'o', 'o@example.test'), (:'t', 't@example.test');
insert into profiles (id, full_name, role) values (:'o', 'O', 'office'), (:'t', 'Tess', 'tech');

set local role authenticated;
-- as T: a new guide in a folder, sent for approval
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select start_guide('Mount a dome', 'cameras') as r1 \gset
select guide_id as g from guide_revisions where id = :'r1' \gset
select is((select folder from guide_revisions where id = :'r1'), null, 'a new guide has no folder (shows under Other)');
update guide_revisions set folder = 'Hanwha cameras' where id = :'r1';
select throws_ok(format($$update guide_revisions set folder = %L where id = %L$$, repeat('x', 61), :'r1'), '23514', null, 'at most 60 characters');
select lives_ok(format($$update guide_revisions set folder = %L where id = %L$$, repeat('x', 60), :'r1'), '60 is fine');
select throws_ok(format($$update guide_revisions set folder = ' UniFi' where id = %L$$, :'r1'), '23514', null, 'stored trimmed');
select throws_ok(format($$update guide_revisions set folder = '' where id = %L$$, :'r1'), '23514', null, 'never empty: no folder is null');
select throws_ok(format($$update guide_revisions set folder = 'Kits $ 40' where id = %L$$, :'r1'), '23514', null, 'no price in a folder');
update guide_revisions set folder = 'Hanwha cameras' where id = :'r1';
update guide_revisions set status = 'submitted' where id = :'r1';
select throws_ok(format($$update guide_revisions set folder = 'Other place' where id = %L$$, :'r1'), '42501', null,
  'a submitted version''s folder is not changed');

-- as O: publish it through the review screen's path; the folder goes live
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select publish_guide_revision(:'r1');
select is((select folder from guide_revisions where id = (select published_revision_id from guides where id = :'g')),
  'Hanwha cameras', 'the published version has the folder');
select throws_ok(format($$update guide_revisions set folder = 'Moved' where id = %L$$, :'r1'), '42501', null,
  'a live version''s folder is not changed in place');

-- as T: an edit copies the folder; moving it goes through approval like the category
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select start_guide_revision(:'g') as r2 \gset
select is((select folder from guide_revisions where id = :'r2'), 'Hanwha cameras', 'a new version copies the folder');
update guide_revisions set folder = 'Cameras', status = 'submitted' where id = :'r2';
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select publish_guide_revision(:'r2');
select is((select folder from guide_revisions where id = (select published_revision_id from guides where id = :'g')),
  'Cameras', 'the approved move is live');

select * from finish();
rollback;
