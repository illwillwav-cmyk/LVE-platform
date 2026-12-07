-- Field rules (spec section 7), phase 1 migration B: one row the field and office screens read, the office edits with
-- "Change company settings", every change recorded. Defaults are today's literals: new visits 08:00 to 16:00 (the visit
-- dialog and the board's quick drop), overtime after 40 hours a week, no check-in distance flag, no GC daily logs.

create table public.field_rules (
  id boolean primary key default true check (id),
  workday_starts time not null default '08:00',
  workday_ends time not null default '16:00',
  overtime_after_hours numeric not null default 40 check (overtime_after_hours between 1 and 80),
  checkin_flag_ft integer check (checkin_flag_ft between 100 and 5280),   -- null: don't flag
  new_jobs_gc_daily_logs boolean not null default false,
  updated_at timestamptz not null default now(),
  constraint field_rules_workday check (workday_ends > workday_starts)
);
insert into public.field_rules default values;

alter table public.field_rules enable row level security;
revoke all on public.field_rules from public, anon, authenticated;
grant select, update on public.field_rules to authenticated;
grant select, update on public.field_rules to service_role;
-- No money here: every signed-in person reads it (new-visit times, the field screens).
create policy field_rules_select on public.field_rules for select to authenticated using (true);
create policy field_rules_update on public.field_rules for update to authenticated
  using (private.is_office() and (select private.can('settings.edit')))
  with check (private.is_office() and (select private.can('settings.edit')));

-- Every change goes into the settings history (definer: the browser has no insert on it).
create function private.audit_field_rules() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  new.updated_at := now();
  insert into public.settings_audit (area, actor_id, actor_name, old, new)
  values ('field_rules', auth.uid(), coalesce((select full_name from public.profiles where id = auth.uid()), ''),
          to_jsonb(old) - 'id' - 'updated_at', to_jsonb(new) - 'id' - 'updated_at');
  return new;
end $$;
revoke execute on function private.audit_field_rules() from public, anon, authenticated;
create trigger field_rules_audit before update on public.field_rules
  for each row when (old is distinct from new) execute function private.audit_field_rules();

-- "Only if job has a GC req needed. Add that to job starts" (owner, Dec 6): the daily-log build shows its tab and
-- reminders only when this is on. A new job starts from the field rule; the office can change it per job.
alter table public.jobs add column gc_daily_logs boolean not null default false;
create function private.job_gc_daily_logs_default() returns trigger language plpgsql set search_path = '' as $$
begin
  new.gc_daily_logs := new.gc_daily_logs or coalesce((select new_jobs_gc_daily_logs from public.field_rules), false);
  return new;
end $$;
revoke execute on function private.job_gc_daily_logs_default() from public, anon, authenticated;
create trigger jobs_gc_daily_logs_default before insert on public.jobs
  for each row execute function private.job_gc_daily_logs_default();
