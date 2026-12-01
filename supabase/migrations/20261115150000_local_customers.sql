-- A customer or site not yet in Jobber can be added here. Its jobber_id is 'local:<uuid>', so every hand-added row is
-- distinct under the unique constraint, and a Jobber sync never archives it.
alter table public.customers alter column jobber_id set default 'local:' || gen_random_uuid()::text;
alter table public.properties alter column jobber_id set default 'local:' || gen_random_uuid()::text;

-- The whole customer pull in one transaction. Nothing is ever deleted, so estimates keep their customer and site.
create or replace function public.apply_customer_sync(p_customers jsonb, p_properties jsonb)
returns table (customers int, properties int, archived int)
language plpgsql security invoker set search_path = '' as $$
#variable_conflict use_column
begin
  if not private.is_office() then raise exception 'office only' using errcode = '42501'; end if;
  -- An empty reply is a failed pull, never "every customer was deleted in Jobber".
  if coalesce(jsonb_array_length(p_customers), 0) = 0 then raise exception 'empty customer sync'; end if;

  insert into public.customers (jobber_id, name, company_name, email, phone, is_archived)
    select x.jobber_id, x.name, x.company_name, x.email, x.phone, x.is_archived
    from jsonb_to_recordset(p_customers)
      as x(jobber_id text, name text, company_name text, email text, phone text, is_archived boolean)
  on conflict (jobber_id) do update set name = excluded.name, company_name = excluded.company_name,
    email = excluded.email, phone = excluded.phone, is_archived = excluded.is_archived;
  get diagnostics customers = row_count;

  insert into public.properties (jobber_id, customer_id, street1, street2, city, province, postal_code, country)
    select x.jobber_id, c.id, x.street1, x.street2, x.city, x.province, x.postal_code, x.country
    from jsonb_to_recordset(coalesce(p_properties, '[]'))
      as x(jobber_id text, customer_jobber_id text, street1 text, street2 text, city text, province text, postal_code text, country text)
    join public.customers c on c.jobber_id = x.customer_jobber_id
  on conflict (jobber_id) do update set customer_id = excluded.customer_id, street1 = excluded.street1,
    street2 = excluded.street2, city = excluded.city, province = excluded.province,
    postal_code = excluded.postal_code, country = excluded.country, is_archived = false;
  get diagnostics properties = row_count;

  -- R4: the count is customers archived by this sync; properties are archived too but not counted.
  update public.customers c set is_archived = true
  where not c.is_archived
    and c.jobber_id not like 'local:%'
    and not exists (select 1 from jsonb_array_elements(p_customers) e where e->>'jobber_id' = c.jobber_id);
  get diagnostics archived = row_count;
  update public.properties p set is_archived = true
  where not p.is_archived
    and p.jobber_id not like 'local:%'
    and not exists (select 1 from jsonb_array_elements(coalesce(p_properties, '[]')) e where e->>'jobber_id' = p.jobber_id);
  return next;
end $$;

revoke execute on function public.apply_customer_sync(jsonb, jsonb) from public, anon;
grant execute on function public.apply_customer_sync(jsonb, jsonb) to authenticated;
