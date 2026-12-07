-- Plans can be gigabytes: 5 GB a file (bigger files go up in 6 MB resumable chunks, see lib/upload.ts).
update storage.buckets set file_size_limit = 5368709120 where id in ('job-files','guide-files');
