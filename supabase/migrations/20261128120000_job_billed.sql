-- Slice 5 Task 6: "Billed to date" per job, typed by the office when it invoices in Jobber. Feeds WIP over/under billed.
-- Office only: tech and supervisor roles never read or write it.

create table public.job_billed (
  job_id uuid primary key references public.jobs on delete cascade,
  billed_cents bigint not null check (billed_cents >= 0),
  as_of date not null,
  updated_by uuid null default auth.uid() references public.profiles on delete set null,
  updated_at timestamptz not null default now()
);

alter table public.job_billed enable row level security;

revoke all on public.job_billed from anon, authenticated;
grant select, insert, update, delete on public.job_billed to authenticated;

create policy job_billed_office on public.job_billed
  for all to authenticated
  using (private.is_office())
  with check (private.is_office());

-- An update (the upsert's second path) stamps who and when, like the insert's defaults.
create or replace function private.touch_job_billed()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  new.updated_at := now();
  new.updated_by := auth.uid();
  return new;
end;
$$;

revoke all on function private.touch_job_billed() from public, anon;

create trigger job_billed_touch
  before update on public.job_billed
  for each row execute function private.touch_job_billed();
