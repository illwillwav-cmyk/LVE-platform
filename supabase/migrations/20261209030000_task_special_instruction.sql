-- Special-instruction popups on tasks (design 2026-12-09-lve-walk-assignee-and-task-instructions). The office (or a job
-- lead) writes the instruction; guard_task_update already freezes it for techs (they change only status and progress).
-- The field and tech apps pop it for the task's assignees once per Phoenix day; each OK is one row here, the proof.
-- A tech table: no price, cost or total column.

alter table public.tasks add column special_instruction text not null default ''
  constraint tasks_special_instruction_len check (length(special_instruction) <= 4000);

create table public.task_instruction_reads (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null,
  job_id uuid not null,
  user_id uuid not null default auth.uid() references public.profiles on delete cascade,
  -- the moment OK was pressed: from the phone, so a read queued offline keeps its time (bounded by the insert policy)
  read_at timestamptz not null default now(),
  -- a hash of the text read (lib/task-instructions instructionHash): a changed instruction pops again
  instruction_hash text not null check (instruction_hash ~ '^[0-9a-f]{1,16}$'),
  -- when the row reached the server (set by trigger, never by the phone): read_at can be the phone's word, this can't
  recorded_at timestamptz not null default now(),
  foreign key (task_id, job_id) references public.tasks (id, job_id) on delete cascade
);
create index task_instruction_reads_task_idx on public.task_instruction_reads (task_id, user_id, read_at desc);
create index task_instruction_reads_job_idx on public.task_instruction_reads (job_id);

alter table public.task_instruction_reads enable row level security;
revoke all on public.task_instruction_reads from anon, authenticated;
grant select, insert on public.task_instruction_reads to authenticated;   -- no update, no delete, for anyone

-- the office and the job's leads read every read; anyone else only their own
create policy task_instruction_reads_select on public.task_instruction_reads for select to authenticated
  using (user_id = auth.uid() or private.is_office() or private.leads_job(job_id));
-- my own read, of a task I am on; up to a week old (offline) and never in the future (5 minutes of clock slack)
create policy task_instruction_reads_insert on public.task_instruction_reads for insert to authenticated
  with check (user_id = auth.uid() and private.is_assigned(task_id)
              and read_at <= now() + interval '5 minutes' and read_at >= now() - interval '7 days');

create function private.stamp_instruction_read() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  new.recorded_at := now();
  return new;
end $$;
revoke execute on function private.stamp_instruction_read() from public, anon;
create trigger task_instruction_reads_stamp before insert on public.task_instruction_reads
  for each row execute function private.stamp_instruction_read();
