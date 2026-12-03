begin;
create extension if not exists pgtap with schema extensions;
select plan(10);

-- 20261201070000_speed_indexes.sql: the indexes the app's common filters use exist.
select has_index('public', 'time_entries', 'time_entries_open_started_at_idx', 'open time entries by start');
select has_index('public', 'time_entries', 'time_entries_started_at_idx', 'time entries by start');
select has_index('public', 'estimates', 'estimates_property_id_idx', 'estimates by site');
select has_index('public', 'estimates', 'estimates_customer_id_idx', 'estimates by customer');
select has_index('public', 'estimates', 'estimates_created_at_idx', 'estimates newest first');
select has_index('public', 'jobs', 'jobs_status_idx', 'jobs by status');
select has_index('public', 'jobs', 'jobs_property_id_idx', 'jobs by site');
select has_index('public', 'jobs', 'jobs_customer_id_idx', 'jobs by customer');
select has_index('public', 'jobs', 'jobs_estimate_id_idx', 'jobs by estimate, any status');
select has_index('public', 'tasks', 'tasks_status_idx', 'tasks by status');

select * from finish();
rollback;
