-- Single row holding the Jobber OAuth tokens and sync state. Only the server's admin client (service_role) reads it.
create table public.jobber_connection (
  id boolean primary key default true check (id),
  created_at timestamptz not null default now(),
  access_token text null,
  refresh_token text null,
  access_expires_at timestamptz null,
  refresh_started_at timestamptz null,
  sync_started_at timestamptz null,
  account_id text null,
  account_name text null,
  needs_reauth boolean not null default false,
  items_imported_at timestamptz null,
  customers_synced_at timestamptz null,
  last_sync_error text null
);
insert into public.jobber_connection default values;

-- RLS on with NO policies: anon and authenticated can never reach the tokens (service_role bypasses RLS).
alter table public.jobber_connection enable row level security;

-- R10: drop default grants first, so office and tech users get a permission error, not an empty result
revoke all on public.jobber_connection from anon, authenticated;
grant select, insert, update on public.jobber_connection to service_role;

-- The refresh lease, stamped and compared on the database clock so app-server clock skew cannot let two refreshes overlap.
-- Security invoker (the catalogue guard forbids definer functions): only service_role, which bypasses RLS, may call it.
create function public.claim_jobber_refresh() returns boolean
language sql security invoker set search_path = '' as $$
  with claimed as (
    update public.jobber_connection set refresh_started_at = now()
    where refresh_started_at is null or refresh_started_at < now() - interval '30 seconds'
    returning 1)
  select count(*) = 1 from claimed
$$;
revoke execute on function public.claim_jobber_refresh() from public, anon, authenticated;
grant execute on function public.claim_jobber_refresh() to service_role;

-- Customers and their sites, pulled from Jobber. No money here, but office-only like every stage 1 table.
create table public.customers (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  jobber_id text not null default '' unique,
  name text not null default '',
  company_name text not null default '',
  email text not null default '',
  phone text not null default '',
  is_archived boolean not null default false
);
create table public.properties (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  jobber_id text not null default '' unique,
  customer_id uuid not null references public.customers on delete cascade,
  street1 text not null default '',
  street2 text not null default '',
  city text not null default '',
  province text not null default '',
  postal_code text not null default '',
  country text not null default '',
  is_archived boolean not null default false
);
alter table public.customers enable row level security;
create policy customers_office on public.customers for all to authenticated
  using (private.is_office()) with check (private.is_office());
alter table public.properties enable row level security;
create policy properties_office on public.properties for all to authenticated
  using (private.is_office()) with check (private.is_office());
-- R10. No delete: Jobber is the source of truth and a sync only ever archives.
revoke all on public.customers, public.properties from anon, authenticated;
grant select, insert, update on public.customers, public.properties to authenticated;

-- One-time item import. Insert-only: a re-run never overwrites what the office has edited since.
create function public.import_jobber_items(p_items jsonb) returns table (imported int, skipped int)
language plpgsql security invoker set search_path = '' as $$
begin
  -- RLS alone would let a tech call this with a payload that touches no rows.
  if not private.is_office() then raise exception 'office only' using errcode = '42501'; end if;
  insert into public.items (jobber_id, name, description, category, unit_cost_cents)
    select x.jobber_id, x.name, x.description, x.category, x.unit_cost_cents
    from jsonb_to_recordset(p_items) as x(jobber_id text, name text, description text, category text, unit_cost_cents numeric)
  on conflict (jobber_id) do nothing;
  get diagnostics imported = row_count;
  skipped := jsonb_array_length(p_items) - imported;
  return next;
end $$;

-- The whole customer pull in one transaction. Nothing is ever deleted, so estimates keep their customer and site.
create function public.apply_customer_sync(p_customers jsonb, p_properties jsonb)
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
    and not exists (select 1 from jsonb_array_elements(p_customers) e where e->>'jobber_id' = c.jobber_id);
  get diagnostics archived = row_count;
  update public.properties p set is_archived = true
  where not p.is_archived
    and not exists (select 1 from jsonb_array_elements(coalesce(p_properties, '[]')) e where e->>'jobber_id' = p.jobber_id);
  return next;
end $$;

revoke execute on function public.import_jobber_items(jsonb), public.apply_customer_sync(jsonb, jsonb) from public, anon;
grant execute on function public.import_jobber_items(jsonb), public.apply_customer_sync(jsonb, jsonb) to authenticated;

-- The customer-sync lease (5 minutes), plus the 15-minute freshness check unless forced, both on the database clock.
create function public.claim_jobber_sync(p_force boolean) returns boolean
language sql security invoker set search_path = '' as $$
  with claimed as (
    update public.jobber_connection set sync_started_at = now()
    where (sync_started_at is null or sync_started_at < now() - interval '5 minutes')
      and (p_force or customers_synced_at is null or customers_synced_at < now() - interval '15 minutes')
    returning 1)
  select count(*) = 1 from claimed
$$;
revoke execute on function public.claim_jobber_sync(boolean) from public, anon, authenticated;
grant execute on function public.claim_jobber_sync(boolean) to service_role;
