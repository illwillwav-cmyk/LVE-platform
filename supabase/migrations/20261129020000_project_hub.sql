-- Slice 4 project hub: milestones that group a job's tasks, and visits linked to the tasks they cover.
-- Office and the supervisor leading an active job only; a tech reads neither table. No number columns.

create table public.job_milestones (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  job_id uuid not null references public.jobs on delete cascade,
  title text not null check (btrim(title) <> ''),
  due_date date null,
  reached_on date null,
  sort_order float8 not null default 0,
  unique (id, job_id)
);
create index job_milestones_job_id_idx on public.job_milestones (job_id);

-- deleting a milestone leaves its tasks under "No milestone"; a task can only join a milestone of its own job
alter table public.tasks add column milestone_id uuid null;
alter table public.tasks add constraint tasks_milestone_fkey foreign key (milestone_id, job_id)
  references public.job_milestones (id, job_id) on delete set null (milestone_id);
create index tasks_milestone_id_idx on public.tasks (milestone_id);

-- deleting a visit (or unlinking) removes the link only; the task's status is never touched
create table public.job_schedule_tasks (
  schedule_id uuid not null,
  task_id uuid not null,
  job_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (schedule_id, task_id),
  foreign key (schedule_id, job_id) references public.job_schedules (id, job_id) on delete cascade,
  foreign key (task_id, job_id) references public.tasks (id, job_id) on delete cascade
);
create index job_schedule_tasks_task_id_idx on public.job_schedule_tasks (task_id);

-- R10: drop default grants (including TRUNCATE) before granting what is needed
revoke all on public.job_milestones, public.job_schedule_tasks from anon, authenticated;
grant select, insert, update, delete on public.job_milestones to authenticated;
grant select, insert, delete on public.job_schedule_tasks to authenticated;

alter table public.job_milestones enable row level security;
create policy job_milestones_select on public.job_milestones for select to authenticated
  using (private.is_office() or private.leads_job(job_id));
create policy job_milestones_insert on public.job_milestones for insert to authenticated
  with check (private.is_office() or private.leads_job(job_id));
create policy job_milestones_update on public.job_milestones for update to authenticated
  using (private.is_office() or private.leads_job(job_id))
  with check (private.is_office() or private.leads_job(job_id));
create policy job_milestones_delete on public.job_milestones for delete to authenticated
  using (private.is_office() or private.leads_job(job_id));

alter table public.job_schedule_tasks enable row level security;
create policy job_schedule_tasks_select on public.job_schedule_tasks for select to authenticated
  using (private.is_office() or private.leads_job(job_id));
create policy job_schedule_tasks_insert on public.job_schedule_tasks for insert to authenticated
  with check (private.is_office() or private.leads_job(job_id));
create policy job_schedule_tasks_delete on public.job_schedule_tasks for delete to authenticated
  using (private.is_office() or private.leads_job(job_id));
