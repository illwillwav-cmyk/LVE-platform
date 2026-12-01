-- Find a site by job number (LVE or Jobber), address, customer, Jobber job title, or any note. Office only, one row per
-- site (best reason first: job, address, customer, note), at most 50. A customer note matches every site of the customer.
create function public.search_sites(q text)
returns table (property_id uuid, address text, customer_name text, matched text, snippet text, is_archived boolean)
language plpgsql stable security invoker set search_path = '' as $$
declare
  v_q text := trim(coalesce(q, ''));
  v_pat text;
  v_num int;
begin
  if not private.is_office() then raise exception 'office only' using errcode = '42501'; end if;
  if length(v_q) < 2 then return; end if;
  v_pat := '%' || replace(replace(replace(v_q, '\', '\\'), '%', '\%'), '_', '\_') || '%';
  v_num := nullif(substring(v_q from '^(?:[jJ]-?)?(\d{1,6})$'), '')::int;

  return query
  with hit as (
    select j.property_id, 1 as pri, j.job_number as num, 'job #' || j.job_number as matched, j.title as snippet
      from public.jobs j where v_num is not null and j.job_number = v_num and j.property_id is not null
    union all
    select j.property_id, 1, j.job_number, 'job #' || j.job_number, j.title
      from public.jobber_jobs j where j.property_id is not null and (j.job_number = v_num or j.title ilike v_pat)
    union all
    select p.id, 2, null, 'address', ''
      from public.properties p
     where concat_ws(' ', p.street1, p.street2, p.city, p.province, p.postal_code) ilike v_pat
    union all
    select p.id, 3, null, 'customer', ''
      from public.properties p join public.customers c on c.id = p.customer_id
     where c.name ilike v_pat or c.company_name ilike v_pat
    union all
    select n.property_id, 4, null, 'note', left(n.body, 120) from public.site_notes n where n.body ilike v_pat
    union all
    select n.property_id, 4, null, 'note', left(n.body, 120)
      from public.jobber_notes n where n.property_id is not null and n.body ilike v_pat
    union all
    select p.id, 4, null, 'note', left(n.body, 120)
      from public.jobber_notes n join public.properties p on p.customer_id = n.customer_id
     where n.property_id is null and n.body ilike v_pat
  ), best as (
    select distinct on (h.property_id) h.property_id, h.pri, h.num, h.matched, h.snippet from hit h order by h.property_id, h.pri, h.num desc nulls last
  )
  select p.id,
         concat_ws(', ', nullif(p.street1, ''), nullif(p.street2, ''), nullif(p.city, ''), nullif(p.province, ''), nullif(p.postal_code, '')),
         coalesce(nullif(c.name, ''), c.company_name), b.matched, b.snippet, p.is_archived
    from best b
    join public.properties p on p.id = b.property_id
    join public.customers c on c.id = p.customer_id
   order by b.pri, p.is_archived, b.num desc nulls last, 2
   limit 50;
end $$;
revoke execute on function public.search_sites(text) from public, anon;
grant execute on function public.search_sites(text) to authenticated;
