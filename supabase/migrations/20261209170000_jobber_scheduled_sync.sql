-- The scheduled Jobber sync (netlify/functions/jobber-sync.mts) runs with the secret key and nobody signed in, so the
-- office checks in the three import functions let service_role through too. Signed-in users keep the same rules.
create function private.tmp_patch(p_fn regprocedure, p_from text, p_to text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if (length(d) - length(replace(d, p_from, ''))) / length(p_from) <> 1 then
    raise exception '% does not contain exactly one %', p_fn, p_from;
  end if;
  execute replace(d, p_from, p_to);
end $$;

select private.tmp_patch('public.apply_customer_sync(jsonb, jsonb)',
  'if not private.is_office() then',
  'if not ((select auth.role()) = ''service_role'' or private.is_office()) then');
select private.tmp_patch('public.import_jobber_jobs(jsonb, jsonb)',
  'if not (private.is_office() and private.can(''settings.edit'')) then',
  'if not ((select auth.role()) = ''service_role'' or (private.is_office() and private.can(''settings.edit''))) then');
select private.tmp_patch('public.import_jobber_job_details(text[], jsonb, jsonb, jsonb, jsonb, jsonb)',
  'if not (private.is_office() and private.can(''settings.edit'')) then',
  'if not ((select auth.role()) = ''service_role'' or (private.is_office() and private.can(''settings.edit''))) then');

drop function private.tmp_patch(regprocedure, text, text);
