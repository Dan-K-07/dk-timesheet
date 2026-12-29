# The NUC's own copy of the database (trial)

**The live data is still on Supabase.** This sets up a second, trimmed Supabase on the NUC and loads a copy of the data into it, to prove the move would work. The live apps don't use it. Code: `scripts/nuc-data/`.

**Running:** Postgres 17, login (Auth), data (PostgREST), live updates (Realtime), files (Storage), and a small nginx "gateway" that passes on only the paths the apps use.
**Left out:** edge functions, image resizing, connection pooler, logs, admin screens.
**Reachable from:** the NUC only, until the trial apps below are added. The database and its helpers publish no ports and have no way out to the internet.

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

Run the same command again to update the `dk-data` tool. It keeps the copy that's already there.

## Trial apps
`dk-data apps` builds both apps from `main` and points them at this copy. They say "Trial copy" on every page, have no Google Calendar or Places key, and can't touch the live data. They answer only on the NUC itself, for the Cloudflare tunnel:

| Address | Tunnel route (type HTTP) |
|---|---|
| `timesheets-trial.dkevent.co.uk` | `127.0.0.1:8301` |
| `jobs-trial.dkevent.co.uk` | `127.0.0.1:8302` |

**Order matters:** add both addresses to the Access application **Timesheets & Jobs** first, then add the tunnel routes. Otherwise the login page is open to everyone in between. Remove the routes when the trial is over.

If an address shows Coolify's 503 page, its route is below the catch-all. See the tunnel note in `self-hosting.md`.

**How a site finds its data:** built with `DATA_KEY` (the NUC database's *public* key), a site uses `/data` on its own address, and nginx passes that to the database (`nginx/data.conf`). Without `DATA_KEY` it uses Supabase, as the live sites do. The build refuses any key that isn't the public one.

## Commands
| Command | What it does |
|---|---|
| `dk-data status` | What is running, and memory used |
| `dk-data memory` | Watches for 10 minutes and shows the lowest free memory. Pass mark 1.5 GB while Coolify builds a site |
| `dk-data apps` | Builds and starts the trial apps. Run again for the newest version |
| `dk-data reload` | Empties the copy and loads a brand new backup |
| `dk-data standby`, `copy`, `outage`, `hand-back`, `standby-off` | The standby, see `standby.md` |
| `dk-data stop` / `start` | Stop or start it |
| `dk-data remove` | Deletes the copy. Live data and backups aren't touched |

`reload` and `remove` only delete a folder that holds the marker file `THIS-IS-A-COPY`. **Delete that file on moving day**, once the data in it is live.

## Good to know
- Old sign-ins aren't carried over: each device logs in once more.
- Supabase may scramble the password or authenticator with a key of its own, which a backup can't include. The result says `carried over` or `NEEDS SETTING ... AGAIN`.
- Live updates only work if the gateway repeats all its headers in that block (see `gateway.conf`).
- Versions are fixed in `compose.yml`. Change them on purpose, after a backup.
