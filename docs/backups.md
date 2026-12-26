# Backups (NUC)

Every night at 02:30 the NUC copies the whole Supabase project, checks the copy, and keeps it encrypted in `/var/backups/dk-timesheet`. Code: `scripts/backup/`. It is not part of either website.

**Covered:** all tables, logins (with their scrambled passwords), access rules, and every uploaded file (`documents` and `receipts`).
**Not covered:** Supabase dashboard settings (sign-ups off, redirect URLs, API keys). Redirect URLs are in `self-hosting.md`.

The live project is only ever read. Nothing is uploaded to it. If Google Drive is connected, each encrypted backup is also sent there (below).

## How each backup is checked
The finished, encrypted file is opened again and restored into a throwaway database with no network address. Every table is compared with the live one (number of rows and a checksum of the contents), and every file by checksum. It only counts as a backup if everything matches. Older copies are only removed after a new one passes.

Kept: 14 nightly, 8 weekly, 12 monthly. Files with `-keep` in the name are never removed.

## Install, or change the settings
On the NUC (Coolify → Terminal → localhost):
```bash
curl -fsSL https://raw.githubusercontent.com/Dan-K-07/dk-timesheet/main/scripts/backup/install.sh -o /tmp/install.sh && bash /tmp/install.sh
```
Add `--new-settings` to enter the passwords again. Running it again also updates the backup tool.

It asks for the Session pooler connection string, database password, a Supabase secret key made just for this, and an encryption password. They are saved only in `/etc/dk-backup/settings` (root only). **Never** put them in chat, the code or Coolify's build settings. The encryption password must also be in a password manager: without it the backups can't be opened.

## Commands
| Command | What it does |
|---|---|
| `dk-backup run` | Backup now (`--keep` = never remove it) |
| `dk-backup list` | List the backups |
| `dk-backup status` | Last result and next run |
| `dk-backup check NAME` | Test an older backup again |
| `dk-backup open NAME FOLDER` | Unlock one into a new folder |
| `dk-backup drive` | Connect Google Drive, or send any missing copies now |
| `dk-backup alerts` | Set the address to ping, so a failed or missing backup sends an alert |

## Second copy in Google Drive
Each encrypted backup is sent to the **DK Timesheet & Jobs Backups** folder, at the top level of My Drive, after it passes its checks. Google's checksum of the copy must match the one on the NUC. A missed night catches up next time. Copies past their keep-by date go to the Drive bin, where Google keeps them for 30 more days. If the Drive copy fails, the backup on the NUC is still kept, but the run counts as failed so the alert goes out.

The NUC can only see files it put there itself (`drive.file` permission), nothing else in the Drive. The folder can be moved within Drive; the NUC still finds it.

Set up once:
1. In [Google Cloud](https://console.cloud.google.com/projectcreate) make a project called **DK Backups**. Keep it separate from **DK Jobs**, which is in Testing: sign-ins to a Testing project stop after 7 days.
2. Turn on the [Google Drive API](https://console.cloud.google.com/apis/library/drive.googleapis.com) in it.
3. In [Google Auth Platform](https://console.cloud.google.com/auth/overview): Get started, name **DK Backups**, audience **Internal** (this is how it's set up now: only accounts in Dan's Google Workspace can sign in, and nothing needs publishing). With an ordinary Gmail account Internal isn't offered: choose **External**, then **Audience → Publish app**, so it says "In production".
4. **Clients → Create client**, type **TVs and Limited Input devices**. Copy the client ID and secret.
5. On the NUC run `dk-backup drive` and follow the prompts. The sign-in is saved only in `/etc/dk-backup/google-drive.json`.

To cut it off: [Google account → Third-party connections](https://myaccount.google.com/connections), remove DK Backups.

**If the NUC is gone:** download a backup from Drive. On any computer with GnuPG, `gpg -d NAME.tar.gpg | tar x` and the encryption password opens it. Then carry on from step 2 below.

## Alert
Healthchecks.io is told "worked" or "failed" after each run, and emails if a run fails or doesn't happen. It gets no data. The address is saved in `/etc/dk-backup/alert-url`; change it with `dk-backup alerts`.

Tests: see the top of `scripts/backup/test_drive.py`.

## Restoring for real
**Don't restore over the live project.** Restore into a new, empty Supabase project (or the NUC's own Supabase), check it, then point the apps at it. Tested on made-up data: the login, all rows and all access rules came back.

1. `dk-backup open NAME /root/restore`. This folder is not encrypted, so delete it afterwards.
2. Make the restore script from `database.dump` (Postgres 17 tools):
   ```bash
   part() { pg_restore -l database.dump | grep -E "$1" | grep -vE "schema_migrations|DEFAULT ACL|SCHEMA - public|COMMENT - SCHEMA" > part.txt; pg_restore --no-owner -L part.txt -f - database.dump; }
   { echo "alter default privileges in schema public revoke all on tables from anon;"
     echo "set session_replication_role = replica;"
     part "(TABLE DATA|SEQUENCE SET) auth |TABLE DATA storage buckets "
     echo "set session_replication_role = origin;"
     part " public "
     part " POLICY storage "; } > restore.sql
   ```
3. Run it as `postgres` on the **new** project: `psql ... --single-transaction -v ON_ERROR_STOP=1 -f restore.sql`
4. Upload everything in `files/<bucket>/` to the same bucket and path.
5. Turn on Realtime for the tables under `realtime_tables` in `manifest.json`, and set the dashboard settings above.
6. Compare the row counts with `manifest.json`.
7. In the new project remove the old authenticators (Authentication → Users → **Remove MFA factors**), as their codes may not work there. Then log in and set up new ones. See `two-step-login.md`.
