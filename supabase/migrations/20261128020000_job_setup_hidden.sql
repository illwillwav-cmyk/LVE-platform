alter table public.jobs add column setup_hidden text[] not null default '{}'
  constraint jobs_setup_hidden_keys check (setup_hidden <@ array['site_address','site_contact','scope','tasks','crew','prints','all']::text[]);

-- Owner decision 3: jobs that exist now never show the list.
update public.jobs set setup_hidden = '{all}';
