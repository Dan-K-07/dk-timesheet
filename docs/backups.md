# Backups (NUC)

Every night at 02:30 the NUC copies the whole Supabase project, checks the copy, and keeps it encrypted in `/var/backups/dk-timesheet`. Code: `scripts/backup/`. It is not part of either website.

**Covered:** all tables, logins (with their scrambled passwords), access rules, and every uploaded file (`documents` and `receipts`).
**Not covered:** Supabase dashboard settings (sign-ups off, redirect URLs, API keys). Redirect URLs are in `self-hosting.md`.

The live project is only ever read. Nothing is uploaded to it.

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
| `dk-backup alerts` | Set the address to ping, so a failed or missing backup sends an alert |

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
