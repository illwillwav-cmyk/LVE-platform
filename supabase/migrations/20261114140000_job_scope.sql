alter table public.jobs add column scope_of_work text not null default '';

-- Copied once, when the job row is made, from the proposal on the version the job is frozen on: the scope text and nothing
-- else of the proposal. A trigger, not an edit to create_job: that function is built and committed, and this also covers any
-- later writer of jobs (the sites plan's whole-project acceptance calls create_job; e-sign will). Whatever the insert sent
-- for the column is overwritten. Security invoker: only the office inserts jobs (jobs_insert) and the office reads proposals.
create function private.stamp_job_scope() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  new.scope_of_work := coalesce((select p.scope from public.proposals p where p.version_id = new.baseline_version_id), '');
  return new;
end $$;
revoke execute on function private.stamp_job_scope() from public, anon;
create trigger jobs_stamp_scope before insert on public.jobs
  for each row execute function private.stamp_job_scope();

-- jobs that exist already get the same copy, once
update public.jobs j set scope_of_work = p.scope
  from public.proposals p where p.version_id = j.baseline_version_id and p.scope <> '';
