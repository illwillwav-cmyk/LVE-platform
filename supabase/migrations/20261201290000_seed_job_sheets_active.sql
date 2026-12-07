-- Job plans: a complete or cancelled job is read only, so opening its Plans adds no sheets (seed_job_sheets returns 0).
-- create or replace keeps 20261201260000's grants (authenticated only).
create or replace function public.seed_job_sheets(p_job uuid) returns int
language plpgsql security definer set search_path = '' as $$
declare
  v_n int;
begin
  if not private.sees_job(p_job) then raise exception 'not on this job' using errcode = '42501'; end if;
  if not exists (select 1 from public.jobs where id = p_job and status = 'active') then return 0; end if;
  insert into public.job_sheets (job_id, takeoff_sheet_id, page_no, images, page_box, page_rotate, rotation, user_unit,
                                 sheet_number, sort_order)
    select p_job, s.id, s.page_no, s.images, s.page_box, s.page_rotate, s.rotation, s.user_unit, s.name,
           coalesce((select max(sort_order) from public.job_sheets where job_id = p_job), 0)
             + row_number() over (order by d.created_at, d.id, s.page_no)
    from public.jobs j
    join public.takeoff_drawings d on d.estimate_id = j.estimate_id
    join public.takeoff_sheets s on s.drawing_id = d.id
    where j.id = p_job and not exists (select 1 from public.job_sheets js where js.job_id = p_job and js.takeoff_sheet_id = s.id)
    on conflict (job_id, takeoff_sheet_id) do nothing;
  get diagnostics v_n = row_count;
  return v_n;
end $$;
