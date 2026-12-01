-- Links field tasks to specific crew-safe job_materials line items (zero pricing columns).
-- Allows many-to-many linking: one task can cover multiple devices/materials, and one material
-- line (e.g. Cat6 cable) can be referenced by both a rough-in task and a termination task.

create table if not exists public.task_line_items (
  task_id uuid not null,
  job_material_id uuid not null references public.job_materials(id) on delete cascade,
  job_id uuid not null references public.jobs(id) on delete cascade,
  quantity numeric(14,4) null check (quantity is null or quantity > 0),
  created_at timestamptz not null default now(),
  primary key (task_id, job_material_id),
  -- Guarantees the task belongs to the same job_id; matches task_assignees' safety pattern.
  foreign key (task_id, job_id) references public.tasks (id, job_id) on delete cascade
);

create index if not exists task_line_items_job_id_idx on public.task_line_items (job_id);
create index if not exists task_line_items_task_id_idx on public.task_line_items (task_id);
create index if not exists task_line_items_material_id_idx on public.task_line_items (job_material_id);

alter table public.task_line_items enable row level security;

drop policy if exists task_line_items_select on public.task_line_items;
create policy task_line_items_select on public.task_line_items for select to authenticated
  using (
    private.is_office()
    or private.is_assigned(task_id)
    or (private.is_supervisor() and private.can_see_job(job_id))
  );

drop policy if exists task_line_items_insert on public.task_line_items;
create policy task_line_items_insert on public.task_line_items for insert to authenticated
  with check (
    private.is_office()
    or (private.is_supervisor() and private.can_see_job(job_id))
  );

drop policy if exists task_line_items_update on public.task_line_items;
create policy task_line_items_update on public.task_line_items for update to authenticated
  using (
    private.is_office()
    or (private.is_supervisor() and private.can_see_job(job_id))
  )
  with check (
    private.is_office()
    or (private.is_supervisor() and private.can_see_job(job_id))
  );

drop policy if exists task_line_items_delete on public.task_line_items;
create policy task_line_items_delete on public.task_line_items for delete to authenticated
  using (
    private.is_office()
    or (private.is_supervisor() and private.can_see_job(job_id))
  );

revoke all on public.task_line_items from anon, authenticated;
grant select, insert, update, delete on public.task_line_items to authenticated;
