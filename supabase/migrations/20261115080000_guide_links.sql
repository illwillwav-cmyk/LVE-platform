-- Stage 4: guides on tasks. The leads link a published guide to catalogue items and assemblies (guide_links, leads
-- only: it names catalogue items); a task made from an estimate section gets the guides of what that section holds
-- (task_guides, crew-visible), and a tech records which version they read (guide_reads). No money column in either
-- crew table.

create table public.guide_links (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  guide_id uuid not null references public.guides on delete cascade,
  item_id uuid null references public.items on delete cascade,
  assembly_id uuid null references public.assemblies on delete cascade,
  created_by uuid null default auth.uid() references public.profiles on delete set null,
  constraint guide_links_one_target check (num_nonnulls(item_id, assembly_id) = 1),
  unique (guide_id, item_id),
  unique (guide_id, assembly_id)
);
create index guide_links_item_id_idx on public.guide_links (item_id);
create index guide_links_assembly_id_idx on public.guide_links (assembly_id);

create table public.task_guides (
  task_id uuid not null,
  job_id uuid not null,
  guide_id uuid not null references public.guides on delete cascade,
  must_read boolean not null default false,
  added_by uuid null default auth.uid() references public.profiles on delete set null,
  created_at timestamptz not null default now(),
  primary key (task_id, guide_id),
  foreign key (task_id, job_id) references public.tasks (id, job_id) on delete cascade
);
create index task_guides_job_id_idx on public.task_guides (job_id);
create index task_guides_guide_id_idx on public.task_guides (guide_id);

create table public.guide_reads (
  revision_id uuid not null,
  guide_id uuid not null,
  user_id uuid not null default auth.uid() references public.profiles on delete cascade,
  read_at timestamptz not null default now(),
  primary key (revision_id, user_id),
  foreign key (revision_id, guide_id) references public.guide_revisions (id, guide_id) on delete cascade
);
create index guide_reads_guide_id_idx on public.guide_reads (guide_id);

-- Does an estimate section hold this item (on a line or inside an assembly line) or this assembly?
create function private.section_holds(p_section_id uuid, p_item_id uuid, p_assembly_id uuid) returns boolean
language sql stable security invoker set search_path = '' as $$
  select exists (select 1 from public.estimate_lines el where el.section_id = p_section_id
    and (el.item_id = p_item_id or el.assembly_id = p_assembly_id
         or exists (select 1 from public.estimate_line_components c where c.line_id = el.id and c.item_id = p_item_id)))
$$;
revoke execute on function private.section_holds(uuid, uuid, uuid) from public, anon;
grant execute on function private.section_holds(uuid, uuid, uuid) to authenticated;

-- A task made from a section gets every linked guide. Runs as the office inside create_job, who reads both.
create function private.guides_for_section_task() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  insert into public.task_guides (task_id, job_id, guide_id)
    select distinct new.id, new.job_id, l.guide_id from public.guide_links l
    where private.section_holds(new.section_id, l.item_id, l.assembly_id)
    on conflict do nothing;
  return null;
end $$;
revoke execute on function private.guides_for_section_task() from public, anon;
create trigger tasks_guides_for_section after insert on public.tasks
  for each row when (new.section_id is not null) execute function private.guides_for_section_task();

-- A guide linked later reaches every not-Done task on an active job whose section holds the item or assembly.
-- Runs as the lead adding the link (both read estimate lines; a supervisor's task_guides arm is active jobs only anyway).
create function private.link_guide_to_open_tasks() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  insert into public.task_guides (task_id, job_id, guide_id)
    select t.id, t.job_id, new.guide_id from public.tasks t join public.jobs j on j.id = t.job_id
    where j.status = 'active' and t.status <> 'done' and t.section_id is not null
      and private.section_holds(t.section_id, new.item_id, new.assembly_id)
    on conflict do nothing;
  return null;
end $$;
revoke execute on function private.link_guide_to_open_tasks() from public, anon;
create trigger guide_links_to_open_tasks after insert on public.guide_links
  for each row execute function private.link_guide_to_open_tasks();

-- Only published guides are linked; a guide is never unpublished (retiring one is left out), so checking at insert is
-- enough, and both triggers above only ever read links that passed it.
alter table public.guide_links enable row level security;
create policy guide_links_select on public.guide_links for select to authenticated
  using (private.is_office() or private.is_supervisor());
create policy guide_links_insert on public.guide_links for insert to authenticated
  with check ((private.is_office() or private.is_supervisor())
              and exists (select 1 from public.guides g where g.id = guide_id and g.published_revision_id is not null));
create policy guide_links_delete on public.guide_links for delete to authenticated
  using (private.is_office() or private.is_supervisor());

alter table public.task_guides enable row level security;
create policy task_guides_select on public.task_guides for select to authenticated
  using (private.is_office() or private.is_assigned(task_id) or (private.is_supervisor() and private.can_see_job(job_id)));
create policy task_guides_insert on public.task_guides for insert to authenticated
  with check ((private.is_office() or (private.is_supervisor() and private.can_see_job(job_id)))
              and exists (select 1 from public.guides g where g.id = guide_id and g.published_revision_id is not null));
create policy task_guides_update on public.task_guides for update to authenticated
  using (private.is_office() or (private.is_supervisor() and private.can_see_job(job_id)))
  with check (private.is_office() or (private.is_supervisor() and private.can_see_job(job_id)));
create policy task_guides_delete on public.task_guides for delete to authenticated
  using (private.is_office() or (private.is_supervisor() and private.can_see_job(job_id)));

alter table public.guide_reads enable row level security;
create policy guide_reads_select on public.guide_reads for select to authenticated
  using (user_id = auth.uid() or private.is_office() or private.is_supervisor());
create policy guide_reads_insert on public.guide_reads for insert to authenticated
  with check (user_id = auth.uid() and exists (select 1 from public.guide_revisions r
              where r.id = revision_id and r.status in ('published', 'superseded')));

-- R10: drop default grants (incl. TRUNCATE) before granting what is needed
revoke all on public.guide_links, public.task_guides, public.guide_reads from anon, authenticated;
grant select, insert, delete on public.guide_links to authenticated;
grant select, insert, delete on public.task_guides to authenticated;
grant update (must_read) on public.task_guides to authenticated;   -- a link never moves to another task or guide
grant select, insert on public.guide_reads to authenticated;
