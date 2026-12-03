begin;
create extension if not exists pgtap with schema extensions;
select plan(22);

-- Pictures in the guides: captions on guide files, and a tech's step photo that waits for the office.

\set o '00000000-0000-0000-0000-00000000000a'
\set t '00000000-0000-0000-0000-00000000000b'
\set t2 '00000000-0000-0000-0000-00000000000c'
insert into auth.users (id, email) values (:'o', 'o@example.test'), (:'t', 't@example.test'), (:'t2', 't2@example.test');
insert into profiles (id, full_name, role) values (:'o', 'O', 'office'), (:'t', 'Tess', 'tech'), (:'t2', 'T2', 'tech');

-- shape: no money on the new tech table
select is_empty($$select column_name::text from information_schema.columns where table_schema = 'public'
  and table_name = 'guide_step_photos' and data_type in ('numeric','integer','smallint','real','double precision','money','json','jsonb','ARRAY')$$,
  'a step photo holds no number beyond its size');
select is((select prosecdef from pg_proc where proname = 'approve_step_photo'), false, 'Approve runs as the caller');

-- as O: guide G published with step 1, a captioned photo on it
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select start_guide('Mount a dome', 'cameras') as r1 \gset
select guide_id as g from guide_revisions where id = :'r1' \gset
insert into guide_steps (revision_id, sort_order, body) values (:'r1', 1, 'Level the base') returning id as s1, step_key as k1 \gset
insert into guide_files (guide_id, revision_id, step_id, kind, file_name, storage_path, caption)
  values (:'g', :'r1', :'s1', 'photo', 'v.png', 'guides/' || :'g' || '/' || :'o' || '/f1-v.png', 'Base. Source: Vendor, manual, page 3');
select throws_ok(format($$insert into guide_files (guide_id, revision_id, kind, file_name, storage_path, caption)
  values (%L, %L, 'photo', 'x.png', 'guides/%s/%s/x.png', 'kit $ 40')$$, :'g', :'r1', :'g', :'o'), '23514', null, 'no price in a caption');
select publish_guide_revision(:'r1');

-- as T: a photo on step 1 of the live version
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
insert into guide_step_photos (guide_id, step_key, file_name, storage_path, status, added_by_name)
  values (:'g', :'k1', 'mine.jpg', 'guides/' || :'g' || '/' || :'t' || '/p1-mine.jpg', 'approved', 'Someone')
  returning id as p1 \gset
select is((select status from guide_step_photos where id = :'p1'), 'pending', 'it always starts pending');
select is((select added_by_name from guide_step_photos where id = :'p1'), 'Tess', 'stamped with who added it');
select throws_ok(format($$insert into guide_step_photos (guide_id, step_key, file_name, storage_path)
  values (%L, %L, 'x.jpg', 'guides/%s/%s/x.jpg')$$, :'g', :'k1', :'g', :'t2'), '42501', null, 'only from their own folder');
select throws_ok(format($$insert into guide_step_photos (guide_id, step_key, file_name, storage_path)
  values (%L, gen_random_uuid(), 'x.jpg', 'guides/%s/%s/x2.jpg')$$, :'g', :'g', :'t'), '42501', null, 'only on a step of the live version');
select is_empty($$update guide_step_photos set status = 'approved' returning id$$, 'a tech does not approve');
select throws_ok(format('select approve_step_photo(%L)', :'p1'), 'P0002', null, 'nor through Approve');
select is((select caption from guide_files where file_name = 'v.png' limit 1), 'Base. Source: Vendor, manual, page 3', 'a tech reads the caption');
select is((select count(*)::int from guide_files where step_id is not null), 1, 'the live step has one photo so far');

-- as T2: cannot see T's pending photo
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000c","role":"authenticated"}';
select is((select count(*)::int from guide_step_photos), 0, 'another tech does not see a pending photo');
insert into guide_step_photos (guide_id, step_key, file_name, storage_path)
  values (:'g', :'k1', 'no.jpg', 'guides/' || :'g' || '/' || :'t2' || '/p2-no.jpg') returning id as p2 \gset

-- as O: approve T's, reject T2's
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select is((select count(*)::int from guide_step_photos where status = 'pending'), 2, 'the office sees both waiting');
select approve_step_photo(:'p1') as f1 \gset
select is((select step_id from guide_files where id = :'f1'), :'s1'::uuid, 'Approve puts it on the live step');
select matches((select caption from guide_files where id = :'f1'), '^Photo by Tess, [A-Z][a-z]{2} \d{1,2}, \d{4}$', 'credited with name and date');
select is((select status || ' ' || decided_by_name from guide_step_photos where id = :'p1'), 'approved O', 'stamped as decided');
select is((select file_id from guide_step_photos where id = :'p1'), :'f1'::uuid, 'and linked to the file');
select throws_ok(format('select approve_step_photo(%L)', :'p1'), 'P0002', null, 'approved once');
update guide_step_photos set status = 'rejected' where id = :'p2';
select throws_ok(format($$update guide_step_photos set status = 'approved' where id = %L$$, :'p2'), '42501', null, 'a rejected photo stays rejected');
select throws_ok(format($$update guide_step_photos set file_name = 'y.jpg' where id = %L$$, :'p1'), '42501', null, 'never rewritten');

-- a new version carries the photos and their captions
select start_guide_revision(:'g') as r2 \gset
select is((select count(*)::int from guide_files where revision_id = :'r2' and step_id is not null), 2, 'the next version copies both step photos');
select is((select array_agg(caption order by caption) from guide_files where revision_id = :'r2'),
  (select array_agg(caption order by caption) from guide_files where revision_id = :'r1'), 'with their captions');

select * from finish();
rollback;
