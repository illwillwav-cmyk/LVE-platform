-- Meeting reports and their action items (design 2026-12-10-lve-meeting-reports). A report builder in Teams writes a
-- PDF and a <report>.actions.json (alv-lve-actions/v1); the office or a supervisor uploads both, and
-- import_meeting_report() upserts the report and its items. Office and supervisors see everything; anyone else sees only
-- the items they own. LVE owns an item's status: a re-import never touches it.

-- ============================================================================
-- 1. Tables
-- ============================================================================
create table public.meeting_reports (
  id uuid primary key default gen_random_uuid(),
  file_base text not null unique check (btrim(file_base) <> ''),
  report text not null default '',
  report_type text not null default '',
  report_date date null,
  pdf_path text null,
  generated_at timestamptz null,
  uploaded_by uuid null references public.profiles on delete set null,
  uploaded_at timestamptz not null default now()
);

create table public.meeting_action_items (
  id text primary key check (btrim(id) <> ''),
  report_id uuid not null references public.meeting_reports on delete cascade,
  title text not null check (btrim(title) <> ''),
  due date null,
  due_text text null,
  site text null,
  client text null,
  priority text null check (priority in ('high', 'normal')),
  status text not null default 'open' check (status in ('open', 'done')),
  done_at timestamptz null,
  done_by uuid null references public.profiles on delete set null,
  position int not null default 0
);
create index meeting_action_items_report_idx on public.meeting_action_items (report_id, position);

create table public.meeting_action_owners (
  item_id text not null references public.meeting_action_items on delete cascade,
  position int not null,
  name text not null default '',
  email text null,
  org text null,
  user_id uuid null references public.profiles on delete set null,
  primary key (item_id, position)
);
create index meeting_action_owners_user_idx on public.meeting_action_owners (user_id) where user_id is not null;
create index meeting_action_owners_unlinked_idx on public.meeting_action_owners (lower(email)) where user_id is null and email is not null;

-- ============================================================================
-- 2. Who reads what. Writes go through the functions below (report pdf_path: office and supervisors update it).
-- ============================================================================
alter table public.meeting_reports enable row level security;
alter table public.meeting_action_items enable row level security;
alter table public.meeting_action_owners enable row level security;

-- An item is mine when I'm one of its owners. Security definer: the owners table's own rule asks about items.
create function private.owns_action_item(p_item text) returns boolean language sql stable security definer set search_path = '' as
  $$select exists (select 1 from public.meeting_action_owners o where o.item_id = p_item and o.user_id = auth.uid())$$;
revoke execute on function private.owns_action_item(text) from public, anon;
grant execute on function private.owns_action_item(text) to authenticated;

create policy meeting_reports_lead_select on public.meeting_reports for select to authenticated using (((select private.is_office()) or (select private.is_supervisor())));
create policy meeting_reports_lead_update on public.meeting_reports for update to authenticated
  using (((select private.is_office()) or (select private.is_supervisor()))) with check (((select private.is_office()) or (select private.is_supervisor())));
create policy meeting_action_items_select on public.meeting_action_items for select to authenticated
  using (((select private.is_office()) or (select private.is_supervisor())) or private.owns_action_item(id));
create policy meeting_action_owners_select on public.meeting_action_owners for select to authenticated
  using (((select private.is_office()) or (select private.is_supervisor())) or private.owns_action_item(item_id));
revoke all on public.meeting_reports, public.meeting_action_items, public.meeting_action_owners from anon, authenticated;
grant select, update (pdf_path) on public.meeting_reports to authenticated;
grant select on public.meeting_action_items, public.meeting_action_owners to authenticated;

-- PDFs: private, office and supervisors only.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('meeting-reports', 'meeting-reports', false, 52428800, array['application/pdf']);
create policy meeting_reports_storage_lead on storage.objects for all to authenticated
  using (bucket_id = 'meeting-reports' and ((select private.is_office()) or (select private.is_supervisor())))
  with check (bucket_id = 'meeting-reports' and ((select private.is_office()) or (select private.is_supervisor())));

-- ============================================================================
-- 3. The bell links to the item
-- ============================================================================
alter table public.notifications add column action_item_id text null references public.meeting_action_items on delete cascade;
create index notifications_action_item_idx on public.notifications (action_item_id) where action_item_id is not null;

-- ============================================================================
-- 4. Import, tick, link
-- ============================================================================
-- Link every owner row still waiting for a login whose email now has one. Returns the rows it linked.
create function private.link_action_owners(p_user uuid default null) returns table (item_id text, user_id uuid, org text)
language sql security definer set search_path = '' as $$
  update public.meeting_action_owners o set user_id = u.id
  from auth.users u join public.profiles p on p.id = u.id
  where o.user_id is null and o.email is not null and lower(u.email) = lower(o.email)
    and (p_user is null or u.id = p_user)
  returning o.item_id, o.user_id, o.org
$$;
revoke execute on function private.link_action_owners(uuid) from public, anon, authenticated;

create function public.import_meeting_report(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  team constant text := 'ops@acme-lv.test';
  v_report uuid;
  v_file_base text;
  v_other text;
  v_item jsonb;
  v_owners jsonb;
  v_new int := 0;
  v_updated int := 0;
  v_inserted boolean;
  v_new_ids text[] := '{}';
  v_matched int;
  v_missing text[];
  i int := 0;
begin
  if not (private.is_office() or private.is_supervisor()) then raise exception 'only the office and supervisors upload meeting reports' using errcode = '42501'; end if;
  if p->>'schema' is distinct from 'alv-lve-actions/v1' then raise exception 'not an LVE action list (alv-lve-actions/v1)' using errcode = '22023'; end if;
  if jsonb_typeof(p->'items') is distinct from 'array' then raise exception 'the file has no items list' using errcode = '22023'; end if;
  if coalesce(btrim(p->'source'->>'file'), '') = '' then raise exception 'the file does not name its report' using errcode = '22023'; end if;
  v_file_base := regexp_replace(btrim(p->'source'->>'file'), '\.pdf$', '', 'i');
  for v_item in select * from jsonb_array_elements(p->'items') loop
    i := i + 1;
    if coalesce(btrim(v_item->>'id'), '') = '' or coalesce(btrim(v_item->>'title'), '') = '' then
      raise exception 'item % has no id or title', i using errcode = '22023';
    end if;
    -- an id another report already uses would overwrite that report's item and leave it there
    select r.file_base into v_other from public.meeting_action_items a join public.meeting_reports r on r.id = a.report_id
      where a.id = btrim(v_item->>'id') and r.file_base <> v_file_base;
    if found then
      raise exception 'item % already belongs to another report (%)', btrim(v_item->>'id'), v_other using errcode = '22023';
    end if;
  end loop;

  insert into public.meeting_reports as r (file_base, report, report_type, report_date, generated_at, uploaded_by)
  values (v_file_base, coalesce(p->'source'->>'report', ''),
    coalesce(p->'source'->>'reportType', ''), nullif(p->'source'->>'reportDate', '')::date, nullif(p->>'generatedAt', '')::timestamptz, auth.uid())
  on conflict (file_base) do update set report = excluded.report, report_type = excluded.report_type, report_date = excluded.report_date,
    generated_at = excluded.generated_at, uploaded_by = excluded.uploaded_by, uploaded_at = now()
  returning id into v_report;

  i := 0;
  for v_item in select * from jsonb_array_elements(p->'items') loop
    insert into public.meeting_action_items as a (id, report_id, title, due, due_text, site, client, priority, position)
    values (btrim(v_item->>'id'), v_report, btrim(v_item->>'title'), nullif(v_item->>'due', '')::date, v_item->>'dueText', v_item->>'site',
      v_item->>'client', nullif(v_item->>'priority', ''), i)
    -- only what the report owns; status and the tick stay LVE's
    on conflict (id) do update set title = excluded.title, due = excluded.due, due_text = excluded.due_text, priority = excluded.priority
    returning (xmax = 0) into v_inserted;
    if v_inserted then v_new := v_new + 1; v_new_ids := v_new_ids || btrim(v_item->>'id'); else v_updated := v_updated + 1; end if;

    v_owners := case when jsonb_typeof(v_item->'owners') = 'array' and jsonb_array_length(v_item->'owners') > 0 then v_item->'owners'
                     when jsonb_typeof(v_item->'owner') = 'object' then jsonb_build_array(v_item->'owner') else '[]'::jsonb end;
    delete from public.meeting_action_owners where item_id = btrim(v_item->>'id');
    insert into public.meeting_action_owners (item_id, position, name, email, org)
      select btrim(v_item->>'id'), o.n - 1, coalesce(o.v->>'name', ''), nullif(btrim(o.v->>'email'), ''), o.v->>'org'
      from jsonb_array_elements(v_owners) with ordinality o(v, n);
    i := i + 1;
  end loop;

  -- match logins by email (everywhere: also picks up people who got a login since an older report), then tell the ALV
  -- owners of new open items, never the uploader, never for a team item
  insert into public.notifications (recipient_id, kind, action_item_id)
  select distinct l.user_id, 'action_item'::public.notification_kind, l.item_id from private.link_action_owners() l
  join public.meeting_action_items a on a.id = l.item_id
  where l.item_id = any (v_new_ids) and a.status = 'open' and l.org = 'ALV' and l.user_id <> auth.uid()
    and not exists (select 1 from public.meeting_action_owners f where f.item_id = l.item_id and f.position = 0 and lower(f.email) = team);

  -- the report's ALV people who have a login
  select count(distinct o.user_id) into v_matched from public.meeting_action_owners o join public.meeting_action_items a on a.id = o.item_id
  where a.report_id = v_report and o.user_id is not null;

  select coalesce(array_agg(distinct o.name order by o.name), '{}') into v_missing
  from public.meeting_action_owners o join public.meeting_action_items a on a.id = o.item_id
  where a.report_id = v_report and o.user_id is null and o.org = 'ALV' and lower(coalesce(o.email, '')) <> team;

  return jsonb_build_object('report_id', v_report, 'new', v_new, 'updated', v_updated, 'matched', v_matched, 'missing', to_jsonb(v_missing));
end $$;
revoke execute on function public.import_meeting_report(jsonb) from public, anon;
grant execute on function public.import_meeting_report(jsonb) to authenticated;

-- Tick or untick: an owner, or any office person or supervisor (team items included).
create function public.set_action_item_done(p_id text, p_done boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not (private.is_office() or private.is_supervisor() or private.owns_action_item(p_id)) then
    raise exception 'not your action item' using errcode = '42501';
  end if;
  update public.meeting_action_items set status = case when p_done then 'done' else 'open' end,
    done_at = case when p_done then now() end, done_by = case when p_done then auth.uid() end
  where id = p_id;
  if not found then raise exception 'that action item is gone' using errcode = 'P0002'; end if;
end $$;
revoke execute on function public.set_action_item_done(text, boolean) from public, anon;
grant execute on function public.set_action_item_done(text, boolean) to authenticated;

-- The My action items card calls this on load: a new login sees the items already waiting for their email. No bell.
create function public.link_my_action_items() returns int
language sql security definer set search_path = '' as $$
  select count(*)::int from private.link_action_owners(auth.uid())
$$;
revoke execute on function public.link_my_action_items() from public, anon;
grant execute on function public.link_my_action_items() to authenticated;
