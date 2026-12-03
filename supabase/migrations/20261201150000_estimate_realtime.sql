-- Live estimates: two estimators in one estimate see each other's saves within a second (Supabase Realtime).
-- Realtime applies each table's select policy (office only) to inserts and updates, so a tech still receives none.
-- Deletes are not checked by RLS in Realtime and carry only the primary key; the default replica identity keeps it so.
alter publication supabase_realtime add table
  public.estimates,
  public.estimate_versions,
  public.estimate_sections,
  public.estimate_lines,
  public.estimate_line_components,
  public.estimate_labour_rates;
