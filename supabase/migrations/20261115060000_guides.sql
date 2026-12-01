-- Stage 4: the Field guide. A guide points at its one published version; every edit is a new version whose moves
-- (draft, submitted, sent back, declined, published, superseded) are enforced by a trigger. Anyone writes; only the
-- office or a supervisor publishes. Tech tables: NO price, cost or total column, ever, and no dollar figure in any text.

create type public.guide_category as enum
  ('cameras', 'access_control', 'cabling', 'intrusion', 'audio_av', 'networking', 'safety', 'company');
create type public.guide_revision_status as enum ('draft', 'submitted', 'sent_back', 'declined', 'published', 'superseded');
create type public.guide_file_kind as enum ('photo', 'attachment');

create table public.guides (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  created_by uuid not null default auth.uid() references public.profiles,
  published_revision_id uuid null   -- foreign key added below, once guide_revisions exists
);

create table public.guide_revisions (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  guide_id uuid not null references public.guides on delete cascade,
  base_revision_id uuid null references public.guide_revisions,   -- the published version this edits; null = a new guide
  author_id uuid not null references public.profiles,             -- stamped by trigger
  author_name text not null default '',                           -- stamped by trigger
  status public.guide_revision_status not null default 'draft',
  title text not null default '',
  summary text not null default '',
  tools text not null default '',
  done_looks_like text not null default '',
  category public.guide_category not null default 'company',
  tags text[] not null default '{}' check (cardinality(tags) <= 10),
  submitted_at timestamptz null,
  decided_at timestamptz null,
  published_at timestamptz null,
  decided_by_name text not null default '',
  decision_note text not null default '',
  unique (id, guide_id),
  constraint guide_revisions_no_price
    check (concat_ws(' ', title, summary, tools, done_looks_like, decision_note, array_to_string(tags, ' ')) !~ '\$\s*[0-9]'),
  constraint guide_revisions_titled check (status in ('draft', 'sent_back', 'declined') or btrim(title) <> ''),
  constraint guide_revisions_decision_note check (status not in ('sent_back', 'declined') or btrim(decision_note) <> '')
);
create unique index guide_revisions_one_live on public.guide_revisions (guide_id) where status = 'published';
create unique index guide_revisions_one_working_copy on public.guide_revisions (guide_id, author_id)
  where status in ('draft', 'submitted', 'sent_back');

alter table public.guides add foreign key (published_revision_id, id) references public.guide_revisions (id, guide_id);

create table public.guide_steps (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  revision_id uuid not null references public.guide_revisions on delete cascade,
  step_key uuid not null default gen_random_uuid(),   -- the same step across versions; tips pin to it
  sort_order float8 not null default 0,
  body text not null default '' check (body !~ '\$\s*[0-9]'),
  unique (id, revision_id),
  unique (revision_id, step_key)
);

create table public.guide_files (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  guide_id uuid not null references public.guides on delete cascade,
  revision_id uuid null references public.guide_revisions on delete cascade,
  step_id uuid null,
  kind public.guide_file_kind not null,
  file_name text not null check (btrim(file_name) <> ''),
  storage_path text not null,   -- 'guides/<guide_id>/<file_id>-<name>'; NOT unique: a new version reuses the object
  mime_type text null,
  size_bytes bigint not null default 0,
  uploaded_by uuid not null default auth.uid() references public.profiles,
  foreign key (step_id, revision_id) references public.guide_steps (id, revision_id) on delete cascade,
  constraint guide_files_parent check (revision_id is not null),   -- widened by the review and tip tasks
  constraint guide_files_step_photo check (step_id is null or kind = 'photo')
);
create index guide_files_revision_id_idx on public.guide_files (revision_id);

create trigger guide_revisions_stamp_author before insert on public.guide_revisions
  for each row execute function private.stamp_author();

-- The allowed moves of a version. Stamps are the database's, never the client's.
create function private.guard_guide_revision() returns trigger
language plpgsql security invoker set search_path = '' as $$
declare
  v_lead boolean := private.is_office() or private.is_supervisor();
  v_author boolean := old.author_id = auth.uid();
  v_stamps text[] := array['status', 'submitted_at', 'decided_at', 'decided_by_name', 'decision_note', 'published_at'];
  v_same_content boolean := (to_jsonb(new) - v_stamps) = (to_jsonb(old) - v_stamps);
  v_decision boolean := false;
begin
  new.submitted_at := old.submitted_at;
  new.decided_at := old.decided_at;
  new.decided_by_name := old.decided_by_name;
  new.published_at := old.published_at;

  if v_author and old.status in ('draft', 'sent_back')
     and new.guide_id = old.guide_id and new.author_id = old.author_id
     and new.base_revision_id is not distinct from old.base_revision_id
     and (new.status = old.status or new.status = 'submitted' or (new.status = 'published' and v_lead)) then
    if new.status = 'submitted' then
      new.submitted_at := clock_timestamp();
    elsif new.status = 'published' then
      v_decision := true;
    end if;
  elsif v_author and old.status = 'submitted' and v_same_content and new.status = 'draft' then
    null;   -- withdrawn, to keep editing
  elsif v_lead and old.status = 'submitted' and v_same_content and new.status in ('published', 'sent_back', 'declined') then
    v_decision := true;
  elsif v_lead and old.status = 'published' and v_same_content and new.status = 'superseded' then
    null;
  else
    raise exception 'this version of the guide cannot be changed' using errcode = '42501';
  end if;

  if v_decision then
    new.decided_at := clock_timestamp();
    new.decided_by_name := coalesce((select full_name from public.profiles where id = auth.uid()), '');
    if new.status = 'published' then
      new.published_at := new.decided_at;
    end if;
  else
    new.decision_note := old.decision_note;
  end if;
  return new;
end $$;
revoke execute on function private.guard_guide_revision() from public, anon;
create trigger guide_revisions_guard before update on public.guide_revisions
  for each row execute function private.guard_guide_revision();

create function private.guard_guide_update() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  new.created_by := old.created_by;
  if new.published_revision_id is not null and not exists (select 1 from public.guide_revisions
       where id = new.published_revision_id and status = 'published') then
    raise exception 'a guide can only show a published version' using errcode = '23514';
  end if;
  return new;
end $$;
revoke execute on function private.guard_guide_update() from public, anon;
create trigger guides_guard before update on public.guides
  for each row execute function private.guard_guide_update();

alter table public.guides enable row level security;
create policy guides_select on public.guides for select to authenticated using (
  published_revision_id is not null or private.is_office() or private.is_supervisor() or created_by = auth.uid());
create policy guides_insert on public.guides for insert to authenticated with check (created_by = auth.uid());
create policy guides_update on public.guides for update to authenticated
  using (private.is_office() or private.is_supervisor()) with check (private.is_office() or private.is_supervisor());
-- discarding a never-published guide takes its drafts with it
create policy guides_delete on public.guides for delete to authenticated
  using (created_by = auth.uid() and published_revision_id is null);

alter table public.guide_revisions enable row level security;
create policy guide_revisions_select on public.guide_revisions for select to authenticated using (
  status in ('published', 'superseded') or author_id = auth.uid()
  or ((private.is_office() or private.is_supervisor()) and status <> 'draft'));
create policy guide_revisions_insert on public.guide_revisions for insert to authenticated with check (
  author_id = auth.uid() and status = 'draft' and submitted_at is null and decided_at is null
  and published_at is null and decided_by_name = '' and decision_note = '');
create policy guide_revisions_update on public.guide_revisions for update to authenticated
  using (author_id = auth.uid() or private.is_office() or private.is_supervisor())
  with check (author_id = auth.uid() or private.is_office() or private.is_supervisor());
create policy guide_revisions_delete on public.guide_revisions for delete to authenticated
  using (author_id = auth.uid() and status in ('draft', 'sent_back'));

alter table public.guide_steps enable row level security;
create policy guide_steps_select on public.guide_steps for select to authenticated using (
  exists (select 1 from public.guide_revisions r where r.id = revision_id));
create policy guide_steps_insert on public.guide_steps for insert to authenticated with check (
  exists (select 1 from public.guide_revisions r where r.id = revision_id
          and r.author_id = auth.uid() and r.status in ('draft', 'sent_back')));
create policy guide_steps_update on public.guide_steps for update to authenticated
  using (exists (select 1 from public.guide_revisions r where r.id = revision_id
                 and r.author_id = auth.uid() and r.status in ('draft', 'sent_back')))
  with check (exists (select 1 from public.guide_revisions r where r.id = revision_id
                      and r.author_id = auth.uid() and r.status in ('draft', 'sent_back')));
create policy guide_steps_delete on public.guide_steps for delete to authenticated using (
  exists (select 1 from public.guide_revisions r where r.id = revision_id
          and r.author_id = auth.uid() and r.status in ('draft', 'sent_back')));

alter table public.guide_files enable row level security;
create policy guide_files_select on public.guide_files for select to authenticated using (
  exists (select 1 from public.guide_revisions r where r.id = revision_id));
create policy guide_files_insert on public.guide_files for insert to authenticated with check (
  uploaded_by = auth.uid() and storage_path like 'guides/' || guide_id::text || '/%'
  and exists (select 1 from public.guide_revisions r where r.id = revision_id and r.guide_id = guide_files.guide_id
              and r.author_id = auth.uid() and r.status in ('draft', 'sent_back')));
create policy guide_files_delete on public.guide_files for delete to authenticated using (
  storage_path like 'guides/' || guide_id::text || '/%'
  and exists (select 1 from public.guide_revisions r where r.id = revision_id and r.guide_id = guide_files.guide_id
              and r.author_id = auth.uid() and r.status in ('draft', 'sent_back')));

-- R10: drop default grants (incl. TRUNCATE) before granting what is needed
revoke all on public.guides, public.guide_revisions, public.guide_steps, public.guide_files from anon, authenticated;
grant select, insert, update, delete on public.guides, public.guide_revisions, public.guide_steps to authenticated;
grant select, insert, delete on public.guide_files to authenticated;   -- no update: a file row is replaced, not changed

-- Start a new guide: the guide and its first draft. Returns the draft's id.
create function public.start_guide(p_title text, p_category public.guide_category) returns uuid
language plpgsql security invoker set search_path = '' as $$
declare
  v_guide uuid;
  v_revision uuid;
begin
  insert into public.guides default values returning id into v_guide;
  insert into public.guide_revisions (guide_id, title, category) values (v_guide, btrim(p_title), p_category)
    returning id into v_revision;
  return v_revision;
end $$;

-- My working copy of a guide, or a new draft copying its published version, steps and files.
create function public.start_guide_revision(p_guide_id uuid) returns uuid
language plpgsql security invoker set search_path = '' as $$
declare
  v_live uuid;
  v_revision uuid;
begin
  select id into v_revision from public.guide_revisions
    where guide_id = p_guide_id and author_id = auth.uid() and status in ('draft', 'submitted', 'sent_back');
  if found then
    return v_revision;
  end if;
  select published_revision_id into v_live from public.guides where id = p_guide_id;
  if v_live is null then
    raise exception 'this guide has no published version' using errcode = 'P0002';
  end if;
  insert into public.guide_revisions (guide_id, base_revision_id, title, summary, tools, done_looks_like, category, tags)
    select guide_id, id, title, summary, tools, done_looks_like, category, tags
    from public.guide_revisions where id = v_live
    returning id into v_revision;
  insert into public.guide_steps (revision_id, step_key, sort_order, body)
    select v_revision, step_key, sort_order, body from public.guide_steps where revision_id = v_live;
  insert into public.guide_files (guide_id, revision_id, step_id, kind, file_name, storage_path, mime_type, size_bytes)
    select f.guide_id, v_revision, ns.id, f.kind, f.file_name, f.storage_path, f.mime_type, f.size_bytes
    from public.guide_files f
    left join public.guide_steps os on os.id = f.step_id
    left join public.guide_steps ns on ns.revision_id = v_revision and ns.step_key = os.step_key
    where f.revision_id = v_live;
  return v_revision;
end $$;

-- Every step goes through RLS and the guards: a tech's call fails on one of them and the whole call is undone.
create function public.publish_guide_revision(p_revision_id uuid) returns void
language plpgsql security invoker set search_path = '' as $$
declare
  v_guide uuid;
begin
  select guide_id into v_guide from public.guide_revisions where id = p_revision_id for update;
  if not found then
    raise exception 'not found' using errcode = 'P0002';
  end if;
  update public.guide_revisions set status = 'superseded' where guide_id = v_guide and status = 'published';
  update public.guide_revisions set status = 'published' where id = p_revision_id;
  update public.guides set published_revision_id = p_revision_id where id = v_guide;
end $$;

-- shortcut: no index, the text is built per search; add a stored tsvector and a GIN index past ~2,000 guides.
create function public.search_guides(p_query text) returns table (guide_id uuid, rank real)
language sql stable security invoker set search_path = '' as $$
  select r.guide_id, ts_rank(d.doc, q.q) as rank
  from public.guide_revisions r
  cross join lateral (select to_tsvector('english'::regconfig, concat_ws(' ', r.title, r.summary, r.tools, r.done_looks_like,
           array_to_string(r.tags, ' '), (select string_agg(s.body, ' ') from public.guide_steps s where s.revision_id = r.id)))
         as doc) d
  cross join (select websearch_to_tsquery('english'::regconfig, p_query) as q) q
  where r.status = 'published' and d.doc @@ q.q
  order by 2 desc
  limit 50
$$;

revoke execute on function public.start_guide(text, public.guide_category), public.start_guide_revision(uuid),
  public.publish_guide_revision(uuid), public.search_guides(text) from public, anon;
grant execute on function public.start_guide(text, public.guide_category), public.start_guide_revision(uuid),
  public.publish_guide_revision(uuid), public.search_guides(text) to authenticated;

-- Files. Objects are never deleted: a later version may share one (shortcut: sweep unreferenced objects if they pile up).
insert into storage.buckets (id, name, public, file_size_limit) values ('guide-files', 'guide-files', false, 52428800);
-- an object opens only for whoever can read a guide_files row naming it; that table's RLS decides
create policy guide_files_read on storage.objects for select to authenticated
  using (bucket_id = 'guide-files' and exists (select 1 from public.guide_files f where f.storage_path = objects.name));
create policy guide_files_upload on storage.objects for insert to authenticated with check (
  bucket_id = 'guide-files' and (storage.foldername(objects.name))[1] = 'guides'
  and exists (select 1 from public.guides g where g.id::text = (storage.foldername(objects.name))[2]));
