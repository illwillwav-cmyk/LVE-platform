-- The bell: "<name> assigned you a job walk" (design 2026-12-09). Alone in its file: a new enum value can't be used in the
-- transaction that adds it (20261209020000 uses it).
alter type public.notification_kind add value 'walk_assigned';
