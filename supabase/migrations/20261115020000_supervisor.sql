-- Stage 4: the field supervisor. Reads every active job, its tasks and every priced table; changes and adds tasks
-- and assignments; writes no price and no office admin.

-- security definer for the same reason as is_office: profiles_select calls it. Like is_office since
-- 20261115000200_removed_access, a removed (banned) person's unexpired token keeps no supervisor rights.
create function private.is_supervisor() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles p join auth.users u on u.id = p.id
                 where p.id = auth.uid() and p.role = 'supervisor' and (u.banned_until is null or u.banned_until <= now()))
$$;
create function private.can_see_prices() returns boolean
language sql stable security invoker set search_path = '' as $$ select private.is_office() or private.is_supervisor() $$;
revoke execute on function private.is_supervisor(), private.can_see_prices() from public, anon;
grant execute on function private.is_supervisor(), private.can_see_prices() to authenticated;

-- The price arm: select only, one new policy per priced table; the office policies are untouched.
-- Not jobber_connection: it has no policy at all and stays so.
create policy estimates_select_prices on public.estimates for select to authenticated using (private.can_see_prices());
create policy estimate_versions_select_prices on public.estimate_versions for select to authenticated using (private.can_see_prices());
create policy estimate_labour_rates_select_prices on public.estimate_labour_rates for select to authenticated using (private.can_see_prices());
create policy estimate_sections_select_prices on public.estimate_sections for select to authenticated using (private.can_see_prices());
create policy estimate_lines_select_prices on public.estimate_lines for select to authenticated using (private.can_see_prices());
create policy estimate_line_components_select_prices on public.estimate_line_components for select to authenticated using (private.can_see_prices());
create policy proposals_select_prices on public.proposals for select to authenticated using (private.can_see_prices());
create policy job_baseline_select_prices on public.job_baseline for select to authenticated using (private.can_see_prices());
create policy items_select_prices on public.items for select to authenticated using (private.can_see_prices());
create policy assemblies_select_prices on public.assemblies for select to authenticated using (private.can_see_prices());
create policy assembly_items_select_prices on public.assembly_items for select to authenticated using (private.can_see_prices());
create policy labour_classes_select_prices on public.labour_classes for select to authenticated using (private.can_see_prices());
create policy customers_select_prices on public.customers for select to authenticated using (private.can_see_prices());
create policy properties_select_prices on public.properties for select to authenticated using (private.can_see_prices());
create policy company_settings_select_prices on public.company_settings for select to authenticated using (private.can_see_prices());
create policy time_entry_changes_select_prices on public.time_entry_changes for select to authenticated using (private.can_see_prices());

-- every person, so a supervisor can assign them
drop policy profiles_select on public.profiles;
create policy profiles_select on public.profiles for select to authenticated
  using (id = auth.uid() or private.can_see_prices());

-- every active job; complete and cancelled jobs stay with the office. Must not call can_see_job (recursion).
drop policy jobs_select on public.jobs;
create policy jobs_select on public.jobs for select to authenticated
  using (private.is_office() or (status = 'active' and private.is_supervisor())
         or (status <> 'cancelled' and private.is_on_job(id)));

-- tasks: the crew arms as in 20261115000100_cancelled_job_tasks.sql, plus the supervisor on a job they can see.
-- A supervisor adds only hand-added tasks (a section's task carries its budget); tasks_delete is not touched.
drop policy tasks_select on public.tasks;
create policy tasks_select on public.tasks for select to authenticated
  using (private.is_office() or (private.is_assigned(id) and private.can_see_job(job_id))
         or (private.is_supervisor() and private.can_see_job(job_id)));
drop policy tasks_insert on public.tasks;
create policy tasks_insert on public.tasks for insert to authenticated
  with check (private.is_office() or (private.is_supervisor() and private.can_see_job(job_id) and section_id is null));
-- tasks_tech_guard limits a tech to the status column and freezes a task's job, section and maker for a supervisor
drop policy tasks_update on public.tasks;
create policy tasks_update on public.tasks for update to authenticated
  using (private.is_office() or (private.is_assigned(id) and private.can_see_job(job_id))
         or (private.is_supervisor() and private.can_see_job(job_id)))
  with check (private.is_office() or (private.is_assigned(id) and private.can_see_job(job_id))
              or (private.is_supervisor() and private.can_see_job(job_id)));

drop policy task_assignees_select on public.task_assignees;
create policy task_assignees_select on public.task_assignees for select to authenticated
  using (private.is_office() or user_id = auth.uid() or (private.is_supervisor() and private.can_see_job(job_id)));
drop policy task_assignees_insert on public.task_assignees;
create policy task_assignees_insert on public.task_assignees for insert to authenticated
  with check (private.is_office() or (private.is_supervisor() and private.can_see_job(job_id)));
drop policy task_assignees_delete on public.task_assignees;
create policy task_assignees_delete on public.task_assignees for delete to authenticated
  using (private.is_office() or (private.is_supervisor() and private.can_see_job(job_id)));

drop policy daily_reports_select on public.daily_reports;
create policy daily_reports_select on public.daily_reports for select to authenticated
  using (private.is_office() or author_id = auth.uid() or (private.is_supervisor() and private.can_see_job(job_id)));
drop policy time_entries_select on public.time_entries;
create policy time_entries_select on public.time_entries for select to authenticated
  using (private.is_office() or user_id = auth.uid() or (private.is_supervisor() and private.can_see_job(job_id)));
drop policy material_requests_select on public.material_requests;
create policy material_requests_select on public.material_requests for select to authenticated
  using (private.is_office() or author_id = auth.uid() or (private.is_supervisor() and private.can_see_job(job_id)));

-- the field-log migration's text, plus every non-office file on a job the supervisor can see
drop policy job_files_select on public.job_files;
create policy job_files_select on public.job_files for select to authenticated using (
  private.is_office()
  or (kind = 'print' and private.can_see_job(job_id))
  or (kind = 'photo' and job_note_id is null and uploaded_by = auth.uid())
  or (kind = 'photo' and job_note_id is not null and private.can_see_job(job_id))
  or (private.is_supervisor() and kind <> 'office' and private.can_see_job(job_id)));

-- A deny-list for the supervisor, not an allow-list, on purpose: later columns (5a's start_date, milestone) are
-- theirs as the office's. The five frozen columns move a task between jobs or out of its section (which would
-- make a section task deletable) or rewrite who made it. The tech branch is the committed one, unchanged.
create or replace function private.guard_task_update() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if private.is_supervisor() and not private.is_office() then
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
  end if;
  return new;
end $$;
