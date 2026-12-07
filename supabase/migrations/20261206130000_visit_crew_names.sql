-- Crew names on the tech's visit card (docs/superpowers/specs/2026-12-06-lve-studio-phone-screens-design.md, owner
-- answer: techs may see the first names and initials of the other crew on their own visits).
-- A tech cannot read other profiles (profiles RLS), so this is a narrow security definer read: for each visit id
-- given, the OTHER people assigned to it, first name and initials only, and only when the caller is assigned to that
-- same visit, the visit is not cancelled and its job is not cancelled. Nothing else of a profile leaves.
-- The checks are written out here: inside a security definer, row-level security is off, so a helper that leans on it
-- (private.can_see_job reads public.jobs under the caller's RLS) would pass everything.
create function public.visit_crew(p_schedule_ids uuid[])
returns table (schedule_id uuid, first_name text, initials text)
language sql stable security definer set search_path = '' as $$
  select a.schedule_id,
         w.words[1],
         upper(left(w.words[1], 1) || case when cardinality(w.words) > 1 then left(w.words[cardinality(w.words)], 1) else '' end)
  from public.job_schedule_assignees a
  join public.job_schedules s on s.id = a.schedule_id and s.job_id = a.job_id
  join public.jobs j on j.id = a.job_id
  join public.profiles p on p.id = a.user_id
  cross join lateral (select regexp_split_to_array(btrim(p.full_name), '\s+') as words) w
  where a.schedule_id = any(p_schedule_ids)
    and auth.uid() is not null
    and a.user_id <> auth.uid()
    and s.status <> 'cancelled'
    and j.status <> 'cancelled'
    and btrim(p.full_name) <> ''
    and exists (select 1 from public.job_schedule_assignees me
                where me.schedule_id = a.schedule_id and me.user_id = auth.uid())
  order by a.schedule_id, w.words[1]
$$;
revoke execute on function public.visit_crew(uuid[]) from public, anon;
grant execute on function public.visit_crew(uuid[]) to authenticated;
