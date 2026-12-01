-- Stage 4 hardening after the security review (supabase/tests/26_field_hardening.test.sql).

-- A supervisor leads ACTIVE jobs only. On a complete job they can still see (they are on it), but only as crew:
-- every supervisor arm below asks this instead of is_supervisor() and can_see_job().
create function private.leads_job(p_job_id uuid) returns boolean
language sql stable security invoker set search_path = '' as $$
  select private.is_supervisor() and exists (select 1 from public.jobs where id = p_job_id and status = 'active')
$$;
revoke execute on function private.leads_job(uuid) from public, anon;
grant execute on function private.leads_job(uuid) to authenticated;

drop policy tasks_select on public.tasks;
create policy tasks_select on public.tasks for select to authenticated using (
  private.is_office() or (private.is_assigned(id) and private.can_see_job(job_id)) or private.leads_job(job_id));
drop policy tasks_insert on public.tasks;
create policy tasks_insert on public.tasks for insert to authenticated
  with check (private.is_office() or (private.leads_job(job_id) and section_id is null));
drop policy tasks_update on public.tasks;
create policy tasks_update on public.tasks for update to authenticated
  using (private.is_office() or (private.is_assigned(id) and private.can_see_job(job_id)) or private.leads_job(job_id))
  with check (private.is_office() or (private.is_assigned(id) and private.can_see_job(job_id)) or private.leads_job(job_id));

drop policy task_assignees_select on public.task_assignees;
create policy task_assignees_select on public.task_assignees for select to authenticated
  using (private.is_office() or user_id = auth.uid() or private.leads_job(job_id));
drop policy task_assignees_insert on public.task_assignees;
create policy task_assignees_insert on public.task_assignees for insert to authenticated
  with check (private.is_office() or private.leads_job(job_id));
drop policy task_assignees_delete on public.task_assignees;
create policy task_assignees_delete on public.task_assignees for delete to authenticated
  using (private.is_office() or private.leads_job(job_id));

drop policy daily_reports_select on public.daily_reports;
create policy daily_reports_select on public.daily_reports for select to authenticated
  using (private.is_office() or author_id = auth.uid() or private.leads_job(job_id));
drop policy time_entries_select on public.time_entries;
create policy time_entries_select on public.time_entries for select to authenticated
  using (private.is_office() or user_id = auth.uid() or private.leads_job(job_id));
drop policy material_requests_select on public.material_requests;
create policy material_requests_select on public.material_requests for select to authenticated
  using (private.is_office() or author_id = auth.uid() or private.leads_job(job_id));

-- Checking in and asking for material: only on a job you are on, supervisors included (the owner's default).
-- For a tech is_on_job adds nothing (can_see_job already needs it).
drop policy time_entries_insert on public.time_entries;
create policy time_entries_insert on public.time_entries for insert to authenticated with check (
  private.is_office()
  or (user_id = auth.uid() and private.is_on_job(job_id) and private.can_see_job(job_id)
      and (task_id is null or private.is_assigned(task_id))));
drop policy material_requests_insert on public.material_requests;
create policy material_requests_insert on public.material_requests for insert to authenticated with check (
  author_id = auth.uid() and private.can_see_job(job_id) and (private.is_office() or private.is_on_job(job_id))
  and status = 'requested' and status_note = '' and status_changed_at is null and status_changed_by_name = '');

drop policy job_files_select on public.job_files;
create policy job_files_select on public.job_files for select to authenticated using (
  private.is_office()
  or (kind = 'print' and private.can_see_job(job_id))
  or (kind = 'photo' and job_note_id is null and roadblock_id is null and task_id is null and uploaded_by = auth.uid())
  or (kind = 'photo' and job_note_id is not null and private.can_see_job(job_id))
  or (kind = 'photo' and roadblock_id is not null and exists (select 1 from public.roadblocks b where b.id = roadblock_id))
  or (kind = 'photo' and task_id is not null and private.is_assigned(task_id) and private.can_see_job(job_id))
  or (private.leads_job(job_id) and kind <> 'office'));
drop policy job_files_tech_photo on public.job_files;
create policy job_files_tech_photo on public.job_files for insert to authenticated with check (
  kind = 'photo' and uploaded_by = auth.uid() and private.can_see_job(job_id)
  and storage_path like job_id::text || '/reports/' || auth.uid()::text || '/'
        || coalesce(daily_report_id, job_note_id, material_request_id, roadblock_id, task_id)::text || '/%'
  and (exists (select 1 from public.daily_reports r
               where r.id = daily_report_id and r.author_id = auth.uid() and r.job_id = job_files.job_id)
    or exists (select 1 from public.job_notes n
               where n.id = job_note_id and n.author_id = auth.uid() and n.job_id = job_files.job_id)
    or exists (select 1 from public.material_requests m
               where m.id = material_request_id and m.author_id = auth.uid() and m.job_id = job_files.job_id)
    or exists (select 1 from public.roadblocks b
               where b.id = roadblock_id and b.author_id = auth.uid() and b.job_id = job_files.job_id)
    or (task_id is not null and exists (select 1 from public.tasks t where t.id = task_id and t.job_id = job_files.job_id)
        and (private.is_assigned(task_id) or private.leads_job(job_id)))));

drop policy roadblocks_select on public.roadblocks;
create policy roadblocks_select on public.roadblocks for select to authenticated using (
  private.is_office()
  or (private.can_see_job(job_id) and (kind = 'problem' or author_id = auth.uid()))
  or private.leads_job(job_id));
drop policy roadblocks_insert on public.roadblocks;
create policy roadblocks_insert on public.roadblocks for insert to authenticated with check (
  author_id = auth.uid() and private.can_see_job(job_id)
  and (task_id is null or private.is_assigned(task_id) or private.is_office() or private.leads_job(job_id))
  and (material_request_id is null
       or exists (select 1 from public.material_requests m where m.id = material_request_id and m.author_id = auth.uid())));
drop policy roadblocks_update on public.roadblocks;
create policy roadblocks_update on public.roadblocks for update to authenticated
  using (private.is_office() or private.leads_job(job_id))
  with check (private.is_office() or private.leads_job(job_id));

-- the crew arm now also needs the job visible: a cancelled job hides its task guides like its tasks
drop policy task_guides_select on public.task_guides;
create policy task_guides_select on public.task_guides for select to authenticated using (
  private.is_office() or (private.is_assigned(task_id) and private.can_see_job(job_id)) or private.leads_job(job_id));
drop policy task_guides_insert on public.task_guides;
create policy task_guides_insert on public.task_guides for insert to authenticated with check (
  (private.is_office() or private.leads_job(job_id))
  and exists (select 1 from public.guides g where g.id = guide_id and g.published_revision_id is not null));
drop policy task_guides_update on public.task_guides;
create policy task_guides_update on public.task_guides for update to authenticated
  using (private.is_office() or private.leads_job(job_id))
  with check (private.is_office() or private.leads_job(job_id));
drop policy task_guides_delete on public.task_guides;
create policy task_guides_delete on public.task_guides for delete to authenticated
  using (private.is_office() or private.leads_job(job_id));

-- 20261115120000_blocked_by_leads.sql's body; the supervisor branch is for jobs they lead, else the tech rules apply
create or replace function private.guard_task_update() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if not private.is_office() and private.leads_job(old.job_id) then
    if (new.id, new.created_at, new.job_id, new.section_id, new.created_by)
       is distinct from (old.id, old.created_at, old.job_id, old.section_id, old.created_by) then
      raise exception 'a task''s job, section and maker are not changed' using errcode = '42501';
    end if;
    return new;
  end if;
  if not private.is_office() then
    if to_jsonb(new) - 'status' is distinct from to_jsonb(old) - 'status' then
      raise exception 'techs can only change a task''s status' using errcode = '42501';
    end if;
    if old.status = 'done' then
      raise exception 'this task is done' using errcode = '42501';
    end if;
    if new.status not in ('in_progress', 'blocked', 'review') then
      raise exception 'techs can only set In progress, Blocked or Ready for review' using errcode = '42501';
    end if;
    -- a tech cannot see every roadblock on the task (another tech's material one), so this does not ask whether one is open
    if old.status = 'blocked' and new.status <> 'blocked' then
      raise exception 'the office or a supervisor takes a task out of Blocked' using errcode = '42501';
    end if;
    if new.requires_photo and new.status = 'review' and old.status <> 'review'
       and not exists (select 1 from public.job_files f
                       where f.task_id = new.id and f.kind = 'photo'
                         and exists (select 1 from storage.objects o
                                     where o.bucket_id = 'job-files' and o.name = f.storage_path)) then
      raise exception 'add a photo to this task first' using errcode = '23514';
    end if;
  end if;
  return new;
end $$;

-- A task's maker is whoever made it, office included. A migration or the service role (no auth.uid()) keeps its value.
create function private.stamp_task_maker() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if auth.uid() is not null then
    new.created_by := auth.uid();
  end if;
  return new;
end $$;
revoke execute on function private.stamp_task_maker() from public, anon;
create trigger tasks_stamp_maker before insert on public.tasks
  for each row execute function private.stamp_task_maker();

-- Guide files: a row names an upload in the caller's own folder (guides/<guide>/<uid>/...), or, for a version,
-- a file of this guide's published history (start_guide_revision copies those). Never someone else's unpublished upload.
drop policy guide_files_insert on public.guide_files;
create policy guide_files_insert on public.guide_files for insert to authenticated with check (
  uploaded_by = auth.uid() and storage_path like 'guides/' || guide_id::text || '/%'
  and exists (select 1 from public.guide_revisions r where r.id = revision_id and r.guide_id = guide_files.guide_id
              and r.author_id = auth.uid() and r.status in ('draft', 'sent_back')));
-- A trigger, not the policy: a policy on guide_files cannot query guide_files (recursion), and no definer function
-- is added (13_tech_wall). The caller's RLS shows every published file, so the lookup sees what it needs.
create function private.guard_guide_file_path() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if auth.uid() is not null
     and new.storage_path not like 'guides/' || new.guide_id::text || '/' || auth.uid()::text || '/%'
     and not exists (select 1 from public.guide_files f join public.guide_revisions p on p.id = f.revision_id
                     where f.guide_id = new.guide_id and f.storage_path = new.storage_path
                       and p.status in ('published', 'superseded')) then
    raise exception 'a file row names your own upload or a published file of this guide' using errcode = '42501';
  end if;
  return new;
end $$;
revoke execute on function private.guard_guide_file_path() from public, anon;
create trigger guide_files_path_guard before insert on public.guide_files
  for each row execute function private.guard_guide_file_path();
drop policy guide_files_insert_review on public.guide_files;
create policy guide_files_insert_review on public.guide_files for insert to authenticated with check (
  uploaded_by = auth.uid() and step_id is null
  and storage_path like 'guides/' || guide_id::text || '/' || auth.uid()::text || '/%'
  and exists (select 1 from public.guide_reviews v where v.id = review_id and v.guide_id = guide_files.guide_id
              and v.author_id = auth.uid()));
drop policy guide_files_insert_comment on public.guide_files;
create policy guide_files_insert_comment on public.guide_files for insert to authenticated with check (
  uploaded_by = auth.uid() and step_id is null
  and storage_path like 'guides/' || guide_id::text || '/' || auth.uid()::text || '/%'
  and exists (select 1 from public.guide_comments c where c.id = comment_id and c.guide_id = guide_files.guide_id
              and c.author_id = auth.uid()));
-- the object itself goes in the uploader's own folder too
drop policy guide_files_upload on storage.objects;
create policy guide_files_upload on storage.objects for insert to authenticated with check (
  bucket_id = 'guide-files' and (storage.foldername(objects.name))[1] = 'guides'
  and (storage.foldername(objects.name))[3] = auth.uid()::text
  and exists (select 1 from public.guides g where g.id::text = (storage.foldername(objects.name))[2]));

-- a draft opens only on a guide the caller can see
drop policy guide_revisions_insert on public.guide_revisions;
create policy guide_revisions_insert on public.guide_revisions for insert to authenticated with check (
  author_id = auth.uid() and status = 'draft' and submitted_at is null and decided_at is null
  and published_at is null and decided_by_name = '' and decision_note = ''
  and exists (select 1 from public.guides g where g.id = guide_id));

-- A resolution is typed by a lead and read by the tech: no dollar figures, like the guide texts.
alter table public.roadblocks add constraint roadblocks_resolution_no_price check (resolution_note !~ '\$\s*[0-9]');
-- 20261115030000_roadblocks.sql's body; a decline whose note has a price says "Declined" alone, so it still goes through
create or replace function private.resolve_material_roadblock() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if new.status in ('delivered', 'declined') and old.status is distinct from new.status then
    update public.roadblocks set status = 'resolved',
      resolution_note = case
        when new.status = 'delivered' then 'Material delivered'
        when new.status_note ~ '\$\s*[0-9]' then 'Declined'
        else 'Declined: ' || new.status_note end
      where material_request_id = new.id and status = 'open';
  end if;
  return null;
end $$;

-- A tech's "I raised this roadblock" notice names that roadblock's own job (and its request, if any), and is sent once.
create unique index notifications_one_raised_per_roadblock on public.notifications (roadblock_id)
  where kind = 'roadblock_raised';
drop policy notifications_insert on public.notifications;
create policy notifications_insert on public.notifications for insert to authenticated with check (
  actor_id = auth.uid() and (private.is_office() or private.is_supervisor()
    or (to_leads and kind = 'roadblock_raised' and guide_id is null and guide_revision_id is null and guide_review_id is null
        and exists (select 1 from public.roadblocks r
                    where r.id = roadblock_id and r.author_id = auth.uid() and r.job_id = notifications.job_id
                      and (notifications.material_request_id is null or notifications.material_request_id = r.material_request_id)))
    or (to_leads and kind = 'guide_submitted'
        and exists (select 1 from public.guide_revisions g
                    where g.id = guide_revision_id and g.guide_id = notifications.guide_id and g.author_id = auth.uid() and g.status = 'submitted'))
    or (to_leads and kind = 'guide_review_requested'
        and exists (select 1 from public.guide_reviews v
                    where v.id = guide_review_id and v.guide_id = notifications.guide_id and v.author_id = auth.uid()))));
