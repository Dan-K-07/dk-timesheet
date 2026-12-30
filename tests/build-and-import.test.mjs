// The Excel tool and CSV reading, what gets published, and the security headers.
import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { loadApp, plain, shift } from "./calc-helpers.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (f) => readFileSync(join(root, f), "utf8");

function appWithExcel() {
  const app = loadApp("timesheets");
  vm.runInContext(read(app.XLSX_FILE), app);
  return app;
}
const fields = (app) => plain(app.state.entries).map((e) => [e.date, e.start, e.end, e.breakHrs, e.rate, e.type]);

test("the Excel tool is a version without the known security faults", () => {
  const [major, minor, patch] = appWithExcel().XLSX.version.split(".").map(Number);
  assert.ok(major > 0 || minor > 20 || (minor === 20 && patch >= 2));
});

test("CSV import keeps times and breaks as typed", () => {
  const app = appWithExcel();
  app.importWorkbook(app.readCsvWorkbook("Date,Start,End,Break,Rate,Type\n2025-06-29,08:00,17:00,00:30,15,Warehouse\n2025-07-01,8:00 AM,5:00 PM,1:00,15.5,On Site\n"));
  assert.deepEqual(fields(app), [
    ["2025-06-29", "08:00", "17:00", "0.5", 15, "Warehouse"],
    ["2025-07-01", "08:00", "17:00", "1", 15.5, "On Site"]
  ]);
});

test("CSV dates are read day first, however they're typed", () => {
  const app = appWithExcel();
  const days = ["06/01/2025", "13/01/2025", "7/2/25", "06-Mar-25", "6 April 2025", "2025-05-06", "06/06/2025 00:00"];
  app.importWorkbook(app.readCsvWorkbook("Date,Start,End,Break,Rate,Type,Notes\n" + days.map((d) => d + ",08:00,17:00,0.5,\u00A315.50,Warehouse,2/3").join("\n")));
  assert.deepEqual(fields(app).map((e) => e[0]), ["2025-01-06", "2025-01-13", "2025-02-07", "2025-03-06", "2025-04-06", "2025-05-06", "2025-06-06"]);
  assert.ok(app.state.entries.every((e) => e.rate === 15.5 && e.breakHrs === "0.5" && e.notes === "2/3"));
});
test("import leaves out rows whose break is longer than the shift, and says so", () => {
  const app = appWithExcel(), said = [];
  app.toast = (m) => said.push(m);
  app.importWorkbook(app.readCsvWorkbook("Date,Start,End,Break,Rate,Type\n06/01/2025,08:00,17:00,0.5,15,Warehouse\n07/01/2025,08:00,09:00,2,15,Warehouse\n"));
  assert.deepEqual(fields(app).map((e) => e[0]), ["2025-01-06"]);
  assert.match(said[0], /1 entry added\. Left out.*7 Jan 2025/);
});

test("a day exported to Excel comes back the same, in new and old Excel files", () => {
  for (const bookType of ["xlsx", "xls"]) {
    const app = appWithExcel();
    let file;
    const write = app.XLSX.write;
    app.XLSX.write = (wb) => (file = write(wb, { bookType, type: "array" }));
    app.offerDownload = () => {};
    app.state.entries = [shift("2025-03-30", "22:00", "06:00", { type: "On Site" }), shift("2025-10-26", "08:00", "17:30")];
    app.exportXLSX();
    app.state.entries = [];
    app.importWorkbook(app.XLSX.read(new Uint8Array(file), { type: "array" }));
    assert.deepEqual(fields(app).sort(), [
      ["2025-03-30", "22:00", "06:00", "0.5", 15, "On Site"],
      ["2025-10-26", "08:00", "17:30", "0.5", 15, "Warehouse"]
    ]);
  }
});

test("Netlify publishes only the app files", () => {
  execFileSync(process.execPath, [join(root, "scripts/build.mjs"), "netlify"]);
  assert.deepEqual(readdirSync(join(root, "dist")).sort(), ["css", "fonts", "index.html", "jobs", "js", "sw.js"]);
  // The app opens with no signal, so everything it needs to start has to be on the list.
  for (const [dir, page] of [["", "index.html"], ["jobs", "jobs/index.html"]]) {
    const worker = readFileSync(join(root, "dist", dir, "sw.js"), "utf8");
    for (const [, src] of readFileSync(join(root, "dist", page), "utf8").matchAll(/(?:src|href)="((?!https:)[^"]+)"/g)) assert.ok(worker.includes('"' + src + '"'), src);
  }
});

test("every script in both pages is our own file and exists, except Google sign-in", () => {
  for (const [page, dir] of [["index.html", "."], ["jobs/index.html", "jobs"]]) {
    const html = read(page);
    assert.equal(/<script>/.test(html), false, "scripts inside the page are blocked by the security headers");
    for (const [, src] of html.matchAll(/<script src="([^"]+)"/g)) {
      if (src === "https://accounts.google.com/gsi/client") continue;
      assert.ok(existsSync(join(root, dir, src)), src);
    }
  }
});

test("the NUC and Netlify send the same security headers", () => {
  const nuc = Object.fromEntries([...read("nginx/security-headers.conf").matchAll(/^add_header (\S+) "([^"]+)" always;/gm)].map((m) => [m[1], m[2]]));
  const netlify = Object.fromEntries([...read("netlify.toml").matchAll(/^\s+([A-Z][\w-]+) = "([^"]+)"$/gm)].map((m) => [m[1], m[2]]));
  assert.ok(nuc["Content-Security-Policy"]);
  assert.deepEqual(netlify, nuc);
});

test("the Cloudflare standby is the same site, with the NUC's security headers and only its own address", () => {
  const files = () => readdirSync(join(root, "dist"), { recursive: true }).filter((f) => f !== "_headers").sort();
  execFileSync(process.execPath, [join(root, "scripts/build.mjs"), "netlify"]);
  const netlify = files();
  execFileSync(process.execPath, [join(root, "scripts/build.mjs"), "cloudflare"]);
  assert.deepEqual(files(), netlify);
  const sent = readFileSync(join(root, "dist/_headers"), "utf8");
  const nuc = [...read("nginx/security-headers.conf").matchAll(/^add_header (\S+) "([^"]+)" always;/gm)].map((m) => "  " + m[1] + ": " + m[2]);
  assert.equal(nuc.length, 4);
  assert.deepEqual(sent.split("/fonts/*")[0].trimEnd().split("\n"), ["/*", ...nuc]);
  assert.ok(sent.split("\n").every((l) => l.length < 2000), "Cloudflare ignores longer lines");
  // Its workers.dev and preview addresses would skip the Cloudflare sign-in.
  const settings = JSON.parse(read("wrangler.jsonc").replace(/^\s*\/\/.*$/gm, ""));
  assert.equal(settings.workers_dev, false);
  assert.equal(settings.preview_urls, false);
  assert.deepEqual(settings.routes, [{ pattern: "standby.dkevent.co.uk", custom_domain: true }]);
});

// Moving the data to the NUC (docs/nuc-data.md).
const key = (role) => ["{}", JSON.stringify({ role })].map((s) => Buffer.from(s).toString("base64url")).join(".") + ".x";
function build(section, env) {
  execFileSync(process.execPath, [join(root, "scripts/build.mjs"), section], { stdio: "pipe", env: { ...process.env, TIMESHEETS_URL: "https://t.example.com", JOBS_URL: "https://j.example.com", DATA_KEY: "", TRIAL: "", ...env } });
  const file = (f) => readFileSync(join(root, "dist", f), "utf8");
  const ctx = { location: { origin: "https://here.example.com" } };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(file("js/site-config.js") + "\n" + file(section === "jobs" ? "js/core.js" : "js/config.js").split("\n").filter((l) => /^var (HOSTED_DATA_URL|NUC_DATA_KEY|SUPABASE_)/.test(l)).join("\n"), ctx);
  return { ctx, page: file("index.html") };
}

test("the sites use Supabase unless they're built with the NUC database's public key", () => {
  for (const section of ["timesheets", "jobs"]) {
    const live = build(section, {});
    assert.match(live.ctx.SUPABASE_URL, /^https:\/\/\w+\.supabase\.co$/);
    assert.match(live.ctx.SUPABASE_ANON_KEY, /^sb_publishable_/);
    assert.equal(/trial/i.test(live.page), false);
    const nuc = build(section, { DATA_KEY: key("anon"), TRIAL: "1" });
    assert.equal(nuc.ctx.SUPABASE_URL, "https://here.example.com/data");
    assert.equal(nuc.ctx.SUPABASE_ANON_KEY, key("anon"));
    assert.match(nuc.page, /Trial copy\./);
    assert.throws(() => build(section, { DATA_KEY: key("service_role") }), /public \(anon\) key/);
  }
});

test("receipt links saved while the data was on Supabase still work from the NUC", () => {
  const app = loadApp("jobs");
  assert.equal(app.timesheetDocPath(app.HOSTED_DATA_URL + "/storage/v1/object/public/documents/u1/a%20b.pdf"), "u1/a b.pdf");
  app.SUPABASE_URL = "https://here.example.com/data";
  assert.equal(app.timesheetDocPath(app.HOSTED_DATA_URL + "/storage/v1/object/public/documents/u1/a%20b.pdf"), "u1/a b.pdf");
});

test("the live builds don't look for a standby", () => {
  assert.equal(build("jobs", { STANDBY_SWITCH: "" }).ctx.DK_SITE.standbySwitch, undefined);
  assert.equal(build("jobs", { STANDBY_SWITCH: "1" }).ctx.DK_SITE.standbySwitch, true);
});
