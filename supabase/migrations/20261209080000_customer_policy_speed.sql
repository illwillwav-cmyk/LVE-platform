-- Jobber customer sync got slow after the Dec 7 permissions work: the customer and site policies ran
-- is_office()/can_see_prices() once per row (~0.5 ms each, so 450 customers + 700 sites took ~2.7 s).
-- Wrapping the calls in (select ...) lets Postgres run each once per statement. Same rules, same names.

drop policy customers_office on public.customers;
create policy customers_office on public.customers for all to authenticated
  using ((select private.is_office())) with check ((select private.is_office()));

drop policy properties_office on public.properties;
create policy properties_office on public.properties for all to authenticated
  using ((select private.is_office())) with check ((select private.is_office()));

drop policy customers_select_prices on public.customers;
create policy customers_select_prices on public.customers for select to authenticated
  using ((select private.can_see_prices()));

drop policy properties_select_prices on public.properties;
create policy properties_select_prices on public.properties for select to authenticated
  using ((select private.can_see_prices()));
