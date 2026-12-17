begin;
create extension if not exists pgtap with schema extensions;
select plan(2);

-- 20261209100000_policy_speed.sql: the "who is this person" checks in row policies run once per statement,
-- not once per row (the parts list took 1.5-8 s a page because items checked is_office() for every part).
select is(
  (select count(*)::int from pg_policies
    where schemaname = 'public'
      and (coalesce(qual, '') || ' ' || coalesce(with_check, ''))
          ~ '(?<!SELECT )private\.(is_office|is_supervisor|can_see_prices)\(\)'),
  0,
  'no public policy calls is_office(), is_supervisor() or can_see_prices() once per row');

select is(
  (select qual from pg_policies where schemaname = 'public' and tablename = 'items' and policyname = 'items_office'),
  '(( SELECT private.is_office() AS is_office) AND ( SELECT private.can(''money.costs''::permission) AS can))',
  'items_office: same rule, checked once');

select * from finish();
rollback;
