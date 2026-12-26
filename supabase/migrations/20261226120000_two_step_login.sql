-- =====================================================================
-- DK Timesheet and DK Jobs: insist on the authenticator code
-- =====================================================================
-- After this, a login with only the password can't read, add, change or
-- delete anything: not the timesheet, expenses, jobs, documents or
-- receipts. It adds one extra rule to each table and to the file stores.
-- The existing "owner only" rules stay. No data is changed or deleted.
--
-- The nightly backup is not affected: it uses the database password and a
-- secret key, which these rules don't apply to.
--
-- BEFORE RUNNING (full steps: docs/two-step-login.md)
--   1. Have a checked backup.
--   2. Timesheet v2.21.0 and Jobs v2.12.0 (or later) must be live.
--   3. An authenticator is set up, and you've logged in with its code.
--      Your Supabase dashboard login must not depend on it: that's the
--      way back in if it's lost.
--   4. Every device you use has been logged in again with a code.
-- It stops by itself, changing nothing, if any login has no
-- authenticator.
--
-- HOW TO RUN
--   Supabase dashboard -> SQL Editor -> New query -> paste this whole
--   file -> make sure the role is "postgres" -> Run. Nothing to edit.
--   Safe to run more than once.
--
-- TO UNDO (back to password only; the apps still ask for the code)
--   drop policy if exists "Needs login code" on public.timesheet_sync;
--   drop policy if exists "Needs login code" on public.timesheet_documents;
--   drop policy if exists "Needs login code" on public.expenses;
--   drop policy if exists "Needs login code" on public.jobs_sync;
--   drop policy if exists "Needs login code for files" on storage.objects;
-- =====================================================================

begin;

-- Don't lock anyone out.
do $$
declare v_short int;
begin
  select count(*) into v_short
  from auth.users u
  where (select count(*) from auth.mfa_factors f
         where f.user_id = u.id and f.factor_type = 'totp' and f.status = 'verified') < 1;
  if v_short > 0 then
    raise exception 'Nothing was changed: % login(s) have no authenticator. Add one in Settings -> Two-step login first.', v_short;
  end if;
end $$;

-- "Restrictive" means it must be met as well as the owner rules.
drop policy if exists "Needs login code" on public.timesheet_sync;
create policy "Needs login code" on public.timesheet_sync
  as restrictive for all to authenticated
  using ((select auth.jwt() ->> 'aal') = 'aal2') with check ((select auth.jwt() ->> 'aal') = 'aal2');

drop policy if exists "Needs login code" on public.timesheet_documents;
create policy "Needs login code" on public.timesheet_documents
  as restrictive for all to authenticated
  using ((select auth.jwt() ->> 'aal') = 'aal2') with check ((select auth.jwt() ->> 'aal') = 'aal2');

drop policy if exists "Needs login code" on public.expenses;
create policy "Needs login code" on public.expenses
  as restrictive for all to authenticated
  using ((select auth.jwt() ->> 'aal') = 'aal2') with check ((select auth.jwt() ->> 'aal') = 'aal2');

drop policy if exists "Needs login code" on public.jobs_sync;
create policy "Needs login code" on public.jobs_sync
  as restrictive for all to authenticated
  using ((select auth.jwt() ->> 'aal') = 'aal2') with check ((select auth.jwt() ->> 'aal') = 'aal2');

drop policy if exists "Needs login code for files" on storage.objects;
create policy "Needs login code for files" on storage.objects
  as restrictive for all to authenticated
  using ((select auth.jwt() ->> 'aal') = 'aal2') with check ((select auth.jwt() ->> 'aal') = 'aal2');

commit;

-- Every row should say true. A table that says false doesn't ask for the code.
select n.nspname || '.' || c.relname as "table",
       c.relrowsecurity and exists (
         select 1 from pg_policies p
         where p.schemaname = n.nspname and p.tablename = c.relname
           and p.permissive = 'RESTRICTIVE' and p.policyname like 'Needs login code%'
       ) as needs_code
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where c.relkind in ('r', 'p') and (n.nspname = 'public' or (n.nspname = 'storage' and c.relname = 'objects'))
order by 1;
