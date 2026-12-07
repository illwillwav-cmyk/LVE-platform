-- Deleting a photo pin removes its picture too: whoever may delete the pin (the office, the job's leads or its maker,
-- private.pin_writable) may remove the object under <job>/plans/<uid>/<pin>/, while the pin still exists. The client
-- removes the object first, then calls delete_pin. Text comparison on the folder, so a malformed path is refused.
grant execute on function private.pin_writable(uuid) to authenticated;
create policy job_files_plan_photo_delete on storage.objects for delete to authenticated using (
  bucket_id = 'job-files'
  and (storage.foldername(objects.name))[2] = 'plans'
  and exists (select 1 from public.plan_pins p
              where p.id::text = (storage.foldername(objects.name))[4]
                and p.job_id::text = (storage.foldername(objects.name))[1]
                and p.kind = 'photo'
                and private.pin_writable(p.id)));
