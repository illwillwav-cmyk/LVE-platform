-- job_files.mime_type is nullable with no default, as the schema says: null means the type is not known.
alter table public.job_files alter column mime_type drop not null, alter column mime_type drop default;
update public.job_files set mime_type = null where mime_type = '';
