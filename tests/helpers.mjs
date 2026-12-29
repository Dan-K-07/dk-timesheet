// Runs the real app scripts for a made-up "device" against a pretend account
// database, so two devices can be tested without a browser or live data.
import vm from "node:vm";
import { readFileSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const copy = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
export const USER = { id: "11111111-1111-1111-1111-111111111111", email: "test@example.com" };

/* One table row per user, like timesheet_sync and jobs_sync. */
export function makeServer() {
  return { row: null, clock: Date.parse("2026-01-05T09:00:00Z"), writes: 0, loseNextReply: false, beforeWrite: null };
}

function makeClient(server, device) {
  function query() {
    let op = "select", body = null, wanted = false;
    const filters = [];
    const q = {
      select() { if (op !== "select") wanted = true; return q; },
      insert(v) { op = "insert"; body = copy(v); return q; },
      update(v) { op = "update"; body = copy(v); return q; },
      upsert(v) { op = "upsert"; body = copy(v); return q; },
      eq(k, v) { filters.push([k, v]); return q; },
      maybeSingle() { return run().then((r) => ({ data: (r.data && r.data[0]) || null, error: r.error })); },
      then(ok, bad) { return run().then(ok, bad); }
    };
    async function run() {
      await null;
      if (!device.online) return { data: null, error: { message: "Failed to fetch" } };
      // The two-step lock: a password-only login sees nothing and can't add anything.
      if (server.locked && !device.fullLogin) return op === "insert" ? { data: null, error: { code: "42501", message: "new row violates row-level security policy" } } : { data: [], error: null };
      if (op !== "select" && server.beforeWrite) { const f = server.beforeWrite; server.beforeWrite = null; f(); }
      const hit = server.row && filters.every(([k, v]) => server.row[k] === v);
      if (op === "select") return { data: hit ? [copy(server.row)] : [], error: null };
      if (op === "insert" && server.row) return { data: null, error: { code: "23505", message: "duplicate key" } };
      if (op === "update" && !hit) return { data: [], error: null };
      server.row = Object.assign({}, op === "insert" ? {} : server.row, body);
      // Same instant, written the way Postgres sends it back.
      server.row.updated_at = server.row.updated_at.replace("Z", "+00:00");
      server.writes++;
      if (server.loseNextReply) { server.loseNextReply = false; return { data: null, error: { message: "Failed to fetch" } }; }
      return { data: wanted ? [copy(server.row)] : null, error: null };
    }
    return q;
  }
  const channel = { on() { return channel; }, subscribe() { device.listening = (device.listening || 0) + 1; return channel; } };
  return { from: query, channel: () => channel, removeChannel() {}, realtime: { setAuth() {} }, auth: {
    async getSession() { const s = JSON.parse(device.storage.get("dk_timesheet_auth_v1") || "null"); return { data: { session: s && s.user ? s : null } }; },
    // Like Supabase: with no signal the login is left behind.
    async signOut() { if (!device.online) return { error: { message: "Failed to fetch" } }; device.storage.delete("dk_timesheet_auth_v1"); return { error: null }; }
  } };
}

/* app: "timesheets" or "jobs". storage: pass a previous device's to reopen the app. */
export function makeDevice(app, server, storage = new Map()) {
  const device = { online: true, toasts: [], storage, full: 0 };
  class FakeDate extends Date {
    constructor(...a) { if (a.length) super(...a); else super(server.clock); }
    static now() { return server.clock; }
  }
  const el = () => ({ textContent: "", style: {}, classList: { add() {}, remove() {} }, setAttribute() {}, appendChild() {} });
  const ctx = vm.createContext({
    console, Date: FakeDate, URL, atob,
    localStorage: {
      getItem: (k) => (storage.has(k) ? storage.get(k) : null),
      setItem: (k, v) => {
        let used = String(v).length;
        storage.forEach((x, n) => { if (n !== k) used += x.length; });
        if (device.full && used > device.full) throw new Error("QuotaExceededError");
        storage.set(k, String(v));
      },
      removeItem: (k) => storage.delete(k)
    },
    document: {
      getElementById: () => null, createElement: el, addEventListener() {}, querySelectorAll: () => [],
      documentElement: { setAttribute() {} }, head: el(), visibilityState: "visible"
    },
    location: { hash: "", origin: "https://example.com", pathname: "/" },
    addEventListener() {}, requestAnimationFrame() {},
    setTimeout: () => 0, clearTimeout() {}, // tests send changes themselves
    supabase: { createClient: () => makeClient(server, device) }
  });
  ctx.window = ctx;
  const files = app === "jobs"
    ? ["js/sync-merge.js", "js/two-step.js", "js/standby.js", "jobs/js/core.js", "jobs/js/model.js", "jobs/js/expenses.js"]
    : ["js/config.js", "js/storage.js", "js/utils.js", "js/settings.js", "js/sync-merge.js", "js/two-step.js", "js/standby.js", "js/sync.js"];
  for (const f of files) if (existsSync(join(root, f))) vm.runInContext(readFileSync(join(root, f), "utf8"), ctx, { filename: f });
  Object.assign(ctx, {
    render() { device.renders = (device.renders || 0) + 1; }, toast: (m) => device.toasts.push(m), updateSaveBar() {}, formChanged: () => false, catchUpJobCharges() {},
    expenseChannel: null, loadExpensesCache() {}, subscribeDocRealtime() {}, loadDocuments() {}, subscribeExpensesRealtime() {}, loadExpenses() {},
    openFormChanged: () => !!device.typing, fmtDate: (d) => d
  });
  storage.set("dk_timesheet_auth_v1", JSON.stringify({ user: USER }));
  if (app === "jobs") ctx.loadLocal(); else ctx.load();
  ctx.getSupabase();
  ctx.state.authed = true;

  const tick = (min = 1) => { server.clock += min * 60000; };
  return Object.assign(device, {
    ctx, state: ctx.state,
    open: () => ctx.startSession(USER),                       // opened with a connection
    edit(fn) { tick(); fn(app === "jobs" ? ctx.state.data : ctx.state, ctx); ctx.save(); },
    setting(k, v) { tick(); ctx.saveSetting(k, v); },
    async send() { tick(); await ctx.doSyncPush(); },         // what the 0.8s timer does
    async reconnect() { tick(); device.online = true; await ctx.doSyncPush(); },
    async heard() { tick(); await ctx.handleRemoteChange({ new: copy(server.row) }); }, // live update arrives
    pending: () => ctx.hasUnsynced(),
    logout: () => ctx.logout(),
    async login() { tick(); storage.set("dk_timesheet_auth_v1", JSON.stringify({ user: USER })); await ctx.startSession(USER); },
    reopen: () => makeDevice(app, server, storage)
  });
}
export { copy };
