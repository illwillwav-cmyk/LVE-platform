-- The per-line waste override is editable on every line: bound it like the bid-wide waste (0% to 100%). null = the version's.
-- not valid: the column took any value until now, so a line saved earlier outside the range must not stop this migration,
-- and its (possibly accepted) price is left as it was. Every insert and update from here on is checked.
alter table public.estimate_lines
  add constraint estimate_lines_waste_bp_check check (waste_bp is null or waste_bp between 0 and 10000) not valid;
