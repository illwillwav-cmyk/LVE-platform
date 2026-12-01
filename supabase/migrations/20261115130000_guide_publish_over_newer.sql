-- Stage 4 review: a version written against an older live version is not published over a newer edit unless the lead
-- has seen that and says so (p_over_newer). Nothing is merged; the newer edit stays in the history either way.
drop function public.publish_guide_revision(uuid);

create function public.publish_guide_revision(p_revision_id uuid, p_over_newer boolean default false) returns void
language plpgsql security invoker set search_path = '' as $$
declare
  v_guide uuid;
  v_base uuid;
  v_live uuid;
begin
  select guide_id, base_revision_id into v_guide, v_base from public.guide_revisions where id = p_revision_id for update;
  if not found then
    raise exception 'not found' using errcode = 'P0002';
  end if;
  -- locks the guide, so two publishes of the same guide take turns and the second sees the first's version
  select published_revision_id into v_live from public.guides where id = v_guide for update;
  if v_base is distinct from v_live and v_live is not null and not p_over_newer then
    raise exception 'written against an older version' using errcode = '55000';
  end if;
  update public.guide_revisions set status = 'superseded' where guide_id = v_guide and status = 'published';
  update public.guide_revisions set status = 'published' where id = p_revision_id;
  update public.guides set published_revision_id = p_revision_id where id = v_guide;
end $$;
revoke execute on function public.publish_guide_revision(uuid, boolean) from public, anon;
grant execute on function public.publish_guide_revision(uuid, boolean) to authenticated;
