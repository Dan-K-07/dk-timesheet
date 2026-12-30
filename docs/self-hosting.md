# Self-hosting (NUC + Coolify + Cloudflare Tunnel)

Same setup as Sky Spark: same NUC, same Coolify, same `nuc-server` tunnel.

## The two sites
| Site | URL | Coolify build command | Contents |
|---|---|---|---|
| Timesheets | `https://timesheets.dkevent.co.uk` | `npm run build:timesheets` | `index.html`, `js/`, `css/` |
| Jobs | `https://jobs.dkevent.co.uk` | `npm run build:jobs` | `jobs/` + `css/styles.css`, `css/theme.css` |

- Both are static sites with no build dependencies. `scripts/build.mjs` copies the right files into `dist/` and writes `js/site-config.js` with the two URLs.
- Both use the same hosted Supabase project (unchanged). The Supabase URL and publishable key are in `js/config.js` and `jobs/js/core.js`. They're public by design. **Never** add a service role key.
- Links use `#/...`, so deep links can't 404 and no SPA fallback is needed.
- Old combined-site links: `/jobs/...` on either site redirects to the jobs home page (keeping the `#...` part).
- Logins are separate per site (browser storage is per subdomain). Password reset is on the timesheet site; the jobs login page links there.

## Coolify (project "Timesheets & Jobs", environment "production", two resources)
Dashboard: `http://192.168.0.196:8000` on the LAN (live updates don't work through the public Coolify address; harmless).

For each resource: GitHub App **skyspark-github** (the same app as Sky Spark, it can see this repo), repo `Dan-K-07/dk-timesheet`, branch `main`. Build pack **Nixpacks**, output type **Static site**, publish directory `/dist`, base directory `/`. Coolify warns that Nixpacks is deprecated; it still works. Moving to Railpack is a later job.

Resource names: `timesheets` and `jobs`. Both show "Running (no healthcheck)", which is normal for a static site. A push to `main` redeploys both.

| Setting | Timesheets | Jobs |
|---|---|---|
| Build command | `npm run build:timesheets` | `npm run build:jobs` |
| Domain | `http://timesheets.dkevent.co.uk` | `http://jobs.dkevent.co.uk` |

Env vars on **both** (tick "Build variable"):
- `TIMESHEETS_URL=https://timesheets.dkevent.co.uk`
- `JOBS_URL=https://jobs.dkevent.co.uk`

Jobs resource only (optional, for Google Calendar sync; tick "Build variable"):
- `GOOGLE_CLIENT_ID=<OAuth client ID from Google Cloud project "DK Jobs">`. It's public, not a secret. Without it, Settings → Google Calendar says "Not set up".

Domains use **http://**. Cloudflare does HTTPS; https here causes a redirect loop.

## Cloudflare
- Tunnel `nuc-server`: published application routes `timesheets` and `jobs` on `dkevent.co.uk`, type HTTP, URL `localhost:80` (same tunnel as Sky Spark, no new `cloudflared`).
- The tunnel also has a catch-all route, `*.dkevent.co.uk` to `localhost:80`. Routes are checked from the top, so **keep the catch-all at the bottom**. A new route below it is never reached, and shows Coolify's 503 page instead.
- Access: application **Timesheets & Jobs** covering both hostnames, policy **Dan only** (Allow, one email), one-time PIN, separate from Sky Spark's.
- Don't touch the email DNS records (MX/SPF/DKIM/DMARC/autodiscover): keep them DNS only.

## Supabase Auth
Authentication → URL Configuration. Site URL: `https://timesheets.dkevent.co.uk`. Redirect URLs:
- `https://timesheets.dkevent.co.uk/**`
- `https://jobs.dkevent.co.uk/**`
- the Netlify URL (while it's the standby)

## Standby sites
The new standby is on Cloudflare, at `https://standby.dkevent.co.uk`: see [standby.md](standby.md). Netlify still runs too, but stops updating when its monthly credits run out.

## Netlify standby
`netlify.toml` runs `npm run build:netlify`, which puts only the app files in `dist/`: timesheet at `/`, jobs at `/jobs/`. Docs, tests and backup files aren't published. The blank `js/site-config.js` files in the repo keep the old relative links.

**Failover if the NUC is down:**
1. Quickest: just use the Netlify address (bookmark it). Timesheet at `/`, jobs at `/jobs/`.
2. To keep the dkevent addresses working: in the tunnel, delete the `timesheets` and `jobs` routes, then add DNS records `timesheets` and `jobs` as CNAME to the Netlify address (proxied), and add both as domains on the Netlify site. Undo when the NUC is back.

Note: each site keeps its own login and its own copy of data in the browser (it syncs to Supabase). Before switching between Netlify and the NUC on a device, let it finish syncing.

## Status
Moved 2026-11. Phone tests on 4G passed: Access, logins, links between sites, `/jobs/` redirect, refresh, add/edit/delete, totals match Netlify.

## Build locally
```bash
TIMESHEETS_URL=https://timesheets.dkevent.co.uk JOBS_URL=https://jobs.dkevent.co.uk npm run build:jobs
```

## Google Calendar sync (jobs site)
- Google Cloud project **DK Jobs**: Google Calendar API enabled; OAuth consent screen in **Testing** with Dan as a test user; scope `calendar.app.created` (only calendars the app makes); OAuth client (Web) with JavaScript origin `https://jobs.dkevent.co.uk`.
- Code: `jobs/js/gcal.js`. Connect in Settings → Google Calendar. Keeps a "DK Jobs" Google calendar in step with jobs after each Save. Google access lasts an hour; the next tap gets a new one (a Google window may flash).
- The calendar's ID is stored in the account data (`settings.gcalCalendarId`) so every device uses the same calendar.

## Docker build, caching and health check (from Timesheet v2.13 / Jobs v2.6)
Both Coolify resources build with the repo's `Dockerfile` (like Sky Spark): Node builds one section with `scripts/build.mjs`, nginx serves it (`nginx/default.conf`).
- Coolify → each resource → General → **Build Pack: Dockerfile**. Env vars (all "Available at Buildtime"): `SITE_SECTION` (`timesheets` or `jobs`), `TIMESHEETS_URL`, `JOBS_URL`, and on jobs `GOOGLE_CLIENT_ID`. Port 80.
- Cache-busting: the build adds `?v=<fingerprint of the file>` to every local `.js`/`.css` link in `index.html`, so a changed file gets a new address and an unchanged one isn't downloaded again.
- Opening with no signal (from Timesheet v2.26 / Jobs v2.15): the build writes a `sw.js` listing the app's files, made from `scripts/offline-worker.js`. The browser keeps a full copy of those files after the first visit and uses it only when the site can't be reached within 3 seconds, or answers with an error. It holds the app itself, never your data. A new deploy is still picked up on the next opening. To drop the kept copy on a device, clear the site's data in the browser (send any unsynced changes first).
- Caching: `/fonts/*` is cached for a year (file names carry a version, e.g. `.v1`); everything else is `Cache-Control: no-cache`, so Cloudflare and browsers always check for a new deploy.
- Health check: HTTP GET `http://localhost:80/healthz`, expect 200 and `ok`.

## Protective settings
Every host sends the same security headers: `nginx/security-headers.conf` (NUC, and Cloudflare's are made from it) and `netlify.toml` (Netlify). The `Content-Security-Policy` line lists every outside address the apps may use. **A new outside service won't work until it's added in both files.** Scripts written inside a page are blocked, so keep them in `.js` files. Receipt files can only be copied in from Supabase; an imported expense that links elsewhere keeps its link.

The login library and the Excel tool are kept in `js/vendor/` (see the README there).

## Fonts
Self-hosted in `fonts/` (see `fonts/README.md`): Geist for all text, Geist Mono (with a plain, unslashed zero) for dates, times, money, references and version numbers. Set once in `css/styles.css` as `--font-sans` / `--font-mono`, with `@font-face` in `css/theme.css`. PDFs use Helvetica (built into the PDF maker).

## Venue search (Google Places)
- Jobs build variable `GOOGLE_PLACES_KEY` (Buildtime): a browser API key from the **DK Jobs** Google Cloud project, restricted to the **Places API (New)** and to the website `https://jobs.dkevent.co.uk/*`. Without it, the Venue box uses the free OpenStreetMap search.
- Cost guard: billing account linked, **quotas** on Places API (New) capped per day (Autocomplete requests and Place Details) so monthly use stays under Google's free allowance, plus a £1 budget alert. Code asks only for `formattedAddress` (cheapest tier) and uses session tokens.
- If Google refuses (quota reached, key problem), the box falls back to the free search for the rest of that visit.

## File stores (Supabase Storage)
Both stores, `documents` (timesheet) and `receipts` (jobs), are meant to be private: the apps ask for a link that lasts 10 minutes each time a file is opened. `documents` was public until `supabase/migrations/20261226000000_private_documents.sql` is run. The app version it needs, and how to undo it, are at the top of that file.
