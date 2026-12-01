-- Stores the linked Jobber Draft quote metadata when an LVE estimate is pushed to Jobber.
-- Estimates are office-only (behind the Tech Wall), so existing RLS on public.estimates applies.

alter table public.estimates
  add column if not exists jobber_quote_id text null,
  add column if not exists jobber_quote_number text null,
  add column if not exists jobber_quote_url text null,
  add column if not exists jobber_pushed_at timestamptz null;

create index if not exists estimates_jobber_quote_id_idx
  on public.estimates (jobber_quote_id)
  where jobber_quote_id is not null;
