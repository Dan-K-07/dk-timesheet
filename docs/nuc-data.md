# The NUC's own copy of the database (trial)

**The live data is still on Supabase.** This sets up a second, trimmed Supabase on the NUC and loads a copy of the data into it, to prove the move would work. Neither app uses it. Code: `scripts/nuc-data/`.

**Running:** Postgres 17, login (Auth), data (PostgREST), live updates (Realtime), files (Storage), and a small nginx "gateway" that passes on only the paths the apps use.
**Left out:** edge functions, image resizing, connection pooler, logs, admin screens.
**Reachable from:** nowhere but the NUC itself. No ports are published and its network has no way out to the internet.

## Install
Needs the nightly backup (`backups.md`). On the NUC (Coolify → Terminal → localhost):
```bash
curl -fsSL https://raw.githubusercontent.com/Dan-K-07/dk-timesheet/main/scripts/nuc-data/install.sh -o /tmp/nuc-data.sh && bash /tmp/nuc-data.sh
```
It makes a fresh backup, opens it, copies everything into the NUC's database, then:
- compares every record, login, access rule and file with the backup;
- tries the locks with a made-up login (password only, wrong code, right code, someone else's records and files), then removes it.

It ends with `COPY VERIFIED`, or `PROBLEM` and the reason.

Its passwords and keys are made on the NUC and saved in `/etc/dk-data/settings` (root only). The loader is given the backup's encryption password, never the live Supabase passwords.

## Commands
| Command | What it does |
|---|---|
| `dk-data status` | What is running, and memory used |
| `dk-data memory` | Watches for 10 minutes and shows the lowest free memory. Pass mark 1.5 GB while Coolify builds a site |
| `dk-data reload` | Empties the copy and loads a brand new backup |
| `dk-data stop` / `start` | Stop or start it |
| `dk-data remove` | Deletes the copy. Live data and backups aren't touched |

`reload` and `remove` only delete a folder that holds the marker file `THIS-IS-A-COPY`. **Delete that file on moving day**, once the data in it is live.

## Good to know
- Old sign-ins aren't carried over: each device logs in once more.
- Supabase may scramble the password or authenticator with a key of its own, which a backup can't include. The result says `carried over` or `NEEDS SETTING ... AGAIN`.
- Live updates only work if the gateway repeats all its headers in that block (see `gateway.conf`).
- Versions are fixed in `compose.yml`. Change them on purpose, after a backup.
