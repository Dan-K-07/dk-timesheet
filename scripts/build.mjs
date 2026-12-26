// Builds one section of the site into dist/ for Coolify.
//   npm run build:timesheets   or   npm run build:jobs
// Those two need the env vars TIMESHEETS_URL and JOBS_URL (full https:// URLs).
//   npm run build:netlify
// is the combined standby site (timesheet at /, jobs at /jobs/), app files only.
// No packages needed: it only copies files and writes js/site-config.js.
import { cpSync, rmSync, mkdirSync, writeFileSync, readFileSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dist = join(root, "dist");
const section = process.argv[2];
if (!["timesheets", "jobs", "netlify"].includes(section)) {
  console.error("Usage: node scripts/build.mjs timesheets|jobs|netlify");
  process.exit(1);
}
const clean = (v) => String(v || "").trim().replace(/\/+$/, "");
const timesheetsUrl = clean(process.env.TIMESHEETS_URL);
const jobsUrl = clean(process.env.JOBS_URL);
// Optional: Google OAuth client ID for the jobs site's Google Calendar sync (public, not a secret).
const googleClientId = String(process.env.GOOGLE_CLIENT_ID || "").trim();
// Optional: Google Places key for the Venue search (browser key, locked to the jobs site in Google Cloud).
const googlePlacesKey = String(process.env.GOOGLE_PLACES_KEY || "").trim();
if (section !== "netlify" && (!/^https?:\/\//.test(timesheetsUrl) || !/^https?:\/\//.test(jobsUrl))) {
  console.error("Set TIMESHEETS_URL and JOBS_URL (e.g. https://timesheets.example.com) before building.");
  process.exit(1);
}

rmSync(dist, { recursive: true, force: true });
mkdirSync(dist, { recursive: true });
const copy = (from, to) => cpSync(join(root, from), join(dist, to), { recursive: true });
const siteConfig =
  "/* Written by scripts/build.mjs - do not edit in dist/. */\n" +
  "window.DK_SITE = " + JSON.stringify({ section, timesheetsUrl, jobsUrl, googleClientId, googlePlacesKey }) + ";\n";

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
  // So do the syncing code, two-step login and the login library.
  copy("js/sync-merge.js", "js/sync-merge.js");
  copy("js/two-step.js", "js/two-step.js");
  mkdirSync(join(dist, "js", "vendor"), { recursive: true });
  for (const f of readdirSync(join(root, "js", "vendor"))) if (f.startsWith("supabase-")) copy("js/vendor/" + f, "js/vendor/" + f);
  const html = join(dist, "index.html");
  copy("fonts", "fonts");
  writeFileSync(html, readFileSync(html, "utf8").replaceAll('href="../css/', 'href="css/').replaceAll('href="../fonts/', 'href="fonts/').replaceAll('src="../js/', 'src="js/'));
  // An old /jobs/... link that lands here goes to the jobs home page.
  writeRedirect(jobsUrl + "/");
}
if (section !== "netlify") writeFileSync(join(dist, "js", "site-config.js"), siteConfig);

// Cache-busting: every local .js/.css link in the page gets ?v=<this build>,
// so each deploy has new file addresses and no browser can keep using old
// copies (even one that saved them before the no-cache headers existed).
const build = Date.now().toString(36);
for (const page of section === "netlify" ? ["index.html", "jobs/index.html"] : ["index.html"]) {
  const file = join(dist, page);
  const html = readFileSync(file, "utf8").replace(/(src|href)="(?!https?:|\/\/|#|data:)([^"?]+\.(?:js|css))"/g, `$1="$2?v=${build}"`);
  writeFileSync(file, html);
}
console.log("Built " + section + " into dist/" + (section === "netlify" ? "" : " (timesheets: " + timesheetsUrl + ", jobs: " + jobsUrl + ")"));
