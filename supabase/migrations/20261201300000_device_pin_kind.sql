-- Device icons (spec 2026-12-05-lve-device-icons-design.md): a fifth pin kind, a device dropped on a job's plans.
-- On its own because Postgres can't use a new enum value in the transaction that adds it.
alter type public.plan_pin_kind add value 'device';
