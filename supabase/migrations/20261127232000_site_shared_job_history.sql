-- Anyone on a job at a site (a tech on it, or its lead) also reads the prints, notes, daily reports and their photos
-- of every other job at that site, active or done; cancelled jobs stay hidden from the crew as before (owner, Nov 27).
-- The site is the job's property_id; the office can now set or change it on the job.

-- The site of a job the caller may not otherwise see: only the uuid, and null for a cancelled job.
create or replace function private.job_site(p_job_id uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select property_id from public.jobs where id = p_job_id and status <> 'cancelled'
$$;
revoke execute on function private.job_site(uuid) from public, anon;
grant execute on function private.job_site(uuid) to authenticated;

-- True when the caller is on (or leads) an active job at the same site as this job.
create or replace function private.shares_site(p_job_id uuid) returns boolean
language sql stable security invoker set search_path = '' as $$
  select coalesce(private.can_see_site(private.job_site(p_job_id)), false)
$$;
revoke execute on function private.shares_site(uuid) from public, anon;
grant execute on function private.shares_site(uuid) to authenticated;

drop policy job_notes_select on public.job_notes;
create policy job_notes_select on public.job_notes for select to authenticated
  using (private.is_office() or private.can_see_job(job_id) or private.shares_site(job_id));

drop policy daily_reports_select on public.daily_reports;
create policy daily_reports_select on public.daily_reports for select to authenticated
  using (private.is_office() or author_id = auth.uid() or private.leads_job(job_id) or private.shares_site(job_id));

drop policy job_files_select on public.job_files;
create policy job_files_select on public.job_files for select to authenticated using (
  private.is_office()
  or (kind = 'print' and private.can_see_job(job_id))
  or (kind = 'photo' and job_note_id is null and roadblock_id is null and task_id is null and uploaded_by = auth.uid())
  or (kind = 'photo' and job_note_id is not null and private.can_see_job(job_id))
  or (kind = 'photo' and roadblock_id is not null and exists (select 1 from public.roadblocks b where b.id = roadblock_id))
  or (kind = 'photo' and task_id is not null and private.is_assigned(task_id) and private.can_see_job(job_id))
  or (private.leads_job(job_id) and kind <> 'office')
  -- the site's other jobs: their prints, and the photos on their notes and daily reports
  or ((kind = 'print' or (kind = 'photo' and (job_note_id is not null or daily_report_id is not null)))
      and private.shares_site(job_id)));

-- The other jobs at this job's site, for the crew's "Other jobs at this site": crew-safe columns only (no money),
-- and only to someone who can see this job.
create or replace function public.site_other_jobs(p_job_id uuid)
returns table (id uuid, job_number int, phase_no int, title text, status public.job_status)
language sql stable security definer set search_path = '' as $$
  select o.id, o.job_number, o.phase_no, o.title, o.status
  from public.jobs j
  join public.jobs o on o.property_id = j.property_id and o.id <> j.id and o.status <> 'cancelled'
  where j.id = p_job_id and (private.is_office() or private.can_see_job(p_job_id))
  order by o.job_number desc, o.phase_no nulls first
$$;
revoke execute on function public.site_other_jobs(uuid) from public, anon;
grant execute on function public.site_other_jobs(uuid) to authenticated;
