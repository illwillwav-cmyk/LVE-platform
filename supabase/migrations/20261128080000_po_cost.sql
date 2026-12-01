-- Office-only PO line unit costs and vendor email (Slice 9: Purchasing Money).
-- Tech and supervisor roles never read or write job_purchase_order_item_costs or suppliers.

create table public.job_purchase_order_item_costs (
  po_item_id uuid primary key references public.job_purchase_order_items (id) on delete cascade,
  unit_cost_cents numeric(12, 4) not null default 0 check (unit_cost_cents >= 0),
  updated_at timestamptz not null default now()
);

alter table public.job_purchase_order_item_costs enable row level security;

revoke all on public.job_purchase_order_item_costs from anon, authenticated;
grant select, insert, update, delete on public.job_purchase_order_item_costs to authenticated;

create policy job_po_item_costs_office on public.job_purchase_order_item_costs
  for all to authenticated
  using (private.is_office())
  with check (private.is_office());

create or replace function private.touch_po_cost_updated_at()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

revoke all on function private.touch_po_cost_updated_at() from public, anon;

create trigger job_po_item_costs_touch
  before update on public.job_purchase_order_item_costs
  for each row execute function private.touch_po_cost_updated_at();

create or replace function private.po_line_default_cost()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  insert into public.job_purchase_order_item_costs (po_item_id, unit_cost_cents)
  values (
    new.id,
    -- a credit or rebate item can carry a negative catalogue cost; a PO line costs at least 0
    greatest(coalesce((select i.unit_cost_cents from public.items i where i.id = new.item_id), 0), 0)
  )
  on conflict do nothing;
  return new;
end;
$$;

revoke all on function private.po_line_default_cost() from public, anon;

create trigger job_po_items_default_cost
  after insert on public.job_purchase_order_items
  for each row execute function private.po_line_default_cost();

-- Backfill one cost row for every existing PO line, at its item's current cost (never below 0) or 0.
insert into public.job_purchase_order_item_costs (po_item_id, unit_cost_cents)
select
  poi.id,
  greatest(coalesce(i.unit_cost_cents, 0), 0)
from public.job_purchase_order_items poi
left join public.items i on i.id = poi.item_id
on conflict do nothing;

alter table public.suppliers add column email text not null default '';
