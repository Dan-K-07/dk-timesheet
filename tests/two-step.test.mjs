// Two-step login: a device with only the password must never sync, and
// nothing unsent may be lost while it waits for the code.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { makeServer, makeDevice, USER, copy } from "./helpers.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const AUTH_KEY = "dk_timesheet_auth_v1";
const factor = { id: "f1", factor_type: "totp", status: "verified" };
const session = (aal, factors = []) => ({ access_token: "x." + Buffer.from(JSON.stringify({ aal })).toString("base64url") + ".x", user: Object.assign({ factors }, USER) });
const add = (app, id) => (s) => app === "jobs" ? s.clients.push({ id, name: id, contacts: [] }) : s.entries.push({ id, date: "2026-01-05", start: "09:00", end: "17:00" });
const saved = (app, row) => copy(app === "jobs" ? row.data.clients : row.entries).map((x) => x.id).sort();

test("a code is needed only with an authenticator set up and not yet used", () => {
  const { ctx } = makeDevice("timesheets", makeServer());
  assert.equal(ctx.needsLoginCode(session("aal1")), false);
  assert.equal(ctx.needsLoginCode(session("aal1", [Object.assign({}, factor, { status: "unverified" })])), false);
  assert.equal(ctx.needsLoginCode(session("aal1", [factor])), true);
  assert.equal(ctx.needsLoginCode(session("aal2", [factor])), false);
});

for (const app of ["timesheets", "jobs"]) {
  test(app + ": a password-only login shows the code step and sends nothing", async () => {
    const server = makeServer(), d = makeDevice(app, server);
    d.state.authed = false;
    d.ctx.handleAuthEvent("SIGNED_IN", session("aal1", [factor]));
    await new Promise((r) => setImmediate(r));
    assert.equal(d.state.authMode, "code");
    assert.equal(d.state.authed, false);
    assert.equal(d.state.user, null);
    assert.equal(server.writes, 0);
    // Coming back from the authenticator app must not redraw the screen.
    const drawn = d.renders;
    d.ctx.handleAuthEvent("SIGNED_IN", session("aal1", [factor]));
    assert.equal(d.renders, drawn);
  });

  test(app + ": reopening offline with the code never entered doesn't open the app", () => {
    const d = makeDevice(app, makeServer());
    d.state.authed = false;
    d.storage.set(AUTH_KEY, JSON.stringify(session("aal1", [factor])));
    d.ctx.enterOfflineMode();
    assert.equal(d.state.authed, false);
    assert.equal(d.state.authMode, "code");
  });

  test(app + ": unsent work survives being refused, and goes up after the code", async () => {
    const server = makeServer(), other = makeDevice(app, server), d = makeDevice(app, server);
    other.fullLogin = true;
    await other.open(); other.edit(add(app, "a")); await other.send();
    await d.open();
    d.online = false; d.edit(add(app, "offline"));
    server.locked = true;
    d.ctx.getSupabase().auth.refreshSession = async () => ({ data: { session: session("aal1", [factor]) } });
    await d.reconnect();
    assert.equal(d.state.authMode, "code");
    assert.equal(d.pending(), true);
    assert.deepEqual(saved(app, server.row), ["a"]);
    d.fullLogin = true;
    d.ctx.enterSession(session("aal2", [factor]));
    await new Promise((r) => setTimeout(r, 20));
    assert.deepEqual(saved(app, server.row), ["a", "offline"]);
    assert.equal(d.pending(), false);
  });

  test(app + ": with the lock on and no authenticator, it asks to set one up", async () => {
    const server = makeServer(), d = makeDevice(app, server);
    server.locked = true;
    d.ctx.getSupabase().auth.refreshSession = async () => ({ data: { session: session("aal1") } });
    await d.open();
    assert.equal(d.state.authMode, "setup");
    assert.equal(d.state.authed, false);
    assert.equal(d.state.startingSession, false);
  });
}

for (const app of ["timesheets", "jobs"]) for (const ended of [false, true]) {
  test(`${app}: logging out when the database wants a code keeps unsent work${ended ? ", even if the login was ended elsewhere" : ""}`, async () => {
    const server = makeServer(), d = makeDevice(app, server);
    await d.open(); d.edit(add(app, "a")); await d.send();
    d.edit(add(app, "unsent"));
    server.locked = true;
    d.ctx.getSupabase().auth.refreshSession = async () => ended ? { data: {}, error: { status: 400 } } : { data: { session: session("aal1", [factor]) } };
    await d.logout();
    assert.equal(d.storage.has(AUTH_KEY), false);
    assert.equal(d.state.authMode, "login");
    assert.match(d.toasts.at(-1), /kept in this browser/);
    // The password alone sends nothing and shows nothing.
    d.storage.set(AUTH_KEY, JSON.stringify(session("aal1", [factor])));
    d.ctx.enterSession(session("aal1", [factor]));
    assert.deepEqual([d.state.authMode, d.state.authed, saved(app, server.row)], ["code", false, ["a"]]);
    d.fullLogin = true;
    d.ctx.enterSession(session("aal2", [factor]));
    await new Promise((r) => setTimeout(r, 20));
    assert.deepEqual(saved(app, server.row), ["a", "unsent"]);
    assert.equal(d.pending(), false);
  });
}
for (const app of ["timesheets", "jobs"]) {
  test(app + ": a cleared browser shows and sends nothing until the code, then gets everything back", async () => {
    const server = makeServer(), d = makeDevice(app, server);
    await d.open(); d.edit(add(app, "a")); await d.send();
    await d.logout();
    server.locked = true;
    const writes = server.writes, mine = () => (app === "jobs" ? d.state.data.clients : d.state.entries).length;
    d.ctx.enterSession(session("aal1", [factor]));
    await new Promise((r) => setTimeout(r, 20));
    assert.deepEqual([d.state.authMode, mine(), server.writes], ["code", 0, writes]);
    d.fullLogin = true;
    d.ctx.enterSession(session("aal2", [factor]));
    await new Promise((r) => setTimeout(r, 20));
    assert.deepEqual([mine(), server.writes], [1, writes]);
  });
}

test("the lock won't run while a login has no authenticator, and one is enough", () => {
  const sql = readFileSync(join(root, "supabase", "migrations", "20261226120000_two_step_login.sql"), "utf8");
  assert.match(sql, /f\.status = 'verified'\) < 1;/);
  assert.ok(sql.indexOf("raise exception") < sql.indexOf("create policy"));
});

test("every table in the database has the login code rule", () => {
  const dir = join(root, "supabase", "migrations");
  const sql = readdirSync(dir).map((f) => readFileSync(join(dir, f), "utf8")).join("\n").replace(/^\s*--.*$/gm, "");
  const tables = new Set([...sql.matchAll(/alter table public\.(\w+) enable row level security/g)].map((m) => m[1]));
  assert.ok(tables.size >= 4);
  for (const t of tables) assert.match(sql, new RegExp('create policy "Needs login code" on public\\.' + t + "\\s+as restrictive for all"), t);
  assert.match(sql, /create policy "Needs login code for files" on storage\.objects\s+as restrictive for all/);
});
