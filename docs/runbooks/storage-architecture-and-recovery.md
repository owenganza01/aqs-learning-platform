# Object storage: architecture, verification and recovery (7 December 2026)

## 1. Agreed design

- **Provider:** Supabase Storage (initial, approved). Cloudflare R2 was discussed only as a possible later
  alternative. The app reaches files only through the database functions and the `media-url` /
  `certificate-url` Edge Functions, so a provider change later touches those two functions and the bucket
  layer, not the screens.
- **Buckets:**

| Bucket | Access | Max size | Allowed types | Created by |
|---|---|---:|---|---|
| `course-thumbnails` | Public | 5 MB | PNG, JPEG, WebP | 0010 |
| `course-files` | Private | 100 MB | PDF, text, CSV, images, ZIP, audio, Office documents | 0010 / 0018 |
| `course-video` | Private | 500 MB | MP4, WebM, WebVTT captions | 0010 / 0019 |
| `certificate-templates` | Private | 10 MB | PDF, PNG, JPEG | 0026 (approved in PR #61; not yet on staging) |
| `certificates` | Private | 10 MB | PDF | 0026 (approved in PR #61; not yet on staging) |

- **Paths:** `<course id>/<lesson or item id>/<file>` for course files and video; thumbnails are stored in
  `courses.thumbnail_path` **with** the bucket prefix (`course-thumbnails/<course id>/thumbnail-<uuid>.png`).
- **Private access:** signed URLs from `media-url` and `certificate-url`, lifetime **15 minutes**
  (`LIFETIME_SECONDS = 15 * 60` in both functions).
- **Policies:** `storage.objects` has three policies for the course buckets, all for `authenticated` only:
  read through `authz.can_read_course_object(name)`, write and delete through
  `authz.can_write_course_object(bucket, name, …)`. Anonymous users have no policy.
- **Local development:** the repository has no `STORAGE_BACKEND=file` setting; that is a property of the local
  Supabase stack's storage container and named volume. Local file storage proves nothing about hosted storage.

## 2. Staging verification (7 December 2026, staging evidence)

| Check | Result |
|---|---|
| Buckets exist with the agreed access, size limits and types | **Pass**: exactly as in the table (3 buckets; 0026's two are not applied yet) |
| Storage policies present | **Pass**: 3 policies, `authenticated` only, scoped to the 3 course buckets |
| Private file through a public URL (`/object/public/course-files/…`) | **Refused**: HTTP 400, "Bucket not found" |
| Private file without a session (`/object/course-files/…`) | **Refused**: HTTP 400 |
| Public thumbnail URL | **Pass**: served as `image/png` |
| Read policy, evaluated on staging for every private object and every staging account (simulated sessions, read-only) | Assigned course instructor: **allowed**. Platform Admins (no membership) and the Org Admin who is not course staff: **refused**. Learners read only through signed URLs |
| Database records vs stored objects | **Consistent**: 6 references, 0 records without an object, 0 objects without a record (query in section 4) |
| Signed URL issue and 15-minute expiry; upload, replace, delete through the app | **Not yet verified on staging**: needs a signed-in synthetic account (see the blocker register). Covered in the sandbox (`test:db:real-storage`) and by function unit tests |

## 3. Backup and recovery

**A database backup does not contain file contents.** `pg_dump` (Method C) saves `storage.objects` rows
(names, sizes, metadata) and the AQS tables that point to them, but not the bytes. Recovery needs both.

The staging project is on the **Free plan: no automatic backups and no point-in-time recovery**.

### Backing up files

1. Take the database backup first (Method C, `claude/AQS_Method-C_Backup_Procedure_2026-12-05.md`).
2. Copy every object of each bucket to the backup store outside Git and OneDrive
   (`C:\Dev\aqs-backups\<time>-storage\<bucket>\<path>`), using Supabase's S3-compatible endpoint or the
   dashboard download. This needs an S3 access key created in the dashboard (Owen; the key is a secret).
3. Write a manifest: bucket, path, size and SHA-256 of every file, and the object count per bucket. Compare the
   counts with `select bucket_id, count(*) from storage.objects group by 1` taken at the same time.

### Restoring

1. Restore the database (the restore test procedure) into the target project.
2. Upload each file to the **same bucket and path**. Object rows are recreated by the upload; the database's
   own references (`courses.thumbnail_path`, `lesson_contents.video_path`, `lesson_resources.storage_path`,
   `video_submissions.object_path`/`caption_path`, `lesson_caption_tracks.*_path`) then match again.
3. Run the consistency query in section 4. Both "missing" counts must be 0, and SHA-256 values must match
   the manifest. Then open one thumbnail, one file and one video through the app.

### Limits

- The Free plan gives no provider-side backup; recovery depends on the manual copy being recent.
- Files uploaded after the last copy are lost after a restore; their database rows then show as
  "record without object" and must be cleared through the app (or re-uploaded).
- Restoring to a **different** project changes the project URL. Signed URLs are created on demand, so none
  are stored; public thumbnail URLs are built from the project URL at run time.

## 4. Consistency query (read-only)

```sql
with refs as (
  select 'course-thumbnails' b, substr(thumbnail_path, length('course-thumbnails/') + 1) p from public.courses where thumbnail_path is not null
  union all select 'course-video', video_path from public.lesson_contents where video_path is not null
  union all select 'course-files', storage_path from public.lesson_resources where storage_path is not null
  union all select 'course-video', object_path from public.video_submissions where object_path is not null
  union all select 'course-video', caption_path from public.video_submissions where caption_path is not null
  union all select 'course-video', caption_path from public.lesson_caption_tracks where caption_path is not null
)
select 'record without object' kind, count(*) from refs r
 where not exists (select 1 from storage.objects o where o.bucket_id = r.b and o.name = r.p)
union all
select 'object without record', count(*) from storage.objects o
 where o.bucket_id in ('course-thumbnails', 'course-files', 'course-video')
   and not exists (select 1 from refs r where r.b = o.bucket_id and r.p = o.name)
   and not exists (select 1 from private.pending_uploads u where u.object_name = o.name);
```
