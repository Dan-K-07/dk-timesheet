// Loads the real calculation code of either app, with a made-up "today",
// so the tests can check hours, pay and totals without a browser.
import vm from "node:vm";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

// UK time, wherever the tests run: the clock-change tests rely on it.
process.env.TZ = "Europe/London";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const FILES = {
  timesheets: ["js/config.js", "js/storage.js", "js/utils.js", "js/settings.js", "js/data.js", "js/pay.js",
    "js/import.js", "js/export.js", "js/sync-merge.js", "js/sync.js", "js/expenses.js", "js/leave.js", "js/render.js"],
  jobs: ["js/sync-merge.js", "jobs/js/core.js", "jobs/js/model.js", "jobs/js/expenses.js", "jobs/js/mileage.js", "jobs/js/views.js", "jobs/js/actions.js"]
};

export function loadApp(app, today = "2026-12-26") {
  const now = Date.parse(today + "T12:00:00Z");
  class FakeDate extends Date {
    constructor(...a) { if (a.length) super(...a); else super(now); }
    static now() { return now; }
  }
  const store = new Map();
  const el = () => ({ textContent: "", style: {}, classList: { add() {}, remove() {} }, setAttribute() {}, appendChild() {} });
  const ctx = vm.createContext({
    console, Date: FakeDate, URL, Blob,
    localStorage: { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) },
    document: {
      getElementById: () => null, createElement: el, addEventListener() {}, querySelector: () => null, querySelectorAll: () => [],
      documentElement: { setAttribute() {} }, head: el(), visibilityState: "visible"
    },
    location: { hash: "", origin: "https://example.com", pathname: "/" },
    addEventListener() {}, requestAnimationFrame() {}, setTimeout: () => 0, clearTimeout() {}
  });
  ctx.window = ctx;
  for (const f of FILES[app]) vm.runInContext(readFileSync(join(root, f), "utf8"), ctx, { filename: f });
  Object.assign(ctx, { toast() {}, render() {} });
  if (app === "jobs") ctx.loadLocal(); else ctx.load();
  return ctx;
}

// Values made inside the app's sandbox, as plain ones assert can compare.
export const plain = (v) => JSON.parse(JSON.stringify(v));
export const pence = (n) => Math.round(n * 100) / 100;

let nextId = 0;
/* A made-up timesheet entry: shift("2026-06-10", "09:00", "17:30", { type: "On Site" }) */
export function shift(date, start, end, more) {
  return Object.assign({ id: "t" + String(++nextId).padStart(4, "0"), date, start, end, breakHrs: "0.5", rate: "15", type: "Warehouse", notes: "", toilHrs: "", cont: "" }, more);
}
export function timesheet(entries, settings, today) {
  const app = loadApp("timesheets", today);
  Object.assign(app.state.settings, settings);
  app.state.entries = entries;
  return app;
}
