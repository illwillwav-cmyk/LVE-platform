-- Cable sold by the box or reel: the feet in one. Null = sold by the foot. Not money, so it reads wherever items do.
alter table public.items add column package_feet numeric null check (package_feet is null or package_feet > 0);

-- The crew's material list shows "To order" in whole boxes, but a tech reads no items. This gives the box size of the
-- items on one job's material list: security invoker, so job_materials' own policy decides whose job it is, and only the
-- box size lookup runs as the owner. private is not exposed over the API, so package_feet_of is reachable only from here.
create function private.package_feet_of(p_item_id uuid) returns numeric
language sql stable security definer set search_path = '' as $$
  select package_feet from public.items where id = p_item_id
$$;
revoke execute on function private.package_feet_of(uuid) from public, anon;
grant execute on function private.package_feet_of(uuid) to authenticated;

create function public.job_package_feet(p_job_id uuid) returns table (item_id uuid, package_feet numeric)
language sql stable security invoker set search_path = '' as $$
  select m.item_id, f.package_feet
  from (select distinct jm.item_id from public.job_materials jm where jm.job_id = p_job_id and jm.item_id is not null) m
  cross join lateral (select private.package_feet_of(m.item_id) as package_feet) f
  where f.package_feet is not null
$$;
revoke execute on function public.job_package_feet(uuid) from public, anon;
grant execute on function public.job_package_feet(uuid) to authenticated;
