# Two-step login

Logging in to either app needs the password **and** a 6-digit code from an authenticator app. It's asked for when you log in, not each time you open the app. Each site has its own login, so each asks once per device: Timesheets, Jobs, www.dkevent.co.uk and the Netlify address.

It's separate from the Cloudflare email code, which only guards the web pages. This one guards the data.

It comes in two halves:
1. **The apps ask for the code**, once an authenticator is set up (Timesheet v2.21.0, Jobs v2.12.0). On its own this can be sidestepped by someone who avoids the apps.
2. **The database and file stores insist on it** ("the lock"), once `supabase/migrations/20261226120000_two_step_login.sql` has been run.

Authenticator codes are included in Supabase's free plan and on by default (Authentication → Multi-Factor).

## Setting up
Do it in this order. Nothing can lock you out until step 5.

1. Let every device finish syncing (the sync label says "Synced"). Turning this on logs the other devices out. Anything unsent is kept on the device and goes up at the next login there.
2. On one device: Timesheet → Settings → **Two-step login**. Name the first authenticator, scan the code, enter the 6 digits.
3. Make sure losing one device doesn't lose the codes. Dan uses one authenticator, **Apple Passwords**, which copies its codes to all their Apple devices, so losing the phone is covered. Losing the Apple account isn't: then the Supabase dashboard is the way back in (below). An app that keeps its codes on one device needs a second authenticator.
4. Log in with a code on every device and site you use. Then check you can log in to the [Supabase dashboard](https://supabase.com/dashboard) without needing anything that's only in Apple Passwords.
5. Check there's a good backup (`dk-backup status` on the NUC), then run the lock. The steps are at the top of the SQL file. It refuses to run if a login has no authenticator. The list it shows at the end should say `true` on every line.
6. Afterwards, on each app: check data loads, save a change, and open a receipt.

## Getting back in
| What happened | What to do |
|---|---|
| Lost the phone | Open Passwords on another Apple device and use the code there. |
| Lost one of two authenticators | Log in with a code from the other. Settings → Two-step login → remove the lost one, then add a new one. |
| Lost every code (e.g. locked out of the Apple account) | [Supabase](https://supabase.com/dashboard) → the project → Authentication → Users → your user → **Remove MFA factors**. Log in with your password; the app has you set up a new one before showing anything. |
| Forgot the password | "Forgot password?" on the timesheet. It asks for a code before the new password. |
| Codes always refused | Set the phone's clock to automatic. |
| Something's wrong with the lock | Undo it (below). |

Supabase's own login is the last way back in, so it needs a strong password of its own and its own second step, with its password and recovery details also kept somewhere outside Apple Passwords. Otherwise losing the Apple account loses both. If "Remove MFA factors" isn't there, this in the SQL Editor should do the same: `delete from auth.mfa_factors;` (it removes every authenticator on every login).

## Undo the lock
Supabase → SQL Editor, role `postgres`. No data is touched. The apps still ask for a code while an authenticator is set up.
```sql
drop policy if exists "Needs login code" on public.timesheet_sync;
drop policy if exists "Needs login code" on public.timesheet_documents;
drop policy if exists "Needs login code" on public.expenses;
drop policy if exists "Needs login code" on public.jobs_sync;
drop policy if exists "Needs login code for files" on storage.objects;
```
To go back to password only, do that, then "Remove MFA factors" as above.

## For later changes
- A new table needs its own "Needs login code" rule. A test checks this.
- Everything that starts a login goes through `enterSession` in `js/two-step.js`. With only a password the database says "nothing here" rather than "no", so a device must never sync before the code: it would look like an empty account.
- The nightly backup isn't affected: it uses the database password and a secret key, which skip these rules.
