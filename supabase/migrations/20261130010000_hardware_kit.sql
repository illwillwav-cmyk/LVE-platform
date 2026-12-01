-- Hardware kit: a catalogue item flagged here can roll up, with the other flagged lines in its section, into one
-- "Hardware kit" line on the customer's proposal when the proposal's "Hardware as one kit line" switch is on.
-- Only the proposal changes; the estimate, its Excel export and the bill of materials keep every part.
alter table public.items add column hardware_kit boolean not null default false;
