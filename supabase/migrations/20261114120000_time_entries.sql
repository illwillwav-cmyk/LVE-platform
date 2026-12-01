-- Time on site: one row per visit, a start and an end. A tech table: NO rate, NO cost, no number column at all.
-- Job costing applies rates later, in office-only tables.

create extension if not exists btree_gist with schema extensions;   -- uuid "=" inside a gist exclusion constraint

create table public.time_entries (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  job_id uuid not null references public.jobs on delete cascade,
  user_id uuid not null references public.profiles,
  user_name text not null default '',                    -- stamped by trigger
  task_id uuid null,
  started_at timestamptz not null default now(),         -- a tech's is always the database clock
  ended_at timestamptz null,                             -- null = still on site
  end_was_entered boolean not null default false,        -- the tech typed when they left, more than 5 minutes after the fact
  note text not null default '',
  corrected_at timestamptz null,                         -- set when the office adds the entry or changes its times or job
  correction_note text not null default '',
  -- deleting a task keeps the time on the job, without its task
  foreign key (task_id, job_id) references public.tasks (id, job_id) on delete set null (task_id),
  constraint time_entries_end_after_start check (ended_at > started_at),
  constraint time_entries_max_length check (ended_at - started_at <= interval '16 hours'),
  -- an open entry runs to infinity, so this one constraint also means "one open check-in per person"
  constraint time_entries_no_overlap exclude using gist (user_id with =, tstzrange(started_at, ended_at) with &&)
);
create index time_entries_job_id_started_at_idx on public.time_entries (job_id, started_at);

-- Office only. No foreign key on time_entry_id: the history outlives a deleted entry.
create table public.time_entry_changes (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  time_entry_id uuid not null,
  job_id uuid not null references public.jobs on delete cascade,
  action text not null check (action in ('insert', 'update', 'delete')),
  changed_by uuid not null default auth.uid() references public.profiles,
  changed_by_name text not null default '',
  old_row jsonb null,
  new_row jsonb null
);
create index time_entry_changes_time_entry_id_idx on public.time_entry_changes (time_entry_id);
create index time_entry_changes_job_id_idx on public.time_entry_changes (job_id);

-- Who may set what. Uses clock_timestamp(), not now(): now() is the transaction's start, and a check-in and its check-out
-- can share a transaction in a test.
create function private.guard_time_entry() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if auth.uid() is null then return new; end if;   -- no signed-in user: a migration, Studio or the service role (anon holds no grant)
  -- time_entry_changes finds an entry by its id and has no foreign key, so the id is fixed for everyone
  if tg_op = 'UPDATE' and new.id <> old.id then
    raise exception 'a time entry keeps its id' using errcode = '42501';
  end if;
  if private.is_office() then
    -- no hours that have not happened, whoever types them (an open entry's null end passes)
    if new.started_at > clock_timestamp() or new.ended_at > clock_timestamp() then
      raise exception 'a time entry cannot be in the future' using errcode = '23514';
    end if;
    if tg_op = 'INSERT' then
      new.user_name := coalesce((select full_name from public.profiles where id = new.user_id), '');
      new.corrected_at := clock_timestamp();   -- the tech's screen tags it "Entered by the office"
    else
      if new.user_id <> old.user_id then
        raise exception 'a time entry cannot be moved to another person' using errcode = '42501';
      end if;
      if (new.started_at, new.ended_at, new.job_id) is distinct from (old.started_at, old.ended_at, old.job_id) then
        if btrim(new.correction_note) = '' then
          raise exception 'say why the time was changed' using errcode = '23514';
        end if;
        new.corrected_at := clock_timestamp();
      end if;
    end if;
    return new;
  end if;
  -- anyone else is a tech: a check-in is "me, now, still open", whatever the request said
  if tg_op = 'INSERT' then
    new.user_id := auth.uid();
    new.user_name := coalesce((select full_name from public.profiles where id = auth.uid()), '');
    new.started_at := clock_timestamp();
    new.ended_at := null;  new.end_was_entered := false;  new.corrected_at := null;  new.correction_note := '';
    return new;
  end if;
  -- the same shape as private.guard_task_update: name what may change, freeze every other column, including
  -- any column a later migration adds. end_was_entered is in the list only because this trigger sets it just below.
  if to_jsonb(new) - array['ended_at', 'task_id', 'note', 'end_was_entered']
     is distinct from to_jsonb(old) - array['ended_at', 'task_id', 'note', 'end_was_entered'] then
    raise exception 'only the time you left, the task and the note can be changed' using errcode = '42501';
  end if;
  if new.task_id is distinct from old.task_id and new.task_id is not null and not private.is_assigned(new.task_id) then
    raise exception 'that task is not yours' using errcode = '42501';
  end if;
  if new.ended_at is distinct from old.ended_at then
    if new.ended_at > clock_timestamp() then
      raise exception 'the time you left cannot be in the future' using errcode = '23514';
    end if;
    new.end_was_entered := coalesce(new.ended_at < clock_timestamp() - interval '5 minutes', false);
  else
    new.end_was_entered := old.end_was_entered;
  end if;
  return new;
end $$;
revoke execute on function private.guard_time_entry() from public, anon;
create trigger time_entries_guard before insert or update on public.time_entries
  for each row execute function private.guard_time_entry();

-- Every office insert, change and delete is kept. A tech's own check-in and check-out are the record itself and are not copied.
create function private.log_time_entry_change() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if not private.is_office() then return null; end if;
  insert into public.time_entry_changes (time_entry_id, job_id, action, changed_by_name, old_row, new_row)
  values (coalesce(new.id, old.id), coalesce(new.job_id, old.job_id), lower(tg_op),
          coalesce((select full_name from public.profiles where id = auth.uid()), ''),
          case when tg_op <> 'INSERT' then to_jsonb(old) end,
          case when tg_op <> 'DELETE' then to_jsonb(new) end);
  return null;
end $$;
revoke execute on function private.log_time_entry_change() from public, anon;
create trigger time_entries_log after insert or update or delete on public.time_entries
  for each row execute function private.log_time_entry_change();

-- The one thing a plain update cannot say is "now, by your clock". No left-at time = the database clock.
-- Returns null when the entry is not the caller's or is already closed (the update policy hides it).
create function public.check_out(p_entry_id uuid, p_left_at timestamptz default null) returns public.time_entries
language sql security invoker set search_path = '' as $$
  update public.time_entries set ended_at = coalesce(p_left_at, clock_timestamp())
  where id = p_entry_id and ended_at is null
  returning *
$$;
revoke execute on function public.check_out(uuid, timestamptz) from public, anon;
grant execute on function public.check_out(uuid, timestamptz) to authenticated;

alter table public.time_entries enable row level security;
create policy time_entries_select on public.time_entries for select to authenticated
  using (private.is_office() or user_id = auth.uid());
create policy time_entries_insert on public.time_entries for insert to authenticated with check (
  private.is_office()
  or (user_id = auth.uid() and private.can_see_job(job_id) and (task_id is null or private.is_assigned(task_id))));
-- a tech closes their own open entry even when the job is no longer theirs; a closed entry is the office's to change
create policy time_entries_update on public.time_entries for update to authenticated
  using (private.is_office() or (user_id = auth.uid() and ended_at is null))
  with check (private.is_office() or user_id = auth.uid());
create policy time_entries_delete on public.time_entries for delete to authenticated using (private.is_office());

alter table public.time_entry_changes enable row level security;
create policy time_entry_changes_select on public.time_entry_changes for select to authenticated using (private.is_office());
create policy time_entry_changes_insert on public.time_entry_changes for insert to authenticated with check (private.is_office());

revoke all on public.time_entries, public.time_entry_changes from anon, authenticated;   -- R10
grant select, insert, update, delete on public.time_entries to authenticated;
grant select, insert on public.time_entry_changes to authenticated;                      -- kept for good: no update, no delete
