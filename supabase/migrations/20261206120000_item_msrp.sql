-- MSRP (list price) on a catalogue item, for reference only: the office sees it on the Items page and in an estimate line's
-- catalog item dialog. Nothing prices from it, and no proposal, export or crew screen reads it.
-- Whole cents (bigint), as the spec asks; null = not known.
-- Grants and RLS: items already revokes Supabase's default grants (20261114013018_library.sql) and lets only the office
-- (items_office) and those who may see prices (items_select_supervisor) read a row, so this column is as private as
-- unit_cost_cents. No crew view or security definer function selects items.* (they name their columns), so none exposes it.
alter table public.items add column msrp_cents bigint null check (msrp_cents is null or msrp_cents >= 0);
comment on column public.items.msrp_cents is 'MSRP in cents, reference only: never on proposals, exports or crew screens';
