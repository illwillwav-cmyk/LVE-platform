-- Folders in the field guide. A version's folder (a free name, like "UniFi"), so it changes through the same edit and
-- approval as the category and tags. No folder = "Other" on the screen. Trimmed, 1–60 characters, no dollar figure.

alter table public.guide_revisions add column folder text null
  constraint guide_revisions_folder check (folder is null or (folder = btrim(folder) and folder <> '' and char_length(folder) <= 60));

alter table public.guide_revisions drop constraint guide_revisions_no_price,
  add constraint guide_revisions_no_price check (concat_ws(' ', title, summary, tools, done_looks_like, decision_note,
    array_to_string(tags, ' '), folder) !~ '\$\s*[0-9]');

-- As 20261201140000, and the folder comes along to the new version. (Publishing only moves statuses: nothing to copy.)
create or replace function public.start_guide_revision(p_guide_id uuid) returns uuid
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
  insert into public.guide_revisions (guide_id, base_revision_id, title, summary, tools, done_looks_like, category, tags, folder)
    select guide_id, id, title, summary, tools, done_looks_like, category, tags, folder
    from public.guide_revisions where id = v_live
    returning id into v_revision;
  insert into public.guide_steps (revision_id, step_key, sort_order, body)
    select v_revision, step_key, sort_order, body from public.guide_steps where revision_id = v_live;
  insert into public.guide_files (guide_id, revision_id, step_id, kind, file_name, storage_path, mime_type, size_bytes, caption)
    select f.guide_id, v_revision, ns.id, f.kind, f.file_name, f.storage_path, f.mime_type, f.size_bytes, f.caption
    from public.guide_files f
    left join public.guide_steps os on os.id = f.step_id
    left join public.guide_steps ns on ns.revision_id = v_revision and ns.step_key = os.step_key
    where f.revision_id = v_live
    order by f.created_at, f.id;   -- the guide shows photos in the order they were added
  return v_revision;
end $$;
