-- Vendors (the screens say "Vendor"): an office-only pick-list for items. Names are trimmed and unique ignoring
-- case. A supervisor still reads items.supplier_id, but RLS gives them no supplier row, so no join shows a name.
create table public.suppliers (
  id uuid primary key default gen_random_uuid(),
  name text not null check (btrim(name) <> ''),
  created_at timestamptz not null default now()
);
create unique index suppliers_name_key on public.suppliers (lower(btrim(name)));
alter table public.suppliers enable row level security;
create policy suppliers_office on public.suppliers for all to authenticated
  using (private.is_office()) with check (private.is_office());
revoke all on public.suppliers from anon, authenticated;
grant select, insert, update, delete on public.suppliers to authenticated;

alter table public.items add column supplier_id uuid null references public.suppliers on delete set null;
create index items_supplier_id_idx on public.items (supplier_id);
