-- Takeoff stage 2: marks hang off an estimate line (the line is the takeoff item), scale and done ticks per sheet and version,
-- and the database keeps a takeoff-fed line's quantity equal to its marks. Feet are a quantity, not money: no price here.

alter table public.estimate_lines
  add constraint estimate_lines_id_version_id_key unique (id, version_id),
  add column takeoff_style smallint null check (takeoff_style between 0 and 71);   -- colour/symbol index, set by the browser with the first mark
comment on column public.estimate_lines.takeoff_item_id is
  'unused: marks hang off the line (takeoff_marks.line_id); drop once no deployed client sends it';

create table public.takeoff_sheet_states (
  version_id uuid not null references public.estimate_versions on delete cascade,
  sheet_id uuid not null references public.takeoff_sheets on delete cascade,
  ft_per_pt numeric(14,8) null check (ft_per_pt > 0),   -- feet per PDF user-space unit; null = no scale yet
  is_done boolean not null default false,
  primary key (version_id, sheet_id)
);
create index takeoff_sheet_states_sheet_id_idx on public.takeoff_sheet_states (sheet_id);

create table public.takeoff_marks (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  version_id uuid not null,
  line_id uuid not null,
  sheet_id uuid not null references public.takeoff_sheets on delete cascade,
  points jsonb not null check (jsonb_typeof(points) = 'array' and jsonb_array_length(points) between 1 and 500),   -- [[x, y], ...] in page space
  foreign key (line_id, version_id) references public.estimate_lines (id, version_id) on delete cascade
);
create index takeoff_marks_version_id_idx on public.takeoff_marks (version_id);
create index takeoff_marks_line_id_idx on public.takeoff_marks (line_id);
create index takeoff_marks_sheet_id_idx on public.takeoff_marks (sheet_id);

alter table public.takeoff_sheet_states enable row level security;
alter table public.takeoff_marks enable row level security;
create policy takeoff_sheet_states_select on public.takeoff_sheet_states for select to authenticated using (private.is_office());
create policy takeoff_sheet_states_insert on public.takeoff_sheet_states for insert to authenticated
  with check (private.version_editable(version_id));
create policy takeoff_sheet_states_update on public.takeoff_sheet_states for update to authenticated
  using (private.version_editable(version_id)) with check (private.version_editable(version_id));
create policy takeoff_marks_select on public.takeoff_marks for select to authenticated using (private.is_office());
create policy takeoff_marks_insert on public.takeoff_marks for insert to authenticated
  with check (private.version_editable(version_id));
create policy takeoff_marks_update on public.takeoff_marks for update to authenticated
  using (private.version_editable(version_id)) with check (private.version_editable(version_id));
create policy takeoff_marks_delete on public.takeoff_marks for delete to authenticated
  using (private.version_editable(version_id));

-- R10: drop default grants (incl. TRUNCATE) before granting what is needed
revoke all on public.takeoff_sheet_states, public.takeoff_marks from anon, authenticated;
grant select, insert, update on public.takeoff_sheet_states to authenticated;
grant select, insert, delete, update (points) on public.takeoff_marks to authenticated;

-- A foreign-key cascade bypasses RLS, so this policy is what keeps a locked version's marks, scales and done ticks
-- from being deleted through their drawing.
drop policy takeoff_drawings_delete on public.takeoff_drawings;
create policy takeoff_drawings_delete on public.takeoff_drawings for delete to authenticated
  using (private.is_office() and not exists (
    select 1 from public.takeoff_sheets s join public.estimate_versions v on v.locked_at is not null
    where s.drawing_id = takeoff_drawings.id
      and (exists (select 1 from public.takeoff_marks m where m.sheet_id = s.id and m.version_id = v.id)
           or exists (select 1 from public.takeoff_sheet_states st where st.sheet_id = s.id and st.version_id = v.id))));

-- Sum of the straight distances between consecutive [x, y] points, in numeric (as the browser's quantity.ts).
create function private.polyline_length(p_points jsonb) returns numeric
language sql immutable security invoker set search_path = '' as $$
  select coalesce(sum(sqrt((x - px) * (x - px) + (y - py) * (y - py))), 0)
  from (select (p->>0)::numeric as x, (p->>1)::numeric as y,
               lag((p->>0)::numeric) over (order by i) as px, lag((p->>1)::numeric) over (order by i) as py
        from jsonb_array_elements(p_points) with ordinality as t(p, i)) s
  where px is not null
$$;
revoke execute on function private.polyline_length(jsonb) from public, anon;
grant execute on function private.polyline_length(jsonb) to authenticated;

-- A line's takeoff quantity: its markers (count) or its runs' feet, each run rounded to the hundredth, then added (length).
-- Null when the line has no marks.
create function private.takeoff_quantity(p_line_id uuid) returns numeric
language plpgsql stable security invoker set search_path = '' as $$
declare
  v_measure public.item_measure;
  v_marks int;
  v_unscaled int;
  v_feet numeric;
begin
  select measure into v_measure from public.estimate_lines where id = p_line_id;
  select count(*), count(*) filter (where st.ft_per_pt is null), sum(round(private.polyline_length(m.points) * st.ft_per_pt, 2))
    into v_marks, v_unscaled, v_feet
    from public.takeoff_marks m
    left join public.takeoff_sheet_states st on st.version_id = m.version_id and st.sheet_id = m.sheet_id
    where m.line_id = p_line_id;
  if v_marks = 0 then return null; end if;
  if v_measure = 'count' then return v_marks; end if;
  if v_unscaled > 0 then raise exception 'sheet has no scale'; end if;
  return v_feet;
end $$;
revoke execute on function private.takeoff_quantity(uuid) from public, anon;
grant execute on function private.takeoff_quantity(uuid) to authenticated;

create function private.takeoff_mark_changed() returns trigger
language plpgsql security invoker set search_path = '' as $$
declare
  v_mark public.takeoff_marks;
  v_measure public.item_measure;
begin
  if tg_op = 'DELETE' then v_mark := old; else v_mark := new; end if;
  -- the scale trigger holds this row and then locks lines: same order here, so a run and a scale change wait, never deadlock
  perform 1 from public.takeoff_sheet_states where version_id = v_mark.version_id and sheet_id = v_mark.sheet_id for share;
  -- not FOR UPDATE: the insert already holds FOR KEY SHARE on the line through its foreign key, and two parallel inserts
  -- would each wait for the other's FOR UPDATE (deadlock). FOR NO KEY UPDATE conflicts with itself, not with key share.
  select measure into v_measure from public.estimate_lines where id = v_mark.line_id for no key update;
  if not found then return null; end if;   -- a delete cascading from the line: nothing left to total

  if tg_op <> 'DELETE' then
    if v_measure = 'count' and jsonb_array_length(v_mark.points) > 1 then
      raise exception 'a count line takes single markers';
    end if;
    if v_measure = 'length' and jsonb_array_length(v_mark.points) < 2 then
      raise exception 'a length line takes runs of two or more points';
    end if;
    if not exists (select 1 from public.takeoff_sheets s
                   join public.takeoff_drawings d on d.id = s.drawing_id
                   join public.estimate_versions v on v.estimate_id = d.estimate_id
                   where s.id = v_mark.sheet_id and v.id = v_mark.version_id) then
      raise exception 'sheet belongs to another estimate';
    end if;
  end if;

  update public.estimate_lines set quantity = coalesce(private.takeoff_quantity(id), 0) where id = v_mark.line_id;
  return null;
end $$;
revoke execute on function private.takeoff_mark_changed() from public, anon;
create trigger takeoff_marks_quantity after insert or update or delete on public.takeoff_marks
  for each row execute function private.takeoff_mark_changed();

create function private.takeoff_scale_changed() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  -- lines in id order, FOR NO KEY UPDATE for the same reason as the mark trigger
  perform 1 from public.estimate_lines l
    where l.version_id = new.version_id and l.measure = 'length'
      and exists (select 1 from public.takeoff_marks m where m.line_id = l.id and m.sheet_id = new.sheet_id)
    order by l.id for no key update;
  update public.estimate_lines l set quantity = coalesce(private.takeoff_quantity(l.id), 0)
    where l.version_id = new.version_id and l.measure = 'length'
      and exists (select 1 from public.takeoff_marks m where m.line_id = l.id and m.sheet_id = new.sheet_id);
  return null;
end $$;
revoke execute on function private.takeoff_scale_changed() from public, anon;
create trigger takeoff_sheet_states_quantity after insert or update of ft_per_pt on public.takeoff_sheet_states
  for each row execute function private.takeoff_scale_changed();

create function private.guard_takeoff_line() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if exists (select 1 from public.takeoff_marks where line_id = new.id) then
    if new.measure is distinct from old.measure then
      raise exception 'a line with takeoff marks cannot change measure';
    end if;
    if new.quantity is distinct from private.takeoff_quantity(new.id) then
      raise exception 'quantity comes from takeoff';
    end if;
  end if;
  return new;
end $$;
revoke execute on function private.guard_takeoff_line() from public, anon;
create trigger estimate_lines_takeoff_guard before update of quantity, measure on public.estimate_lines
  for each row execute function private.guard_takeoff_line();

-- Deletes a drawing from the open versions: marks first (their lines re-total while every scale is still there), then the
-- drawing (sheets and sheet states cascade). Refused while a locked version has a mark, a scale or a done tick on it.
create function public.delete_drawing(p_id uuid) returns void
language plpgsql security invoker set search_path = '' as $$
begin
  if not private.is_office() then raise exception 'office only' using errcode = '42501'; end if;
  if not exists (select 1 from public.takeoff_drawings where id = p_id) then raise exception 'drawing not found'; end if;
  if exists (select 1 from public.takeoff_sheets s join public.estimate_versions v on v.locked_at is not null
             where s.drawing_id = p_id
               and (exists (select 1 from public.takeoff_marks m where m.sheet_id = s.id and m.version_id = v.id)
                    or exists (select 1 from public.takeoff_sheet_states st where st.sheet_id = s.id and st.version_id = v.id))) then
    raise exception 'drawing is used by a locked version';
  end if;
  delete from public.takeoff_marks where sheet_id in (select id from public.takeoff_sheets where drawing_id = p_id);
  delete from public.takeoff_drawings where id = p_id;
  -- a version locked since the check above: the policy refused the delete, so undo the marks too
  if not found then raise exception 'drawing is used by a locked version'; end if;
end $$;
revoke execute on function public.delete_drawing(uuid) from public, anon;
grant execute on function public.delete_drawing(uuid) to authenticated;

-- Same as 20261114060000_waste_difficulty.sql, plus: lines carry takeoff_style, and a copy within the same estimate (a revision)
-- carries the sheet states and then the marks. A template or a copy into another estimate carries neither.
create or replace function private.copy_version(p_src_version_id uuid, p_dst_estimate_id uuid, p_version_no int) returns uuid
language plpgsql security invoker set search_path = '' as $$
declare
  v_new uuid;
  v_same_estimate boolean;
  v_sections jsonb;   -- old section id -> new section id
  v_lines jsonb;      -- old line id -> new line id
begin
  if not private.is_office() then raise exception 'office only' using errcode = '42501'; end if;
  select estimate_id = p_dst_estimate_id into v_same_estimate from public.estimate_versions where id = p_src_version_id;
  if not found then raise exception 'version not found'; end if;

  insert into public.estimate_versions (estimate_id, version_no, material_markup_bp, labour_markup_bp, overhead_bp,
                                        tax_bp, cable_waste_bp, material_waste_bp, labour_difficulty, tax_labour,
                                        default_labour_class_id)
    select p_dst_estimate_id, p_version_no, material_markup_bp, labour_markup_bp, overhead_bp,
           tax_bp, cable_waste_bp, material_waste_bp, labour_difficulty, tax_labour, default_labour_class_id
    from public.estimate_versions where id = p_src_version_id
  returning id into v_new;

  insert into public.estimate_labour_rates (version_id, labour_class_id, cost_rate_cents)
    select v_new, labour_class_id, cost_rate_cents from public.estimate_labour_rates where version_id = p_src_version_id;

  select jsonb_object_agg(id, gen_random_uuid()) into v_sections
    from public.estimate_sections where version_id = p_src_version_id;
  insert into public.estimate_sections (id, version_id, name, sort_order, is_alternate)
    select (v_sections->>id::text)::uuid, v_new, name, sort_order, is_alternate
    from public.estimate_sections where version_id = p_src_version_id;

  select jsonb_object_agg(id, gen_random_uuid()) into v_lines
    from public.estimate_lines where version_id = p_src_version_id;
  insert into public.estimate_lines (id, version_id, section_id, sort_order, item_id, assembly_id, takeoff_item_id,
                                     description, unit, measure, quantity, run_count, drop_per_run, waste_bp,
                                     unit_cost_cents, labour_hours_per_unit, labour_class_id, labour_rate_cents,
                                     material_markup_bp, labour_markup_bp, labour_difficulty, takeoff_style)
    select (v_lines->>id::text)::uuid, v_new, (v_sections->>section_id::text)::uuid, sort_order, item_id, assembly_id,
           -- a takeoff item belongs to its own estimate's drawings, so only a revision keeps the link
           case when v_same_estimate then takeoff_item_id end,
           description, unit, measure, quantity, run_count, drop_per_run, waste_bp,
           unit_cost_cents, labour_hours_per_unit, labour_class_id, labour_rate_cents,
           material_markup_bp, labour_markup_bp, labour_difficulty, takeoff_style
    from public.estimate_lines where version_id = p_src_version_id;

  insert into public.estimate_line_components (line_id, item_id, description, unit, quantity_per, unit_cost_cents,
                                               labour_hours_per_unit, labour_class_id, sort_order)
    select (v_lines->>c.line_id::text)::uuid, c.item_id, c.description, c.unit, c.quantity_per, c.unit_cost_cents,
           c.labour_hours_per_unit, c.labour_class_id, c.sort_order
    from public.estimate_line_components c join public.estimate_lines l on l.id = c.line_id
    where l.version_id = p_src_version_id;

  -- the drawings belong to this estimate, so only a revision carries the takeoff; states first, so every run has its scale
  if v_same_estimate then
    insert into public.takeoff_sheet_states (version_id, sheet_id, ft_per_pt, is_done)
      select v_new, sheet_id, ft_per_pt, is_done from public.takeoff_sheet_states where version_id = p_src_version_id;
    insert into public.takeoff_marks (version_id, line_id, sheet_id, points)
      select v_new, (v_lines->>line_id::text)::uuid, sheet_id, points from public.takeoff_marks where version_id = p_src_version_id;
  end if;

  return v_new;
end $$;
