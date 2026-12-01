-- Stage 4: tips from the crew on a published guide, with one level of replies and photos. The author changes or deletes
-- a tip for 15 minutes; the office and supervisors hide it or send it to the guide, and never rewrite it.
-- Tech table: NO price, cost or total column, ever, and no dollar figure in its text.

create table public.guide_comments (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  guide_id uuid not null references public.guides on delete cascade,
  parent_id uuid null references public.guide_comments on delete restrict,   -- a tip with replies is not deleted
  step_key uuid null,                                                         -- pinned to a step, across versions
  author_id uuid not null references public.profiles,   -- stamped by trigger
  author_name text not null default '',                 -- stamped by trigger
  body text not null check (btrim(body) <> '') check (body !~ '\$\s*[0-9]'),
  edited_at timestamptz null,
  hidden_at timestamptz null,
  promoted_at timestamptz null,
  hidden_by_name text not null default '',
  promoted_by_name text not null default ''
);
create index guide_comments_guide_id_idx on public.guide_comments (guide_id);
create index guide_comments_parent_id_idx on public.guide_comments (parent_id) where parent_id is not null;

-- a tip's photo hangs on the tip
alter table public.guide_files add column comment_id uuid null references public.guide_comments on delete cascade,
  drop constraint guide_files_parent,
  add constraint guide_files_parent check (num_nonnulls(revision_id, review_id, comment_id) = 1);
create index guide_files_comment_id_idx on public.guide_files (comment_id) where comment_id is not null;

create trigger guide_comments_stamp_author before insert on public.guide_comments
  for each row execute function private.stamp_author();

-- One level of replies, on the same guide; the moderation stamps are the database's, never the client's.
create function private.guard_guide_comment_insert() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if new.parent_id is not null and exists (select 1 from public.guide_comments p where p.id = new.parent_id
       and (p.parent_id is not null or p.guide_id <> new.guide_id)) then
    raise exception 'reply to the first tip, on the same guide' using errcode = '23514';
  end if;
  new.edited_at := null; new.hidden_at := null; new.promoted_at := null; new.hidden_by_name := ''; new.promoted_by_name := '';
  return new;
end $$;
revoke execute on function private.guard_guide_comment_insert() from public, anon;
create trigger guide_comments_guard_insert before insert on public.guide_comments
  for each row execute function private.guard_guide_comment_insert();

-- The first rule that matches decides: (1) the author changes the words, for 15 minutes (leads are authors too);
-- (2) a lead hides, shows or sends it to the guide; (3) nothing else: a lead never rewrites someone else's words.
create function private.guard_guide_comment_update() returns trigger
language plpgsql security invoker set search_path = '' as $$
declare
  v_name text;
begin
  if to_jsonb(new) - 'body' = to_jsonb(old) - 'body' and old.author_id = auth.uid() then
    if clock_timestamp() - old.created_at > interval '15 minutes' then
      raise exception 'a tip can be changed for 15 minutes' using errcode = '42501';
    end if;
    new.edited_at := clock_timestamp();
    return new;
  end if;
  if (private.is_office() or private.is_supervisor())
     and to_jsonb(new) - array['hidden_at', 'promoted_at'] = to_jsonb(old) - array['hidden_at', 'promoted_at'] then
    v_name := coalesce((select full_name from public.profiles where id = auth.uid()), '');
    if new.hidden_at is distinct from old.hidden_at then
      new.hidden_at := case when new.hidden_at is null then null else clock_timestamp() end;
      new.hidden_by_name := case when new.hidden_at is null then '' else v_name end;
    end if;
    if new.promoted_at is distinct from old.promoted_at then
      new.promoted_at := case when new.promoted_at is null then null else clock_timestamp() end;
      new.promoted_by_name := case when new.promoted_at is null then '' else v_name end;
    end if;
    return new;
  end if;
  raise exception 'this tip cannot be changed' using errcode = '42501';
end $$;
revoke execute on function private.guard_guide_comment_update() from public, anon;
create trigger guide_comments_guard_update before update on public.guide_comments
  for each row execute function private.guard_guide_comment_update();

alter table public.guide_comments enable row level security;
create policy guide_comments_select on public.guide_comments for select to authenticated
  using (hidden_at is null or author_id = auth.uid() or private.is_office() or private.is_supervisor());
create policy guide_comments_insert on public.guide_comments for insert to authenticated with check (
  author_id = auth.uid()
  and exists (select 1 from public.guides g where g.id = guide_id and g.published_revision_id is not null));
create policy guide_comments_update on public.guide_comments for update to authenticated
  using (author_id = auth.uid() or private.is_office() or private.is_supervisor())
  with check (author_id = auth.uid() or private.is_office() or private.is_supervisor());
create policy guide_comments_delete on public.guide_comments for delete to authenticated
  using (author_id = auth.uid() and created_at > now() - interval '15 minutes');

-- R10: drop default grants (incl. TRUNCATE) before granting what is needed
revoke all on public.guide_comments from anon, authenticated;
grant select, insert, update, delete on public.guide_comments to authenticated;

-- guide_files: a tip's photo is seen by whoever reads the tip, and added by the tip's author
drop policy guide_files_select on public.guide_files;
create policy guide_files_select on public.guide_files for select to authenticated using (
  exists (select 1 from public.guide_revisions r where r.id = revision_id)
  or exists (select 1 from public.guide_reviews v where v.id = review_id)
  or exists (select 1 from public.guide_comments c where c.id = comment_id));
create policy guide_files_insert_comment on public.guide_files for insert to authenticated with check (
  uploaded_by = auth.uid() and step_id is null and storage_path like 'guides/' || guide_id::text || '/%'
  and exists (select 1 from public.guide_comments c where c.id = comment_id and c.guide_id = guide_files.guide_id
              and c.author_id = auth.uid()));
