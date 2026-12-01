-- An open phase takes its customer and site from its project, so the proposal and the phase jobs name the same place.

create function private.sync_project_phases() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  update public.estimates set customer_id = new.customer_id, property_id = new.property_id
    where parent_estimate_id = new.id and status in ('draft', 'sent', 'viewed');
  return null;
end $$;
revoke execute on function private.sync_project_phases() from public, anon;
create trigger estimates_project_sync after update of customer_id, property_id on public.estimates
  for each row when (new.is_project and (old.customer_id, old.property_id) is distinct from (new.customer_id, new.property_id))
  execute function private.sync_project_phases();

create function private.guard_phase_site() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if new.status in ('draft', 'sent', 'viewed') and exists (
       select 1 from public.estimates p where p.id = new.parent_estimate_id
       and (p.customer_id, p.property_id) is distinct from (new.customer_id, new.property_id)) then
    raise exception 'a phase takes its customer and site from its project';
  end if;
  return new;
end $$;
revoke execute on function private.guard_phase_site() from public, anon;
create trigger estimates_phase_site_guard before update of customer_id, property_id on public.estimates
  for each row when (new.parent_estimate_id is not null and (old.customer_id, old.property_id) is distinct from (new.customer_id, new.property_id))
  execute function private.guard_phase_site();
