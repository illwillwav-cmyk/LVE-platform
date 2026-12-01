-- A note with no created time takes its job's Jobber updated time, else now, instead of failing the insert.
create or replace function public.import_jobber_jobs(p_jobs jsonb, p_notes jsonb) returns table (imported int)
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_office() then raise exception 'office only' using errcode = '42501'; end if;

  with x as (
    select x.*, c.id as customer_id, p.id as property_id
    from jsonb_to_recordset(coalesce(p_jobs, '[]')) as x(jobber_id text, job_number int, client_jobber_id text,
      property_jobber_id text, title text, status text, start_at timestamptz, end_at timestamptz, completed_at timestamptz,
      total_cents bigint, instructions text, jobber_url text, jobber_updated_at timestamptz)
    join public.customers c on c.jobber_id = x.client_jobber_id
    left join public.properties p on p.jobber_id = x.property_jobber_id and x.property_jobber_id is not null
  ), up as (
    insert into public.jobber_jobs as t (jobber_id, job_number, customer_id, property_id, title, status, start_at, end_at,
                                         completed_at, total_cents, instructions, jobber_url, jobber_updated_at)
      select jobber_id, job_number, customer_id, property_id, coalesce(title, ''), coalesce(status, ''), start_at, end_at,
             completed_at, coalesce(total_cents, 0), coalesce(instructions, ''), coalesce(jobber_url, ''), jobber_updated_at
      from x
    on conflict (jobber_id) do update set job_number = excluded.job_number, customer_id = excluded.customer_id,
      property_id = excluded.property_id, title = excluded.title, status = excluded.status, start_at = excluded.start_at,
      end_at = excluded.end_at, completed_at = excluded.completed_at, total_cents = excluded.total_cents,
      instructions = excluded.instructions, jobber_url = excluded.jobber_url, jobber_updated_at = excluded.jobber_updated_at
    where excluded.jobber_updated_at > t.jobber_updated_at or t.jobber_updated_at is null
       or t.customer_id <> excluded.customer_id or t.property_id is distinct from excluded.property_id
  )
  select count(*)::int into imported from x;

  -- a separate statement, so job notes see the jobs just written
  insert into public.jobber_notes as t (jobber_id, kind, customer_id, property_id, jobber_job_id, job_number, body,
                                        author_name, created_at, jobber_url)
    select n.jobber_id, n.kind, coalesce(j.customer_id, c.id), j.property_id, j.jobber_id, j.job_number,
           coalesce(n.body, ''), coalesce(n.author_name, ''), coalesce(n.created_at, j.jobber_updated_at, now()), coalesce(n.jobber_url, '')
    from jsonb_to_recordset(coalesce(p_notes, '[]')) as n(jobber_id text, kind text, job_jobber_id text,
      client_jobber_id text, body text, author_name text, created_at timestamptz, jobber_url text)
    left join public.jobber_jobs j on n.kind <> 'customer' and j.jobber_id = n.job_jobber_id
    left join public.customers c on n.kind = 'customer' and c.jobber_id = n.client_jobber_id
    where j.id is not null or c.id is not null
  on conflict (jobber_id) do update set kind = excluded.kind, customer_id = excluded.customer_id,
    property_id = excluded.property_id, jobber_job_id = excluded.jobber_job_id, job_number = excluded.job_number,
    body = excluded.body, author_name = excluded.author_name, created_at = excluded.created_at, jobber_url = excluded.jobber_url
  where (t.kind, t.customer_id, t.property_id, t.jobber_job_id, t.job_number, t.body, t.author_name, t.created_at, t.jobber_url)
        is distinct from (excluded.kind, excluded.customer_id, excluded.property_id, excluded.jobber_job_id,
                          excluded.job_number, excluded.body, excluded.author_name, excluded.created_at, excluded.jobber_url);
  return next;
end $$;
revoke execute on function public.import_jobber_jobs(jsonb, jsonb) from public, anon;
grant execute on function public.import_jobber_jobs(jsonb, jsonb) to authenticated;
