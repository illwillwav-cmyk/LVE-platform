-- Stage 3b review: site rows stamped by the database, crew site access only through an active job, a project link
-- that knows its phases, and no blank jobber_id.

-- 1. A site note's time, and a site file's time, size and type, are the database's. The size and type are read from
-- the object, which is uploaded before its row; a row whose object the writer cannot read is refused.
create function private.stamp_site_note() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  new.created_at := now();
  return new;
end $$;
revoke execute on function private.stamp_site_note() from public, anon;
create trigger site_notes_stamp_time before insert on public.site_notes
  for each row execute function private.stamp_site_note();

create function private.stamp_site_file() returns trigger
language plpgsql security invoker set search_path = '' as $$
declare
  v_meta jsonb;
begin
  select coalesce(o.metadata, '{}') into v_meta from storage.objects o where o.bucket_id = 'job-files' and o.name = new.storage_path;
  if not found then raise exception 'upload the file before its row' using errcode = '42501'; end if;
  new.created_at := now();
  new.size_bytes := coalesce((v_meta->>'size')::bigint, 0);
  new.mime_type := nullif(v_meta->>'mimetype', '');
  return new;
end $$;
revoke execute on function private.stamp_site_file() from public, anon;
create trigger site_files_stamp before insert on public.site_files
  for each row execute function private.stamp_site_file();

-- 2. The crew reaches a site only through an active job there: a tech on it, or a supervisor (who leads every active
-- job). A complete or cancelled job closes the site to them; the office is unchanged.
--
-- leads_job reads jobs past RLS. Under RLS a supervisor reading any complete job that someone else is on looped:
-- jobs_select -> is_on_job -> task_assignees_select -> leads_job -> jobs_select -> ... (stack depth exceeded), so the
-- supervisor's jobs list and site notes failed. It answers only "is the caller a supervisor and is this job active",
-- which a supervisor can read anyway and anyone else gets false for.
create or replace function private.leads_job(p_job_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_supervisor() and exists (select 1 from public.jobs where id = p_job_id and status = 'active')
$$;
create or replace function private.can_see_site(p_property_id uuid) returns boolean
language sql stable security invoker set search_path = '' as $$
  select exists (select 1 from public.jobs j where j.property_id = p_property_id and j.status = 'active'
                 and (private.is_on_job(j.id) or private.leads_job(j.id)))
$$;
drop policy site_files_tech_upload on storage.objects;
create policy site_files_tech_upload on storage.objects for insert to authenticated with check (
  bucket_id = 'job-files'
  and (storage.foldername(objects.name))[1] = 'sites'
  and (storage.foldername(objects.name))[3] = 'crew'
  and (storage.foldername(objects.name))[4] = auth.uid()::text
  and exists (select 1 from public.jobs j where j.property_id::text = (storage.foldername(objects.name))[2]
              and private.can_see_site(j.property_id)));
-- and reads it back, so stamp_site_file can take its size and type before the row exists (the same test as the upload)
create policy site_files_own_object on storage.objects for select to authenticated using (
  bucket_id = 'job-files'
  and (storage.foldername(objects.name))[1] = 'sites'
  and (storage.foldername(objects.name))[3] = 'crew'
  and (storage.foldername(objects.name))[4] = auth.uid()::text
  and exists (select 1 from public.jobs j where j.property_id::text = (storage.foldername(objects.name))[2]
              and private.can_see_site(j.property_id)));

-- 3 and 4. A project link records the phases it was sent with.
alter table public.proposals add column phase_ids uuid[] null;
-- links already out: their phases, by the phase numbers in the snapshot
update public.proposals pr set phase_ids = (
  select array_agg(e.id) from jsonb_array_elements(pr.snapshot->'phases') x
  join public.estimates e on e.phase_no = (x->>'phaseNo')::int
    and e.parent_estimate_id = (select v.estimate_id from public.estimate_versions v where v.id = pr.version_id))
  where pr.sent_at is not null and jsonb_typeof(pr.snapshot->'phases') = 'array';

create or replace function public.publish_project_proposal(p_project_id uuid, p_phase_ids uuid[], p_token text, p_snapshot jsonb) returns void
language plpgsql security invoker set search_path = '' as $$
declare
  v_project public.estimates;
  v_locked boolean;
begin
  if not private.is_office() then raise exception 'office only' using errcode = '42501'; end if;
  if p_token is null or length(p_token) < 40 then raise exception 'token is too short'; end if;
  -- lock order: the project row before any phase row
  select * into v_project from public.estimates where id = p_project_id for update;
  if not found or not v_project.is_project then raise exception 'project not found'; end if;
  select locked_at is not null into v_locked from public.estimate_versions where id = v_project.current_version_id;
  if v_locked then raise exception 'cannot publish a locked version'; end if;
  -- open phases: as accept_project_to_jobs reads them
  if not exists (select 1 from public.estimates where parent_estimate_id = p_project_id
                 and status in ('draft', 'sent', 'viewed')) then
    raise exception 'project has no open phase';
  end if;
  -- the snapshot was built from exactly this list
  if exists (
    with given as (select unnest(p_phase_ids) as id),
         open as (select id from public.estimates where parent_estimate_id = p_project_id
                  and status in ('draft', 'sent', 'viewed'))
    (select id from given except select id from open) union all (select id from open except select id from given)
  ) then
    raise exception 'phases do not match the project''s open phases';
  end if;
  if exists (select 1 from public.estimates where parent_estimate_id = p_project_id
             and status in ('draft', 'sent', 'viewed') and customer_id <> v_project.customer_id) then
    raise exception 'a phase has a different customer from the project';
  end if;

  update public.proposals set token = p_token, snapshot = p_snapshot, sent_at = now(), phase_ids = p_phase_ids
    where version_id = v_project.current_version_id;
  if not found then raise exception 'proposal not found'; end if;
  update public.estimate_versions set locked_at = now() where id = v_project.current_version_id;
  -- a phase already locked (sent on its own earlier) is included as it stands
  update public.estimate_versions v set locked_at = now()
    from public.estimates e
    where e.parent_estimate_id = p_project_id and e.status in ('draft', 'sent', 'viewed')
      and v.id = e.current_version_id and v.locked_at is null;
  update public.estimates set status = 'sent'
    where parent_estimate_id = p_project_id and status = 'draft';
  update public.estimates set status = 'sent' where id = p_project_id;
end $$;

-- 3. Opening a project link moves its Sent phases to Viewed too (the pipeline counts phases), while the link is current.
create or replace function public.mark_proposal_viewed(p_token text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_version uuid;
  v_phases uuid[];
begin
  update public.proposals set view_count = view_count + 1, first_viewed_at = coalesce(first_viewed_at, now())
    where token = p_token and sent_at is not null
      and exists (select 1 from public.estimate_versions v where v.id = version_id and v.locked_at is not null)
    returning version_id, phase_ids into v_version, v_phases;
  if v_version is null then return; end if;
  -- a view only ever moves Sent to Viewed, and only on the current version
  update public.estimates set status = 'viewed' where current_version_id = v_version and status = 'sent';
  if found then
    update public.estimates set status = 'viewed' where id = any(v_phases) and status = 'sent';
  end if;
end $$;

-- 4. Revising a phase withdraws the project link only when the phase is in it.
create or replace function public.revise_estimate(p_estimate_id uuid) returns uuid
language plpgsql security invoker set search_path = '' as $$
declare
  v_current public.estimate_versions;
  v_new uuid;
  v_project uuid;
begin
  if not private.is_office() then raise exception 'office only' using errcode = '42501'; end if;
  -- a phase's parent never changes, so it is read unlocked
  select parent_estimate_id into v_project from public.estimates where id = p_estimate_id;
  if v_project is not null and exists (
       select 1 from public.estimates e join public.proposals pr on pr.version_id = e.current_version_id
       where e.id = v_project and e.status in ('sent', 'viewed') and p_estimate_id = any(pr.phase_ids)) then
    perform public.revise_estimate(v_project);
  end if;

  select v.* into v_current from public.estimates e join public.estimate_versions v on v.id = e.current_version_id
    where e.id = p_estimate_id;
  if not found then raise exception 'estimate not found'; end if;
  if v_current.locked_at is null then raise exception 'current version is not locked'; end if;

  v_new := private.copy_version(v_current.id, p_estimate_id, v_current.version_no + 1);
  insert into public.proposals (version_id, price_display, options, scope, inclusions, exclusions, terms)
    select v_new, price_display, options, scope, inclusions, exclusions, terms from public.proposals where version_id = v_current.id;
  update public.estimates
    set current_version_id = v_new, status = 'draft', accepted_alternate_ids = '{}', accepted_at = null
    where id = p_estimate_id;
  return v_new;
end $$;

-- 5. A blank jobber_id (the old column default) read as a Jobber row: archived by a sync, labelled From Jobber.
-- Any there are become local, and none is written again.
update public.customers set jobber_id = 'local:' || id::text where jobber_id = '';
update public.properties set jobber_id = 'local:' || id::text where jobber_id = '';
alter table public.customers add constraint customers_jobber_id_not_blank check (jobber_id <> '');
alter table public.properties add constraint properties_jobber_id_not_blank check (jobber_id <> '');
