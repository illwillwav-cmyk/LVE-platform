begin;
create extension if not exists pgtap with schema extensions;
select plan(26);

-- fixtures, as postgres: O = office, T = tech
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'o@example.test'),
  ('00000000-0000-0000-0000-00000000000b', 't@example.test');
insert into profiles (id, full_name, role) values
  ('00000000-0000-0000-0000-00000000000a', 'O', 'office'),
  ('00000000-0000-0000-0000-00000000000b', 'T', 'tech');
insert into customers (id, name) values ('00000000-0000-0000-0000-0000000000c1', 'Cust');
select '{"tile":1024,"levels":[{"scale":0.59259259,"width":2048,"height":1536}]}' as img \gset

-- the bucket, as postgres
select results_eq($$select public, file_size_limit, allowed_mime_types from storage.buckets where id = 'drawings'$$,
                  $$values (false, 5242880::bigint, '{image/webp,image/png,image/jpeg}'::text[])$$, 'drawings bucket is private, 5 MB a file, images only');

-- as O
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select create_estimate('First', '00000000-0000-0000-0000-0000000000c1');
select create_estimate('Tpl', null, null, null, true);
select id as e1 from estimates where title = 'First' \gset
select id as tpl from estimates where title = 'Tpl' \gset

select throws_ok(format($$select add_sheet('00000000-0000-0000-0000-0000000005a1', %L, 'Set A.pdf', 5000000000, 3, 1, 'E-101', '{0,0,3456,2592}', 0, 1, %L)$$, :'e1', :'img'),
                 'sheet images not uploaded');
select lives_ok(format($$insert into storage.objects (bucket_id, name) values ('drawings', %L)$$, :'e1' || '/00000000-0000-0000-0000-0000000005a1/0/0_0'),
                'office can store a sheet image');
select is(add_sheet('00000000-0000-0000-0000-0000000005a1', :'e1', 'Set A.pdf', 5000000000, 3, 1, 'E-101', '{0,0,3456,2592}', 0, 1, :'img'),
          '00000000-0000-0000-0000-0000000005a1'::uuid, 'the first sheet of a file creates its drawing');
select results_eq(format($$select file_name, size_bytes, page_count from takeoff_drawings where estimate_id = %L$$, :'e1'),
                  $$values ('Set A.pdf', 5000000000::bigint, 3)$$,
                  'the drawing is the source file''s name, size and page count; a 5 GB file is only a number here');
select results_eq($$select page_no, name, rotation::int, page_box, page_rotate::int, user_unit, images->>'tile' from takeoff_sheets where id = '00000000-0000-0000-0000-0000000005a1'$$,
                  $$values (1, 'E-101', 0, '{0,0,3456,2592}'::numeric[], 0, 1::numeric, '1024')$$, 'a sheet keeps its page number, page box, rotation and image levels');
select is(add_sheet('00000000-0000-0000-0000-0000000005a1', :'e1', 'Set A.pdf', 5000000000, 3, 1, 'E-101', '{0,0,3456,2592}', 0, 1, :'img'),
          '00000000-0000-0000-0000-0000000005a1'::uuid, 'importing the same sheet again changes nothing');
insert into storage.objects (bucket_id, name) values
  ('drawings', :'e1' || '/00000000-0000-0000-0000-0000000005a2/0/0_0'),
  ('drawings', :'e1' || '/00000000-0000-0000-0000-0000000005a9/0/0_0');
select is(add_sheet('00000000-0000-0000-0000-0000000005a2', :'e1', 'Set A.pdf', 5000000000, 3, 3, 'E-103', '{0,0,3456,2592}', 0, 1, :'img'),
          '00000000-0000-0000-0000-0000000005a2'::uuid, 'a sheet added later joins the same drawing');
select is(add_sheet('00000000-0000-0000-0000-0000000005a9', :'e1', 'Set A.pdf', 5000000000, 3, 3, 'E-103', '{0,0,3456,2592}', 0, 1, :'img'),
          '00000000-0000-0000-0000-0000000005a2'::uuid, 'a page already imported keeps its sheet');
select is((select count(*)::int from takeoff_drawings where estimate_id = :'e1'), 1);
select is((select count(*)::int from takeoff_sheets), 2, 'two pages of three were imported, and only those are sheets');
select throws_ok(format($$select add_sheet('00000000-0000-0000-0000-0000000005a9', %L, 'Set A.pdf', 5000000000, 3, 4, 'x', '{0,0,3456,2592}', 0, 1, %L)$$, :'e1', :'img'),
                 'page out of range');
select throws_ok(format($$select add_sheet(gen_random_uuid(), %L, 'x.pdf', 1, 1, 1, 'a', '{0,0,1,1}', 0, 1, %L)$$, :'tpl', :'img'), 'templates have no drawings');
select throws_ok(format($$select add_sheet(gen_random_uuid(), gen_random_uuid(), 'x.pdf', 1, 1, 1, 'a', '{0,0,1,1}', 0, 1, %L)$$, :'img'), 'estimate not found');
select lives_ok($$update takeoff_sheets set rotation = 90 where id = '00000000-0000-0000-0000-0000000005a1'$$, 'a sheet can be turned');
select throws_ok($$update takeoff_sheets set name = 'x' where id = '00000000-0000-0000-0000-0000000005a1'$$, '42501', null, 'a sheet cannot be renamed');
select throws_ok($$update takeoff_sheets set rotation = 45 where id = '00000000-0000-0000-0000-0000000005a1'$$, '23514');
select throws_ok($$update takeoff_sheets set page_box = '{0,0,1,1}' where id = '00000000-0000-0000-0000-0000000005a1'$$, '42501', null,
                 'only rotation can change: the page geometry is what the marks are measured in');
select throws_ok($$delete from takeoff_sheets where id = '00000000-0000-0000-0000-0000000005a1'$$, '42501', null, 'a sheet goes only with its drawing');
select throws_ok(format($$update takeoff_drawings set file_name = 'y' where estimate_id = %L$$, :'e1'), '42501');

-- as T
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select is_empty('select * from takeoff_drawings');
select is_empty('select * from takeoff_sheets');
select is_empty($$select * from storage.objects where bucket_id = 'drawings'$$, 'a tech cannot see sheet images');
select throws_ok($$insert into storage.objects (bucket_id, name) values ('drawings', 'x/y/0/0_0')$$, '42501');
select throws_ok(format($$select add_sheet('00000000-0000-0000-0000-0000000005a9', %L, 'Set A.pdf', 5000000000, 3, 2, 'E-102', '{0,0,3456,2592}', 0, 1, %L)$$, :'e1', :'img'),
                 '42501');

-- as anon
set local role anon;
select is_empty($$select * from storage.objects where bucket_id = 'drawings'$$, 'no anonymous access to sheet images');

reset role;
select * from finish();
rollback;
