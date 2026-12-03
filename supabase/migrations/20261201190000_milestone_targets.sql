-- Smart Gantt (spec 2026-12-01 §2): a milestone's target dates, set by the office dragging its planned bar.
-- Everything else on the Gantt is derived in lib/gantt.ts from visits, tasks, progress and time entries.
alter table public.job_milestones
  add column target_start date null,
  add column target_end date null,
  add constraint job_milestones_target_order check (target_end is null or target_start is null or target_end >= target_start);

-- Supervisors (leads) still add, rename and reorder milestones; only the office sets the targets.
create function private.guard_milestone_targets() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if not private.is_office()
     and (new.target_start is distinct from case when tg_op = 'UPDATE' then old.target_start end
          or new.target_end is distinct from case when tg_op = 'UPDATE' then old.target_end end) then
    raise exception 'Only the office sets a milestone''s target dates' using errcode = '42501';
  end if;
  return new;
end $$;
revoke execute on function private.guard_milestone_targets() from public, anon;
create trigger job_milestones_guard_targets before insert or update on public.job_milestones
  for each row execute function private.guard_milestone_targets();
