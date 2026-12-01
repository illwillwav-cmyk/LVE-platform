-- Takeoff stage 2 hardening, from the whole-stage review: sheet states stay within their estimate, mark points are number
-- pairs, a recorded sheet's images cannot be removed, a mark never commits into a version locked under it, and a line
-- delete or a drawing delete takes its locks in the same order as a scale change.

-- A sheet state only for a sheet of the version's own estimate (as the mark trigger checks for marks).
create function private.takeoff_sheet_state_check() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if not exists (select 1 from public.takeoff_sheets s
                 join public.takeoff_drawings d on d.id = s.drawing_id
                 join public.estimate_versions v on v.estimate_id = d.estimate_id
                 where s.id = new.sheet_id and v.id = new.version_id) then
    raise exception 'sheet belongs to another estimate';
  end if;
  return new;
end $$;
revoke execute on function private.takeoff_sheet_state_check() from public, anon;
create trigger takeoff_sheet_states_estimate before insert or update of version_id, sheet_id on public.takeoff_sheet_states
  for each row execute function private.takeoff_sheet_state_check();

-- [[x, y], ...]: every point a pair of numbers (the browser and polyline_length both assume it).
alter table public.takeoff_marks add constraint takeoff_marks_points_xy check (
  not jsonb_path_exists(points, 'strict $[*] ? (@.type() != "array")')
  and not jsonb_path_exists(points, 'strict $[*] ? (@.size() != 2)')
  and not jsonb_path_exists(points, 'strict $[*] ? (@[*].type() != "number")'));

-- A sheet's images go only once its row is gone (delete_drawing) or was never made (a cancelled import). So a sheet a
-- locked version uses keeps its images, and a cancelled retry of a sheet that was recorded after all removes nothing.
drop policy drawings_objects_delete on storage.objects;
create policy drawings_objects_delete on storage.objects for delete to authenticated
  using (bucket_id = 'drawings' and private.is_office()
         and not exists (select 1 from public.takeoff_sheets s where s.id::text = (storage.foldername(objects.name))[2]));

-- Same as 20261115230000_takeoff_marks.sql, plus: a cascade from a deleted line returns before taking any lock (it held the
-- line first, a scale change holds the sheet state first), and a line that cannot be locked or updated (its version was
-- locked since the mark's own policy check) raises instead of leaving marks and quantity apart.
create or replace function private.takeoff_mark_changed() returns trigger
language plpgsql security invoker set search_path = '' as $$
declare
  v_mark public.takeoff_marks;
  v_measure public.item_measure;
begin
  if tg_op = 'DELETE' then v_mark := old; else v_mark := new; end if;
  -- a delete cascading from the line: nothing left to total
  if not exists (select 1 from public.estimate_lines where id = v_mark.line_id) then return null; end if;
  -- the scale trigger holds this row and then locks lines: same order here, so a run and a scale change wait, never deadlock
  perform 1 from public.takeoff_sheet_states where version_id = v_mark.version_id and sheet_id = v_mark.sheet_id for share;
  -- not FOR UPDATE: the insert already holds FOR KEY SHARE on the line through its foreign key, and two parallel inserts
  -- would each wait for the other's FOR UPDATE (deadlock). FOR NO KEY UPDATE conflicts with itself, not with key share.
  select measure into v_measure from public.estimate_lines where id = v_mark.line_id for no key update;
  if not found then raise exception 'version is locked' using errcode = '42501'; end if;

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
  if not found then raise exception 'version is locked' using errcode = '42501'; end if;
  return null;
end $$;

-- Same as 20261115230000_takeoff_marks.sql, plus: the drawing's sheet states are locked first, in order, so its marks'
-- triggers take state then line, as a scale change does.
create or replace function public.delete_drawing(p_id uuid) returns void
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
  perform 1 from public.takeoff_sheet_states where sheet_id in (select id from public.takeoff_sheets where drawing_id = p_id)
    order by version_id, sheet_id for share;
  delete from public.takeoff_marks where sheet_id in (select id from public.takeoff_sheets where drawing_id = p_id);
  delete from public.takeoff_drawings where id = p_id;
  -- a version locked since the check above: the policy refused the delete, so undo the marks too
  if not found then raise exception 'drawing is used by a locked version'; end if;
end $$;
