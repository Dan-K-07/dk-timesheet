# The standby

**Not in use with live data.** So far this is only for practising with the trial copy on the NUC. While that copy is a trial, the tool refuses to write to the live Supabase project.

After the move the NUC holds the live data, and a hosted Supabase project keeps a copy for when the NUC is down.

## The one rule
Only one side accepts changes at a time. A single row on the standby (`standby_switch`) says which: `nuc`, `standby`, or `moving` during a hand-back. It lives on the standby so it can be changed while the NUC is down. The database enforces it with extra access rules (`scripts/nuc-data/switch.sql`), so a forgotten tab or an old version of the app can't save to the wrong side.

- **Every 30 seconds** the NUC asks the standby who is in charge.
- **After being switched on**, the NUC is view only until it has asked.
- **If the NUC's internet drops**, it goes view only until it can ask again. If only the standby can't be reached, it carries on.
- **Every 15 minutes** the NUC copies its four tables and any new files across. The tables change in one go or not at all, and the copy stops if the standby is in charge.
- **In the apps** (`js/standby.js`, only in sites built with `STANDBY_SWITCH=1`) a bar says what's happening. Changes made on the side that isn't in charge wait on that device and go up when it's allowed again.

## Commands on the NUC
| Command | What it does |
|---|---|
| `dk-data standby` | Set it up: asks for the project's details, fills an empty project, makes the first copy. `--new-settings` asks again |
| `dk-data copy` | Copy now |
| `dk-data status` | Also shows who is in charge and the last copy |
| `dk-data outage` | Practice: switches the NUC's side off, as if it had died |
| `dk-data hand-back` | Brings the standby's changes to the NUC and puts it in charge |
| `dk-data standby-off` | Stops copying and removes the switch from the NUC |

Its keys are in `/etc/dk-data/standby` (root only). `dk-data reload` turns the standby off, so run `dk-data standby` again afterwards.

## The standby site
`https://standby.dkevent.co.uk` is a free Cloudflare Worker called `dk-standby`, so it stays up when the NUC is down. It's the combined site: timesheet at `/`, jobs at `/jobs/`. Until moving day it's a normal copy of the live apps, using the live Supabase data.

- Cloudflare rebuilds it after each merge to `main`: build command `npm run build:cloudflare`, deploy command `npx wrangler deploy`. Its settings are in `wrangler.jsonc`.
- It's in the same Access application as the live sites. Its `workers.dev` and preview addresses are switched off because they would skip that sign-in. Keep them off.
- Google Calendar sync and the Google venue search aren't set up there.
- On moving day, add the build variable `STANDBY_SWITCH=1`.

## Practise an outage
**Before you start**
1. In Supabase make a new, empty project called **DK Practice**, in the same region as the live one, on the free plan. Turn off **Allow new users to sign up** (Authentication → Sign In / Providers).
2. From that project, have ready: the **Session pooler** connection string (Connect button), its database password, a **secret key** and the **publishable key** (Settings → API Keys). Never paste them in chat.
3. The Cloudflare part is done (2026-12-30). To redo it: add `standby-trial.dkevent.co.uk` to the Access application **timesheets** first. Then add a tunnel route: `standby-trial` on `dkevent.co.uk`, HTTP, `127.0.0.1:8303`. Move it above the catch-all.
4. On the NUC, update the tool and set up the standby:
   ```bash
   curl -fsSL https://raw.githubusercontent.com/Dan-K-07/dk-timesheet/main/scripts/nuc-data/install.sh -o /tmp/nuc-data.sh && bash /tmp/nuc-data.sh && dk-data standby
   ```
   It ends with `STANDBY ON`.

**The outage**
1. On the trial timesheet add a made-up shift, then run `dk-data copy`. Add a second one and don't copy.
2. Run `dk-data outage`. The trial apps stop working.
3. Open `https://standby-trial.dkevent.co.uk` and log in. The bar says **view only**. The first shift is there and the second isn't.
4. Press **Switch on**. Add a shift, and a client at `/jobs/`.
5. Run `dk-data start`. The NUC is back, and the trial apps say the standby is in charge. Add a shift there: it waits on the device.
6. Run `dk-data hand-back`. It lists what the standby will bring, and the second shift from step 1 as only on the NUC. Type `yes`.
7. Within a minute the bar goes from the trial apps. They have the first shift, the standby's shift and client, and the one that was waiting. The second shift from step 1 is gone, which is why the list matters.

**Afterwards:** `dk-data standby-off`, delete the DK Practice project, and remove the `standby-trial` route.

## When handing back
Anything saved on the NUC after its last copy (up to 15 minutes) isn't on the standby. `hand-back` lists it before changing anything, and keeps both versions in `/var/backups/dk-handbacks`. Those files aren't encrypted, so delete them once you're happy.

If a hand-back fails part way, the standby stays in charge and you can run it again.
