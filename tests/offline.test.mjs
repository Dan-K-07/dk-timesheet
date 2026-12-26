// Opening with no signal: what's kept on the device (sw.js), and catching up afterwards.
import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { createHash, webcrypto } from "node:crypto";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { makeServer, makeDevice } from "./helpers.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const SITE = "https://app.test/";
const print = (text) => createHash("sha256").update(text).digest("hex");

/* A pretend browser: site is what the server has now, caches is what's on the device. */
function device() {
  const store = new Map(), d = { site: {}, asked: [], signal: "good", store };
  const cache = (name) => {
    if (!store.has(name)) store.set(name, new Map());
    const m = store.get(name), at = (r) => new URL(r.url || r, SITE).href;
    return { match: async (r) => m.get(at(r))?.clone(), put: async (r, res) => void m.set(at(r), res), keys: async () => [...m.keys()].map((url) => ({ url })), delete: async (r) => m.delete(at(r)) };
  };
  const fetchIt = async (r) => {
    const url = new URL(r.url || r, SITE).href.replace(SITE, "");
    if (d.signal === "none") throw new TypeError("Failed to fetch");
    if (d.signal === "weak") return new Promise(() => {});
    d.asked.push(url);
    const hit = d.site[url.split("?")[0]];
    return hit === undefined ? new Response("", { status: d.missing || 404 }) : new Response(hit);
  };
  // Installs the version the site has now. Resolves to an error if it wasn't kept.
  d.install = async (files, page) => {
    const on = {}, list = Object.entries(files).map(([name, text]) => [name + "?v=" + print(text).slice(0, 12), print(text), 0]);
    const ctx = vm.createContext({
      URL, Promise, Uint8Array, crypto: webcrypto, fetch: fetchIt, setTimeout: (f) => setTimeout(f, 5),
      caches: { open: async (n) => cache(n), keys: async () => [...store.keys()], delete: async (n) => store.delete(n) },
      OFFLINE: { app: "test", build: print(page), files: list, later: ["big.js"] }
    });
    ctx.self = { location: new URL(SITE + "sw.js"), skipWaiting() {}, clients: { claim() {} }, addEventListener: (n, f) => (on[n] = f) };
    vm.runInContext(readFileSync(join(root, "scripts/offline-worker.js"), "utf8"), ctx);
    const run = (name) => new Promise((ok) => on[name]({ waitUntil: (p) => p.then(() => ok(null), ok) }));
    const problem = await run("install");
    if (problem) return problem;
    await run("activate");
    // What the page gets for an address, or "left alone".
    d.open = async (path, mode = "no-cors") => {
      let answer = null;
      on.fetch({ request: { url: new URL(path, SITE).href, method: "GET", mode }, respondWith: (p) => (answer = p) });
      return answer ? (await answer).text() : "left alone";
    };
    return null;
  };
  return d;
}
const page = (files) => Object.entries(files).map(([n, t]) => `<script src="${n}?v=${print(t).slice(0, 12)}"></script>`).join("");
const version = (files) => Object.assign({ "": page(files) }, files);

test("the app opens with no signal, a weak signal, or the server down", async () => {
  const d = device(), v1 = { "a.js": "one", "b.js": "bee" };
  d.site = version(v1);
  assert.equal(await d.install(v1, page(v1)), null);
  for (const signal of ["none", "weak"]) {
    d.signal = signal;
    assert.equal(await d.open("", "navigate"), page(v1), signal);
    assert.equal(await d.open("a.js?v=" + print("one").slice(0, 12)), "one");
  }
  d.signal = "good"; d.site = {}; d.missing = 502;
  assert.equal(await d.open("", "navigate"), page(v1));
});

test("with a signal the newest page opens, and sign-in pages are left alone", async () => {
  const d = device(), v1 = { "a.js": "one" }, v2 = { "a.js": "two" };
  d.site = version(v1);
  await d.install(v1, page(v1));
  d.site = version(v2);
  assert.equal(await d.open("", "navigate"), page(v2));
  assert.equal(await d.open("a.js?v=" + print("two").slice(0, 12)), "left alone"); // the browser fetches it
  assert.equal(await d.open("cdn-cgi/access/authorized?nonce=1", "navigate"), "left alone");
  assert.equal(await d.open("jobs/", "navigate"), "left alone");
  assert.equal(await d.open("https://example.supabase.co/rest/v1/timesheet_sync"), "left alone");
});

test("a half-finished update isn't kept, and the last good copy stays", async () => {
  const d = device(), v1 = { "a.js": "one", "b.js": "bee" }, v2 = { "a.js": "two", "b.js": "bee" };
  d.site = version(v1);
  await d.install(v1, page(v1));
  const open = d.open;
  d.site = Object.assign(version(v2), { "a.js": "one" }); // the old server is still answering
  assert.match(String(await d.install(v2, page(v2))), /not this version/);
  d.site = Object.assign(version(v2), { "": "<h1>Sign in</h1>" });
  assert.match(String(await d.install(v2, page(v2))), /not this version of the page/);
  d.signal = "none";
  assert.equal(await open("", "navigate"), page(v1));
});

test("an update only downloads what changed, and tidies the old copy away", async () => {
  const d = device(), v1 = { "a.js": "one", "b.js": "bee" }, v2 = { "a.js": "two", "b.js": "bee" };
  d.site = Object.assign(version(v1), { "big.js": "excel" });
  await d.install(v1, page(v1));
  await d.open("big.js");
  d.asked = []; d.site = version(v2);
  assert.equal(await d.install(v2, page(v2)), null);
  assert.deepEqual(d.asked.map((u) => u.split("?")[0]).sort(), ["", "a.js"]);
  assert.equal(d.store.size, 2);
  d.signal = "none";
  assert.equal(await d.open("big.js"), "excel");
});

for (const app of ["timesheets", "jobs"]) {
  const add = (id) => (s) => app === "jobs" ? s.clients.push({ id, name: id, contacts: [] }) : s.entries.push({ id, date: "2026-01-05", start: "09:00", end: "17:00" });
  const ids = (x) => Array.from((app === "jobs" ? (x.data || x).clients : x.entries).map((y) => y.id)).sort();

  test(app + ": opened with no signal, it catches up and starts listening once there is one", async () => {
    const server = makeServer(), other = makeDevice(app, server);
    await other.open(); other.edit(add("a")); await other.send();
    const d = makeDevice(app, server);
    d.online = false; d.state.authed = false;
    await d.open(); // the saved login is still good, but nothing can be reached
    assert.equal(d.state.authed, true);
    assert.equal(d.state.syncStatus, "error");
    assert.equal(d.listening || 0, 0);
    d.edit(add("b"));
    await d.ctx.reconnect(); // still no signal
    await new Promise((r) => setTimeout(r, 5));
    assert.equal(d.pending(), true);
    d.online = true;
    await d.ctx.reconnect();
    await new Promise((r) => setTimeout(r, 5));
    assert.deepEqual(ids(d.ctx.state), ["a", "b"]);
    assert.deepEqual(ids(server.row), ["a", "b"]);
    assert.equal(d.state.syncStatus, "synced");
    assert.equal(d.listening, 1);
    assert.equal(d.pending(), false);
  });

  test(app + ": coming back online doesn't redraw over something half typed", async () => {
    const server = makeServer(), d = makeDevice(app, server);
    d.online = false; d.state.authed = false;
    await d.open();
    d.typing = true;
    if (app === "jobs") d.ctx.formChanged = () => true;
    const drawn = d.renders;
    d.online = true;
    await d.ctx.reconnect();
    await new Promise((r) => setTimeout(r, 5));
    assert.equal(d.state.syncStatus, "synced");
    assert.equal(d.renders, drawn);
  });

  test(app + ": a login that ran out while offline keeps the changes for the next login", async () => {
    const server = makeServer(), d = makeDevice(app, server);
    await d.open();
    d.online = false; d.edit(add("offline"));
    d.storage.delete("dk_timesheet_auth_v1");
    d.ctx.handleAuthEvent("SIGNED_OUT", null);
    assert.equal(d.state.authed, false);
    assert.equal(server.writes, 1);
    d.online = true;
    await d.login();
    assert.deepEqual(ids(server.row), ["offline"]);
  });
}
