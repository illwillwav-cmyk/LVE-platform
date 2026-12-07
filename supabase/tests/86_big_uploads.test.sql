begin;
create extension if not exists pgtap with schema extensions;
select plan(2);

-- Plans can be gigabytes: both file buckets take 5 GB a file.
select is((select file_size_limit from storage.buckets where id = 'job-files'), 5368709120::bigint, 'job-files takes 5 GB a file');
select is((select file_size_limit from storage.buckets where id = 'guide-files'), 5368709120::bigint, 'guide-files takes 5 GB a file');

select * from finish();
rollback;
