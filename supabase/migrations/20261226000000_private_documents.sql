-- =====================================================================
-- DK Timesheet: make the documents store private
-- =====================================================================
-- Until now anyone with a document's full link could open it without
-- logging in. This turns that off. Files and records are not changed,
-- moved or deleted, and the existing "owner only" rules stay as they are.
--
-- BEFORE RUNNING
--   1. Have a checked backup.
--   2. Timesheet v2.18.1 and Jobs v2.10.1 (or later) must be live, on the
--      NUC sites and on Netlify. Older versions use the public links, so
--      "View" would stop working in them.
--   3. In the new version, upload a made-up test file and open it with
--      View. If it opens, it will still open afterwards. (The store was
--      empty at the backup on 2026-12-25, so there are no older files.)
--
-- HOW TO RUN
--   Supabase dashboard -> SQL Editor -> New query -> paste this whole
--   file -> make sure the role is "postgres" -> Run. Nothing to edit.
--   Safe to run more than once.
--
-- AFTERWARDS
--   A public link opened shortly before the switch can keep working for
--   about an hour, until Supabase's stored copy expires. Then an old
--   link should fail in a private browser window.
--
-- TO UNDO
--   update storage.buckets set public = true where id = 'documents';
-- =====================================================================

update storage.buckets set public = false where id = 'documents';

-- Should show documents = false and receipts = false.
select id, public from storage.buckets order by id;
