// Builds one section of the site into dist/ for Coolify.
//   npm run build:timesheets   or   npm run build:jobs
// Those two need the env vars TIMESHEETS_URL and JOBS_URL (full https:// URLs).
//   npm run build:netlify
// is the combined standby site (timesheet at /, jobs at /jobs/), app files only.
//   npm run build:cloudflare
// is the same site for Cloudflare (wrangler.jsonc), plus the _headers file it needs.
// No packages needed: it only copies files and writes js/site-config.js.
import { cpSync, rmSync, mkdirSync, writeFileSync, readFileSync, readdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dist = join(root, "dist");
const host = process.argv[2];
const section = host === "cloudflare" ? "netlify" : host;   // the same combined site
if (!["timesheets", "jobs", "netlify"].includes(section)) {
  console.error("Usage: node scripts/build.mjs timesheets|jobs|netlify|cloudflare");
  process.exit(1);
}
const clean = (v) => String(v || "").trim().replace(/\/+$/, "");
const timesheetsUrl = clean(process.env.TIMESHEETS_URL);
const jobsUrl = clean(process.env.JOBS_URL);
// Optional: Google OAuth client ID for the jobs site's Google Calendar sync (public, not a secret).
const googleClientId = String(process.env.GOOGLE_CLIENT_ID || "").trim();
// Optional: Google Places key for the Venue search (browser key, locked to the jobs site in Google Cloud).
const googlePlacesKey = String(process.env.GOOGLE_PLACES_KEY || "").trim();
// Optional: the public key of the NUC's own database. With it, the site gets its data from /data on its own address
// instead of from Supabase. The Dockerfile adds the matching nginx part. See docs/nuc-data.md.
const dataKey = String(process.env.DATA_KEY || "").trim();
// Optional: DATA_URL is where that key's data lives, if it isn't /data (only for a practice standby).
const dataUrl = clean(process.env.DATA_URL);
// Optional: STANDBY_SWITCH=1 shows which side is in charge, the NUC or the standby. See docs/standby.md.
const standbySwitch = String(process.env.STANDBY_SWITCH || "").trim() === "1";
// Optional: TRIAL=1 puts a "Trial copy" label on every page.
const trial = String(process.env.TRIAL || "").trim() === "1";
if (dataKey && !isPublicKey(dataKey)) {
  console.error("DATA_KEY must be the public (anon) key. Never put any other key in the site.");
  process.exit(1);
}
if (section !== "netlify" && (!/^https?:\/\//.test(timesheetsUrl) || !/^https?:\/\//.test(jobsUrl))) {
  console.error("Set TIMESHEETS_URL and JOBS_URL (e.g. https://timesheets.example.com) before building.");
  process.exit(1);
}

function isPublicKey(key) {
  if (/^sb_publishable_\w+/.test(key)) return true;
  try { return JSON.parse(Buffer.from(key.split(".")[1], "base64url").toString()).role === "anon"; } catch { return false; }
}

rmSync(dist, { recursive: true, force: true });
mkdirSync(dist, { recursive: true });
const copy = (from, to) => cpSync(join(root, from), join(dist, to), { recursive: true });
const siteConfig =
  "/* Written by scripts/build.mjs - do not edit in dist/. */\n" +
  "window.DK_SITE = " + JSON.stringify({ section, timesheetsUrl, jobsUrl, googleClientId, googlePlacesKey, ...(dataKey && { dataKey }), ...(dataUrl && { dataUrl }), ...(standbySwitch && { standbySwitch }) }) + ";\n";

// A tiny page that sends old links (e.g. /jobs/#/jobs/J0001) to the right site, keeping the #... part.
// Its script is a separate file because the sites don't allow scripts inside pages.
const writeRedirect = (target) => {
  mkdirSync(join(dist, "jobs"), { recursive: true });
  writeFileSync(join(dist, "jobs", "redirect.js"), "location.replace(" + JSON.stringify(target) + " + location.hash);\n");
  writeFileSync(join(dist, "jobs", "index.html"), '<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><title>Moved</title>' +
  '<meta name="robots" content="noindex">' +
  '<script src="redirect.js"></script>' +
  '</head><body><a href="' + target + '">This page has moved</a></body></html>\n');
};

if (section === "netlify") {
  // Keeps the repo's blank site-config.js files, so the links between the two stay relative.
  for (const f of ["index.html", "fonts", "css", "js", "jobs"]) copy(f, f);
  // Only a practice or switched standby needs anything in them.
  if (dataKey || standbySwitch) for (const f of ["js", "jobs/js"]) writeFileSync(join(dist, f, "site-config.js"), siteConfig);
} else if (section === "timesheets") {
  copy("index.html", "index.html");
  copy("fonts", "fonts");
  copy("css", "css");
  copy("js", "js");
  // Old combined-site links to /jobs/... go to the jobs site.
  writeRedirect(jobsUrl + "/");
} else {
  copy("jobs", ".");
  // Jobs shares the base stylesheets with the timesheet; on its own site they live next to jobs.css.
  copy("css/styles.css", "css/styles.css");
  copy("css/theme.css", "css/theme.css");
  // So do the syncing code, two-step login, keeping your place, opening offline and the login library.
  copy("js/sync-merge.js", "js/sync-merge.js");
  copy("js/two-step.js", "js/two-step.js");
  copy("js/page-focus.js", "js/page-focus.js");
  copy("js/offline.js", "js/offline.js");
  copy("js/standby.js", "js/standby.js");
  mkdirSync(join(dist, "js", "vendor"), { recursive: true });
  for (const f of readdirSync(join(root, "js", "vendor"))) if (f.startsWith("supabase-")) copy("js/vendor/" + f, "js/vendor/" + f);
  const html = join(dist, "index.html");
  copy("fonts", "fonts");
  writeFileSync(html, readFileSync(html, "utf8").replaceAll('href="../css/', 'href="css/').replaceAll('href="../fonts/', 'href="fonts/').replaceAll('src="../js/', 'src="js/'));
  // An old /jobs/... link that lands here goes to the jobs home page.
  writeRedirect(jobsUrl + "/");
}
if (section !== "netlify") writeFileSync(join(dist, "js", "site-config.js"), siteConfig);

for (const page of trial ? [join(dist, "index.html"), ...(section === "netlify" ? [join(dist, "jobs", "index.html")] : [])] : []) {
  // Sits just above the phone menu bar, and at the very bottom on a computer.
  const label = '<style>.trial-label{position:fixed;left:50%;bottom:calc(74px + env(safe-area-inset-bottom));transform:translateX(-50%);z-index:9999;pointer-events:none;white-space:nowrap;padding:3px 10px;border-radius:999px;background:#b45309;color:#fff;font:600 12px/1.4 system-ui,sans-serif}@media(min-width:1000px){.trial-label{bottom:4px}}</style>' +
    '<div class="trial-label" role="note">Trial copy. Changes here aren\'t kept.</div>';
  writeFileSync(page, readFileSync(page, "utf8").replace("</body>", label + "\n</body>").replace("<title>", "<title>TRIAL "));
}

// Cache-busting: every local .js/.css link in the page gets ?v=<fingerprint of
// the file>, so a changed file has a new address and no browser can keep using
// an old copy (even one saved before the no-cache headers existed).
// Each page also gets a sw.js, which keeps the app on the device so it opens
// with no signal (see scripts/offline-worker.js).
const print = (file) => createHash("sha256").update(readFileSync(file)).digest("hex");
const TOOLS = { timesheets: [], jobs: ["vendor/jspdf.umd.min.js", "vendor/jszip.min.js"] };   // loaded when needed
const LATER = { timesheets: readdirSync(join(root, "js", "vendor")).filter((f) => f.endsWith(".min.js")).map((f) => "js/vendor/" + f), jobs: [] }; // too big to fetch until it's used
for (const [app, dir] of section === "netlify" ? [["timesheets", ""], ["jobs", "jobs"]] : [[section, ""]]) {
  const folder = join(dist, dir), page = join(folder, "index.html"), files = [];
  const keep = (address, file, extra) => files.push([address, print(file), extra ? 1 : 0]);
  const html = readFileSync(page, "utf8").replace(/(src|href)="(?!https?:|\/\/|#|data:)([^"?]+\.(?:js|css))"/g, (_, kind, address) => {
    const versioned = address + "?v=" + print(join(folder, address)).slice(0, 12);
    keep(versioned, join(folder, address));
    return `${kind}="${versioned}"`;
  });
  writeFileSync(page, html);
  for (const f of readdirSync(join(root, "fonts"))) if (f.endsWith(".woff2")) keep((dir ? "../" : "") + "fonts/" + f, join(dist, "fonts", f), true);
  for (const f of TOOLS[app]) keep(f + "?v=" + print(join(folder, f)).slice(0, 12), join(folder, f), true);
  const offline = { app, build: createHash("sha256").update(html + JSON.stringify(files)).digest("hex").slice(0, 12), files, later: LATER[app] };
  writeFileSync(join(folder, "sw.js"), "/* Made by scripts/build.mjs - do not edit in dist/. */\nvar OFFLINE = " + JSON.stringify(offline) + ";\n" + readFileSync(join(root, "scripts", "offline-worker.js"), "utf8"));
}

// Cloudflare reads its headers from this file. They come from the NUC's own list, so the two can't differ.
if (host === "cloudflare") {
  const headers = [...readFileSync(join(root, "nginx", "security-headers.conf"), "utf8").matchAll(/^add_header (\S+) "([^"]+)" always;/gm)];
  if (!headers.some(([, name]) => name === "Content-Security-Policy")) throw new Error("No security headers found in nginx/security-headers.conf");
  writeFileSync(join(dist, "_headers"), "/*\n" + headers.map(([, name, value]) => "  " + name + ": " + value + "\n").join("") +
    "/fonts/*\n  Cache-Control: public, max-age=31536000, immutable\n");
}
console.log("Built " + host + " into dist/" + (section === "netlify" ? "" : " (timesheets: " + timesheetsUrl + ", jobs: " + jobsUrl + ")"));
