-- The parts list took 1.5-8 s a page: items' policies ran is_office()/can_see_prices() once per row (4,874 parts,
-- each a profiles + auth.users lookup). Same fix as 20261209080000 for customers, applied to every public policy:
-- wrap the zero-argument "who is this person" checks in (select ...) so Postgres runs each once per statement.
-- They take no row input, so the answer is the same for every row: same rules, same names, same roles and commands.
-- Calls that take a row value (can_see_job(job_id), leads_job(...)) are left as they are.
do $$
declare
  r record;
  pat constant text := '(?<!SELECT )private\.(is_office|is_supervisor|can_see_prices)\(\)';
  fix constant text := '(select private.\1())';
  sql text;
begin
  -- pg_policies prints names relative to this path; re-parse them the same way
  perform set_config('search_path', 'public, pg_catalog', true);
  for r in
    select tablename, policyname, qual, with_check from pg_policies
     where schemaname = 'public' and (coalesce(qual, '') || ' ' || coalesce(with_check, '')) ~ pat
  loop
    sql := format('alter policy %I on public.%I', r.policyname, r.tablename);
    if r.qual is not null then sql := sql || ' using (' || regexp_replace(r.qual, pat, fix, 'g') || ')'; end if;
    if r.with_check is not null then sql := sql || ' with check (' || regexp_replace(r.with_check, pat, fix, 'g') || ')'; end if;
    execute sql;
  end loop;
end $$;
