-- The bell: "New action item from <report>: <title>" (design 2026-12-10-lve-meeting-reports). Alone in its file: a new
-- enum value can't be used in the transaction that adds it (20261209090100 uses it).
alter type public.notification_kind add value 'action_item';
