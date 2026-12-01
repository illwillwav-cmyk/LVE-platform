-- Jobber customers and sites in full: every contact, billing address, tags, lead details, custom fields and links.
-- The existing email and phone columns keep the primary ones, so every current reader is unchanged.
-- (Jobber history is read live from Jobber when the office opens a customer or site; nothing is stored.)

alter table public.customers
  add column first_name text not null default '',
  add column last_name text not null default '',
  add column is_company boolean not null default false,
  add column is_lead boolean not null default false,
  add column lead_source text not null default '',
  add column emails jsonb not null default '[]' check (jsonb_typeof(emails) = 'array'),   -- [{address, label, primary}]
  add column phones jsonb not null default '[]' check (jsonb_typeof(phones) = 'array'),   -- [{number, label, primary, sms_allowed}]
  add column billing_street1 text not null default '',
  add column billing_street2 text not null default '',
  add column billing_city text not null default '',
  add column billing_province text not null default '',
  add column billing_postal_code text not null default '',
  add column billing_country text not null default '',
  add column tags text[] not null default '{}',
  add column custom_fields jsonb not null default '[]' check (jsonb_typeof(custom_fields) = 'array'),   -- [{label, value}]
  add column jobber_url text not null default '',
  add column jobber_updated_at timestamptz null;

alter table public.properties
  add column name text not null default '',
  add column is_billing boolean not null default false,
  add column custom_fields jsonb not null default '[]' check (jsonb_typeof(custom_fields) = 'array'),
  add column jobber_url text not null default '';

-- The office's in-app sync (lib/jobber/sync.ts). Nothing is ever deleted, so estimates keep their customer and site.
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

  -- Details only from rows that carry them ("details" present): a pull that could not read them keeps what is saved.
  update public.customers c set first_name = d.first_name, last_name = d.last_name, is_company = d.is_company,
      is_lead = d.is_lead, lead_source = d.lead_source, emails = d.emails, phones = d.phones,
      billing_street1 = d.billing_street1, billing_street2 = d.billing_street2, billing_city = d.billing_city,
      billing_province = d.billing_province, billing_postal_code = d.billing_postal_code, billing_country = d.billing_country,
      tags = d.tags, custom_fields = d.custom_fields, jobber_url = d.jobber_url, jobber_updated_at = d.jobber_updated_at
    from (select e->>'jobber_id' as jobber_id, x.*
          from jsonb_array_elements(p_customers) e,
            jsonb_to_record(e->'details') as x(first_name text, last_name text, is_company boolean, is_lead boolean,
              lead_source text, emails jsonb, phones jsonb, billing_street1 text, billing_street2 text, billing_city text,
              billing_province text, billing_postal_code text, billing_country text, tags text[], custom_fields jsonb,
              jobber_url text, jobber_updated_at timestamptz)
          where jsonb_typeof(e->'details') = 'object') d
    where c.jobber_id = d.jobber_id;

  insert into public.properties (jobber_id, customer_id, street1, street2, city, province, postal_code, country)
    select x.jobber_id, c.id, x.street1, x.street2, x.city, x.province, x.postal_code, x.country
    from jsonb_to_recordset(coalesce(p_properties, '[]'))
      as x(jobber_id text, customer_jobber_id text, street1 text, street2 text, city text, province text, postal_code text, country text)
    join public.customers c on c.jobber_id = x.customer_jobber_id
  on conflict (jobber_id) do update set customer_id = excluded.customer_id, street1 = excluded.street1,
    street2 = excluded.street2, city = excluded.city, province = excluded.province,
    postal_code = excluded.postal_code, country = excluded.country, is_archived = false;
  get diagnostics properties = row_count;

  update public.properties p set name = d.name, is_billing = d.is_billing, custom_fields = d.custom_fields, jobber_url = d.jobber_url
    from (select e->>'jobber_id' as jobber_id, x.*
          from jsonb_array_elements(coalesce(p_properties, '[]')) e,
            jsonb_to_record(e->'details') as x(name text, is_billing boolean, custom_fields jsonb, jobber_url text)
          where jsonb_typeof(e->'details') = 'object') d
    where p.jobber_id = d.jobber_id;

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
